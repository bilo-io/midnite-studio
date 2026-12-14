import { z } from 'zod';

// Midnyte Accounts wire contract (Phase 156). What `packages/server`'s
// `/api/v1` routes answer and what every app parses those answers with. zod
// only: the server, the desktop apps and the admin app all import it.
//
// Dates on the wire are ISO-8601 strings, never `Date`s: JSON has no date type,
// so a schema that expected one would fail on every real response.

/** The plans `plans.id` is seeded with. */
export const PLAN_IDS = ['free', 'pro', 'team'] as const;
export const PlanIdSchema = z.enum(PLAN_IDS);
export type PlanId = z.infer<typeof PlanIdSchema>;

/** A member's role within one tenant (`memberships.role`). */
export const ROLES = ['viewer', 'editor', 'admin'] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

/** `subscriptions.status`. */
export const SUBSCRIPTION_STATUSES = ['active', 'inactive', 'trialing', 'past_due', 'canceled'] as const;
export const SubscriptionStatusSchema = z.enum(SUBSCRIPTION_STATUSES);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;

/** `invoices.status`: Stripe's states collapsed to the three a user acts on. */
export const ACCOUNT_INVOICE_STATUSES = ['PAID', 'UNPAID', 'VOID'] as const;
export const InvoiceStatusSchema = z.enum(ACCOUNT_INVOICE_STATUSES);
export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;

const isoDateTime = z.iso.datetime({ offset: true });

/** Who is signed in, and in which tenant. */
export const AccountSummarySchema = z.object({
  userId: z.string().min(1),
  email: z.email(),
  name: z.string().nullable(),
  tenantId: z.uuid(),
  tenantName: z.string(),
  role: RoleSchema,
  isPlatformAdmin: z.boolean(),
});
export type AccountSummary = z.infer<typeof AccountSummarySchema>;

/** The tenant's one live subscription. */
export const SubscriptionSummarySchema = z.object({
  planId: PlanIdSchema,
  status: SubscriptionStatusSchema,
  statusReason: z.string().nullable(),
  startDate: isoDateTime,
  endDate: isoDateTime.nullable(),
  cancelAtPeriodEnd: z.boolean(),
});
export type SubscriptionSummary = z.infer<typeof SubscriptionSummarySchema>;

/**
 * What an app may unlock, and until when. An app caches it and re-fetches once
 * `validUntil` passes; `anonymous` is true when nobody is signed in.
 */
export const EntitlementsSchema = z.object({
  planId: PlanIdSchema,
  status: SubscriptionStatusSchema,
  anonymous: z.boolean(),
  features: z.array(z.string()),
  validUntil: isoDateTime,
  fetchedAt: isoDateTime,
});
export type Entitlements = z.infer<typeof EntitlementsSchema>;

/**
 * The entitlements of a signed-out app: the free plan, no features. Both dates
 * are the epoch, so a cached copy is always stale and the next sign-in re-fetches.
 */
export const ANONYMOUS_ENTITLEMENTS: Readonly<Entitlements> = Object.freeze({
  planId: 'free',
  status: 'inactive',
  anonymous: true,
  features: Object.freeze([]) as unknown as string[],
  validUntil: '1970-01-01T00:00:00.000Z',
  fetchedAt: '1970-01-01T00:00:00.000Z',
});

/** One invoice row. Amounts are in the currency's minor units (cents). */
export const InvoiceSummarySchema = z.object({
  id: z.uuid(),
  dueDate: isoDateTime.nullable(),
  amountDue: z.number().int().nonnegative(),
  currency: z.string().length(3),
  status: InvoiceStatusSchema,
  hostedInvoiceUrl: z.url().nullable(),
});
export type InvoiceSummary = z.infer<typeof InvoiceSummarySchema>;

/**
 * Every failure kind an `/api/v1` route answers with. The server's
 * `lib/respond.ts` takes this list from here, so the two cannot drift.
 */
export const API_FAIL_KINDS = [
  'unauthorized',
  'forbidden',
  'not-found',
  'invalid',
  'conflict',
  'rate-limited',
  'error',
] as const;
export const ApiFailKindSchema = z.enum(API_FAIL_KINDS);
export type ApiFailKind = z.infer<typeof ApiFailKindSchema>;

/** `{ ok: false, kind, message }`. */
export const ApiFailSchema = z.object({
  ok: z.literal(false),
  kind: ApiFailKindSchema,
  message: z.string(),
});

/** The `/api/v1` envelope around `data`: `{ ok: true, data }` or `ApiFailSchema`. */
export function ApiResultSchema<T extends z.ZodType>(data: T) {
  return z.discriminatedUnion('ok', [z.object({ ok: z.literal(true), data }), ApiFailSchema]);
}

// ── Desktop sign-in and the account IPC (Theme C) ───────────────────────────

/**
 * Whether an app must be signed in to be used. `false` for the alpha: nothing in
 * Studio or the launcher waits on `account:get` returning an account. Phase 157
 * moves this to its remote flag table as `auth.required`; until then it is this constant.
 */
export const AUTH_REQUIRED = false;

/** Which desktop app is signing in (`client=` on `/desktop/authorize`). */
export const DESKTOP_AUTH_CLIENTS = ['studio', 'launcher'] as const;
export const DesktopAuthClientSchema = z.enum(DESKTOP_AUTH_CLIENTS);
export type DesktopAuthClient = z.infer<typeof DesktopAuthClientSchema>;

/** A desktop session: the bearer token, when it lapses, and who it is for. */
export const AccountSessionSchema = z.object({
  token: z.string().min(1),
  expiresAt: isoDateTime,
  account: AccountSummarySchema,
});
export type AccountSession = z.infer<typeof AccountSessionSchema>;

/** `POST /api/v1/auth/desktop/token { code, code_verifier }`'s answer. */
export const DesktopTokenResponseSchema = ApiResultSchema(AccountSessionSchema);

/** `POST /api/v1/auth/desktop/handoff`'s answer: a one-time code Studio redeems (Phase 156 Theme D). */
export const DesktopHandoffResponseSchema = ApiResultSchema(z.object({ code: z.string().min(1) }));

/**
 * The account channels, shared by Studio and the launcher so both preloads expose
 * the same `account` shape. Request/response over `invoke`; `changed` is a push.
 */
export const ACCOUNT_CHANNELS = {
  get: 'account:get',
  signIn: 'account:signIn',
  signUp: 'account:signUp',
  signOut: 'account:signOut',
  /** Phase 156 Theme D: abandons an in-flight browser sign-in; touches no session. */
  cancel: 'account:cancel',
  changed: 'account:changed',
} as const;

/** The failure arm, `GitOpResult`-style: an expected outcome the UI renders, never a throw. */
export const AccountOpFailureSchema = z.object({
  ok: z.literal(false),
  kind: z.literal('error'),
  message: z.string(),
});
export type AccountOpFailure = z.infer<typeof AccountOpFailureSchema>;

/** `account:get` — the signed-in account, or `null` (signed out is a value, not a failure). */
export const AccountGetResponseSchema = z.union([
  z.object({ ok: z.literal(true), value: AccountSummarySchema.nullable() }),
  AccountOpFailureSchema,
]);
export type AccountGetResponse = z.infer<typeof AccountGetResponseSchema>;

/** `account:signIn` / `account:signUp` — the account once the browser round trip completes. */
export const AccountSignInResponseSchema = z.union([
  z.object({ ok: z.literal(true), value: AccountSummarySchema }),
  AccountOpFailureSchema,
]);
export type AccountSignInResponse = z.infer<typeof AccountSignInResponseSchema>;

/** `account:signOut`. */
export const AccountSignOutResponseSchema = z.union([z.object({ ok: z.literal(true) }), AccountOpFailureSchema]);
export type AccountSignOutResponse = z.infer<typeof AccountSignOutResponseSchema>;

/** The account channels take no payload: the app (`client`) is fixed by main, never chosen by a renderer. */
export const AccountRequestSchema = z.undefined();

/** `window.midniteStudio.account` and `window.midniteLauncher.account` — the same shape in both. */
export interface AccountBridge {
  get(): Promise<AccountGetResponse>;
  /** Opens the system browser on `/login`; resolves once the app holds a session (or it failed / timed out). */
  signIn(): Promise<AccountSignInResponse>;
  /** The same flow, landing on `/signup`. */
  signUp(): Promise<AccountSignInResponse>;
  signOut(): Promise<AccountSignOutResponse>;
  /** Abandons a pending `signIn`/`signUp` (it resolves `cancelled`). Never revokes or clears a session. */
  cancel(): Promise<AccountSignOutResponse>;
  /** Pushed on every sign-in, sign-out and expiry; returns the unsubscribe. */
  onChanged(listener: (account: AccountSummary | null) => void): () => void;
}

// ── Entitlements and billing on the desktop (Phase 156 Theme E) ─────────────

/**
 * Studio's entitlements channels. `get` answers what main holds now (last-good
 * until its `validUntil`, then `ANONYMOUS_ENTITLEMENTS`); `changed` is a push.
 */
export const ENTITLEMENTS_CHANNELS = {
  get: 'entitlements:get',
  changed: 'entitlements:changed',
} as const;

/** `entitlements:get`. */
export const EntitlementsGetResponseSchema = z.union([
  z.object({ ok: z.literal(true), value: EntitlementsSchema }),
  AccountOpFailureSchema,
]);
export type EntitlementsGetResponse = z.infer<typeof EntitlementsGetResponseSchema>;

/** `window.midniteStudio.entitlements`. */
export interface EntitlementsBridge {
  get(): Promise<EntitlementsGetResponse>;
  /** Pushed whenever the effective entitlements change; returns the unsubscribe. */
  onChanged(listener: (entitlements: Entitlements) => void): () => void;
}

/**
 * Studio's billing channels: main asks the server for a Checkout or Customer
 * Portal session with the signed-in bearer and opens it in the system browser.
 * The renderer never sees the token or the URL.
 */
export const BILLING_CHANNELS = {
  checkout: 'billing:checkout',
  portal: 'billing:portal',
} as const;

/** `billing:checkout`'s payload — what `POST /api/v1/billing/checkout` takes. */
export const BillingCheckoutRequestSchema = z.object({
  planId: z.enum(['pro', 'team']),
  seats: z.number().int().min(1).max(1000).optional(),
});
export type BillingCheckoutRequest = z.infer<typeof BillingCheckoutRequestSchema>;

/** `billing:portal` takes no payload. */
export const BillingPortalRequestSchema = z.undefined();

/**
 * `billing:checkout` / `billing:portal`: `{ ok: true }` once the browser is open,
 * or the server's failure kind (`unauthorized` when signed out, `forbidden` for a
 * non-admin, `conflict` when already subscribed…) for the UI to render.
 */
export const BillingOpenResponseSchema = z.union([z.object({ ok: z.literal(true) }), ApiFailSchema]);
export type BillingOpenResponse = z.infer<typeof BillingOpenResponseSchema>;

/** `window.midniteStudio.billing`. */
export interface BillingBridge {
  checkout(request: BillingCheckoutRequest): Promise<BillingOpenResponse>;
  portal(): Promise<BillingOpenResponse>;
}
