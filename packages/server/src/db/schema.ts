import {
  ACCOUNT_INVOICE_STATUSES,
  DESKTOP_AUTH_CLIENTS,
  PLAN_IDS,
  ROLES,
  SUBSCRIPTION_STATUSES,
} from '@midnite/studio-shared/account';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  char,
  check,
  customType,
  doublePrecision,
  index,
  uniqueIndex,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

// The server's Drizzle schema: `rate_limits` (Theme A) and the account tables
// (Theme B). After any change: `moon run server:db-generate` writes the next
// SQL migration into `packages/server/drizzle/`, and both are committed together.

/**
 * One token bucket per key (`<scope>:<route>:<ip>`, see `lib/rate-limit.ts`).
 * `tokens` is what was left at `refilled_at`; the refill since then is computed
 * on read, so a bucket never needs a background job.
 */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  // float8, matching the arithmetic in the upsert and the memory store's JS numbers.
  tokens: doublePrecision('tokens').notNull(),
  refilledAt: timestamp('refilled_at', { withTimezone: true, mode: 'date' }).notNull(),
});

// ── Accounts (Theme B) ──────────────────────────────────────────────────────
//
// User ids. Better Auth's ids are `text`, so every column holding one here is
// `text` with a foreign key to `user.id` (Theme C, migration 0004), except
// `audit_log.actor_user_id`, which outlives the user on purpose.
//
// Every enum-like `text` column carries a CHECK so a bad write fails in
// Postgres, not just in zod. The value lists come from `@midnite/studio-shared`
// where the wire carries them, so the two cannot drift.

/** `'a', 'b'` for a CHECK's `in (...)` list. Values are literals from this file, never input. */
const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

const createdAt = () => timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow()
    .$onUpdate(() => sql`now()`);

/** Case-insensitive text (Postgres `citext`; the extension is created in migration 0001). */
const citext = customType<{ data: string }>({ dataType: () => 'citext' });

export const TENANT_KINDS = ['personal', 'team'] as const;
export const SUBSCRIPTION_SOURCES = ['stripe', 'admin'] as const;

/** A billing and membership unit: one personal tenant per user, plus any teams. */
export const tenants = pgTable(
  'tenants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    kind: text('kind', { enum: TENANT_KINDS }).notNull(),
    stripeCustomerId: text('stripe_customer_id').unique(),
    // Null once the creator deletes their account: a team outlives its creator
    // (their personal tenant is deleted with them, see `DELETE /api/v1/me`).
    createdBy: text('created_by').references((): AnyPgColumn => user.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('tenants_kind_check', sql`${t.kind} in (${inList(TENANT_KINDS)})`),
    // One personal tenant per user: two racing provisioning batches cannot both commit.
    uniqueIndex('tenants_one_personal_per_user').on(t.createdBy).where(sql`${t.kind} = 'personal'`),
  ],
);

export const memberships = pgTable(
  'memberships',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ROLES }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.userId] }),
    index('memberships_user_id_idx').on(t.userId),
    check('memberships_role_check', sql`${t.role} in (${inList(ROLES)})`),
  ],
);

/**
 * A pending invitation. `token_hash` is the hex sha-256 of a 32-byte random
 * token; the raw token exists only in the emailed link, so a leaked row cannot
 * be redeemed.
 */
export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    email: citext('email').notNull(),
    role: text('role', { enum: ROLES }).notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true, mode: 'date' }),
    // An invite dies with whoever sent it.
    invitedBy: text('invited_by')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('invites_tenant_id_idx').on(t.tenantId),
    check('invites_role_check', sql`${t.role} in (${inList(ROLES)})`),
  ],
);

/**
 * The plan catalogue: exactly `free`, `pro`, `team`, inserted by migration
 * 0003. `stripe_price_id` is null there and filled from the environment by
 * `seedPlanPrices` (`db/plans.ts`); it stays null for `free`. `plans_id_check`
 * pins the ids to `PLAN_IDS`: a new plan is a migration that widens it, by design.
 */
export const plans = pgTable(
  'plans',
  {
    id: text('id', { enum: PLAN_IDS }).primaryKey(),
    name: text('name').notNull(),
    stripePriceId: text('stripe_price_id'),
    seatBased: boolean('seat_based').notNull(),
    sort: integer('sort').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('plans_id_check', sql`${t.id} in (${inList(PLAN_IDS)})`)],
);

/** A tenant's one live subscription (`tenant_id` is unique). */
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .unique()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: text('plan_id', { enum: PLAN_IDS })
      .notNull()
      .references(() => plans.id),
    status: text('status', { enum: SUBSCRIPTION_STATUSES }).notNull(),
    // e.g. `payment_failed`, `admin_override`, `canceled_by_user`.
    statusReason: text('status_reason'),
    startDate: timestamp('start_date', { withTimezone: true, mode: 'date' }).notNull(),
    // The current period's end.
    endDate: timestamp('end_date', { withTimezone: true, mode: 'date' }),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    seats: integer('seats').notNull().default(1),
    stripeSubscriptionId: text('stripe_subscription_id').unique(),
    /**
     * The `created` time of the Stripe event this row was last written from
     * (Theme E). The webhook applies an event only when it is not older than
     * this, so a late-delivered `customer.subscription.updated` cannot undo a newer one.
     */
    stripeSyncedAt: timestamp('stripe_synced_at', { withTimezone: true, mode: 'date' }),
    source: text('source', { enum: SUBSCRIPTION_SOURCES }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('subscriptions_status_check', sql`${t.status} in (${inList(SUBSCRIPTION_STATUSES)})`),
    check('subscriptions_source_check', sql`${t.source} in (${inList(SUBSCRIPTION_SOURCES)})`),
    check('subscriptions_seats_check', sql`${t.seats} >= 1`),
  ],
);

/**
 * What Stripe tells us about a saved payment method, and nothing more: the
 * full number, security code and billing address stay at Stripe. `schema.test.ts` pins
 * this column list; widening it is a deliberate, reviewed change.
 */
export const paymentMethods = pgTable(
  'payment_methods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    stripePaymentMethodId: text('stripe_payment_method_id').notNull().unique(),
    // `card`, `sepa_debit`, `link`, …
    type: text('type').notNull(),
    brand: text('brand'),
    last4: char('last4', { length: 4 }),
    expMonth: integer('exp_month'),
    expYear: integer('exp_year'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('payment_methods_tenant_id_idx').on(t.tenantId)],
);

/** Invoices mirrored from Stripe. Amounts are minor units (cents). */
export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    stripeInvoiceId: text('stripe_invoice_id').notNull().unique(),
    dueDate: timestamp('due_date', { withTimezone: true, mode: 'date' }),
    amountDue: integer('amount_due').notNull(),
    amountPaid: integer('amount_paid').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    status: text('status', { enum: ACCOUNT_INVOICE_STATUSES }).notNull(),
    hostedInvoiceUrl: text('hosted_invoice_url'),
    periodStart: timestamp('period_start', { withTimezone: true, mode: 'date' }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('invoices_tenant_id_idx').on(t.tenantId),
    check('invoices_status_check', sql`${t.status} in (${inList(ACCOUNT_INVOICE_STATUSES)})`),
  ],
);

/**
 * Every Stripe webhook event the server has taken on (Theme E). The id is
 * Stripe's `evt_…`; an event already here is answered 200 without being
 * applied again, which is what makes Stripe's at-least-once delivery safe.
 */
export const stripeEvents = pgTable('stripe_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

/**
 * Append-only: nothing in `src/` updates or deletes a row (`schema.test.ts`
 * greps for it), and migration 0003 adds triggers that refuse UPDATE, DELETE
 * and TRUNCATE in Postgres. No `updated_at`, and no FKs — an entry outlives its tenant and user.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Null = the system or a webhook. A user id (text, see above).
    actorUserId: text('actor_user_id'),
    tenantId: uuid('tenant_id'),
    // e.g. `subscription.override`, `membership.role_changed`.
    action: text('action').notNull(),
    target: text('target').notNull(),
    meta: jsonb('meta').$type<Record<string, unknown>>().notNull().default({}),
    at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [index('audit_log_tenant_id_at_idx').on(t.tenantId, t.at), index('audit_log_at_idx').on(t.at)],
);

// ── Better Auth (Theme C) ───────────────────────────────────────────────────
//
// Better Auth's four core tables, in the shape its Drizzle adapter reads (the
// JS keys are its field names; the columns are snake_case). Ids are Better
// Auth's own random strings. Three columns are ours, declared to Better Auth as
// `additionalFields` with `input: false` in `src/auth/auth.ts` so no sign-up
// body can set them: `user.is_platform_admin`, `user.default_tenant_id` and
// `session.audience`.

/** Who a session was issued for. `app`: a Midnite app or the hosted pages; `admin`: the admin app (Theme G). */
export const SESSION_AUDIENCES = ['app', 'admin'] as const;
export type SessionAudience = (typeof SESSION_AUDIENCES)[number];

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  // The personal tenant made at sign-up; null only between the user insert and
  // the provisioning batch, or after that tenant is gone.
  defaultTenantId: uuid('default_tenant_id').references((): AnyPgColumn => tenants.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    token: text('token').notNull().unique(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    audience: text('audience', { enum: SESSION_AUDIENCES }).notNull().default('app'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('session_user_id_idx').on(t.userId),
    check('session_audience_check', sql`${t.audience} in (${inList(SESSION_AUDIENCES)})`),
  ],
);

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true, mode: 'date' }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true, mode: 'date' }),
    scope: text('scope'),
    // The scrypt hash Better Auth writes for an email + password account.
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('account_user_id_idx').on(t.userId)],
);

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
);

// ── Desktop sign-in (Theme C) ───────────────────────────────────────────────
//
// RFC 8252 loopback + PKCE for the desktop apps (`src/auth/desktop.ts`). A
// request lives 10 minutes and is consumed once, when the browser that signed
// in is sent back to the app; the one-time code it mints lives 60 seconds and
// is deleted by the exchange that redeems it, right or wrong. Only the code's
// sha-256 is stored, so a leaked row cannot be redeemed.

export const DESKTOP_CLIENTS = DESKTOP_AUTH_CLIENTS;
export type DesktopClient = (typeof DESKTOP_CLIENTS)[number];

export const desktopAuthRequests = pgTable(
  'desktop_auth_requests',
  {
    // 32 random bytes, base64url: it rides in the login page's URL.
    id: text('id').primaryKey(),
    client: text('client', { enum: DESKTOP_CLIENTS }).notNull(),
    redirectUri: text('redirect_uri').notNull(),
    state: text('state').notNull(),
    codeChallenge: text('code_challenge').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('desktop_auth_requests_expires_at_idx').on(t.expiresAt),
    check('desktop_auth_requests_client_check', sql`${t.client} in (${inList(DESKTOP_CLIENTS)})`),
  ],
);

export const desktopAuthCodes = pgTable(
  'desktop_auth_codes',
  {
    codeHash: text('code_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    client: text('client', { enum: DESKTOP_CLIENTS }).notNull(),
    codeChallenge: text('code_challenge').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('desktop_auth_codes_expires_at_idx').on(t.expiresAt),
    check('desktop_auth_codes_client_check', sql`${t.client} in (${inList(DESKTOP_CLIENTS)})`),
  ],
);

// ── Admin console (Theme G) ─────────────────────────────────────────────────

/**
 * Failed admin sign-ins per email, for the lockout in `src/admin/lockout.ts`:
 * ten failures inside a fifteen-minute window lock that email's admin sign-in
 * for fifteen minutes. One row per email (lower-cased); a success deletes it.
 * Nothing here is a credential, and the row says nothing about whether the
 * email belongs to anyone.
 */
export const adminSignInAttempts = pgTable('admin_sign_in_attempts', {
  email: text('email').primaryKey(),
  failures: integer('failures').notNull(),
  windowStartedAt: timestamp('window_started_at', { withTimezone: true, mode: 'date' }).notNull(),
  lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'date' }),
});

// ── Remote config (Phase 157 Theme A) ───────────────────────────────────────

export const configDrafts = pgTable('config_drafts', {
  id: text('id').primaryKey(),
  body: jsonb('body').notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: updatedAt(),
});

export const configVersions = pgTable('config_versions', {
  version: serial('version').primaryKey(),
  body: jsonb('body').notNull(),
  publishedBy: text('published_by').notNull(),
  publishedAt: createdAt(),
});
