import type { PlanId, SubscriptionStatus } from '@midnite/studio-shared/account';
import {
  ADMIN_PAGE_SIZE,
  type AdminAuditPage,
  type AdminOverview,
  type AdminSubscription,
  type AdminSubscriptionRow,
  type AdminTenantDetail,
  type AdminUserDetail,
  type AdminUserPage,
} from '@midnite/studio-shared/admin';
import { and, count, desc, eq, gt, gte, ilike, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';

import { soleAdminTeamIds } from '../account/delete';
import type { Db } from '../db/client';
import {
  auditLog,
  invoices,
  memberships,
  paymentMethods,
  session,
  subscriptions,
  tenants,
  user,
  verification,
} from '../db/schema';

// Everything the admin API reads and writes, behind one interface so the
// handlers are tested with a fake (`handlers.test.ts`) and never reach Neon.
// Every mutation writes its `audit_log` row in the same `db.batch` (one
// transaction), with the acting admin as `actor_user_id`.

/** Subscriptions counted as live: what Stripe still bills, and what an override must not silently shadow. */
/** `GET /api/admin/subscriptions` answers at most this many, newest first, and says when it cut the list. */
export const SUBSCRIPTION_LIST_LIMIT = 200;

export const LIVE_STATUSES = ['active', 'trialing', 'past_due'] as const satisfies readonly SubscriptionStatus[];

export interface StoredSubscription extends AdminSubscription {
  stripeSubscriptionId: string | null;
}

export interface OverrideInput {
  planId: PlanId;
  status: SubscriptionStatus;
  statusReason: string;
  endDate: Date | null;
  /** The Stripe subscription cancelled first, if there was one (recorded in the audit row). */
  cancelledStripeSubscriptionId: string | null;
}

export interface AdminStore {
  overview(now: Date): Promise<AdminOverview>;
  listUsers(query: { q?: string; cursor?: Cursor }): Promise<AdminUserPage>;
  getUser(userId: string, now: Date): Promise<AdminUserDetail | null>;
  revokeSessions(actorUserId: string, userId: string): Promise<number>;
  personalTenantIds(userId: string): Promise<string[]>;
  /** Of `tenantIds`, those with a live Stripe subscription (what a delete would leave Stripe billing). */
  liveStripeTenantIds(tenantIds: readonly string[]): Promise<string[]>;
  /** Ends one admin session (sign-out), audited. */
  endAdminSession(actorUserId: string, sessionToken: string): Promise<void>;
  soleAdminTeamIds(userId: string): Promise<string[]>;
  deleteUser(actorUserId: string, target: { id: string; email: string }, personalTenantIds: readonly string[]): Promise<void>;
  getTenant(tenantId: string): Promise<AdminTenantDetail | null>;
  getSubscription(tenantId: string): Promise<StoredSubscription | null>;
  overrideSubscription(actorUserId: string, tenantId: string, input: OverrideInput, now: Date): Promise<AdminSubscription>;
  listSubscriptions(filter: { plan?: PlanId; status?: SubscriptionStatus }): Promise<{ items: AdminSubscriptionRow[]; truncated: boolean }>;
  listAudit(query: { action?: string; actor?: string; cursor?: Cursor }): Promise<AdminAuditPage>;
}

// ── Cursors ─────────────────────────────────────────────────────────────────

/**
 * A keyset cursor: the last row's sort time and id. Opaque on the wire. `at` is
 * Postgres's own text for the timestamp (microseconds), not a JS `Date`
 * (milliseconds): a `defaultNow()` column holds microseconds, and a cursor
 * truncated to the millisecond would skip rows in that sub-millisecond gap.
 */
export interface Cursor {
  at: string;
  id: string;
}

/** What a cursor's `at` may look like: `2026-12-12 12:00:00.123456+00`. */
const PG_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2})?|Z)?$/;

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify([cursor.at, cursor.id]), 'utf8').toString('base64url');
}

/** The cursor, or null when `raw` is not one this server wrote. */
export function decodeCursor(raw: string): Cursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [at, id] = parsed;
    if (typeof at !== 'string' || typeof id !== 'string' || id.length === 0 || id.length > 128) return null;
    return PG_TIMESTAMP.test(at) ? { at, id } : null;
  } catch {
    return null;
  }
}

/** `%`/`_`/`\` taken literally in an ILIKE pattern. */
export const likeEscape = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

const iso = (d: Date) => d.toISOString();
const isoOrNull = (d: Date | null) => (d ? d.toISOString() : null);

function toSubscription(row: typeof subscriptions.$inferSelect): StoredSubscription {
  return {
    planId: row.planId,
    status: row.status,
    statusReason: row.statusReason,
    startDate: iso(row.startDate),
    endDate: isoOrNull(row.endDate),
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    seats: row.seats,
    source: row.source,
    hasStripeSubscription: row.stripeSubscriptionId !== null,
    stripeSubscriptionId: row.stripeSubscriptionId,
  };
}

const publicSubscription = ({ stripeSubscriptionId: _omit, ...rest }: StoredSubscription): AdminSubscription => rest;

/** Keyset "older than the cursor" on (time desc, id desc). */
function olderThan(time: typeof user.createdAt | typeof auditLog.at, id: typeof user.id | typeof auditLog.id, cursor?: Cursor): SQL | undefined {
  if (!cursor) return undefined;
  const at = sql`${cursor.at}::timestamptz`;
  return sql`(${time} < ${at} or (${time} = ${at} and ${id} < ${cursor.id}))`;
}

/** The column as Postgres prints it, full precision, for the next cursor. */
const pgText = (column: typeof user.createdAt | typeof auditLog.at) => sql<string>`${column}::text`;

// ── Postgres ────────────────────────────────────────────────────────────────

/**
 * The override's two statements, unexecuted (so a test reads their SQL): upsert
 * the tenant's subscription as `source: 'admin'`, and the audit row carrying the
 * reason, the previous plan and any Stripe subscription cancelled first.
 */
export function overrideSubscriptionQueries(
  db: Db,
  actorUserId: string,
  tenantId: string,
  input: OverrideInput,
  now: Date,
  previous: typeof subscriptions.$inferSelect | null,
) {
  const values = {
    planId: input.planId,
    status: input.status,
    statusReason: input.statusReason,
    startDate: now,
    endDate: input.endDate,
    cancelAtPeriodEnd: false,
    // An override owns the row: a Stripe id left on it would let a late webhook
    // for the cancelled subscription rewrite what the admin just set.
    stripeSubscriptionId: null,
    source: 'admin' as const,
    updatedAt: now,
  };
  return [
    db
      .insert(subscriptions)
      .values({ tenantId, ...values })
      .onConflictDoUpdate({ target: subscriptions.tenantId, set: values })
      .returning(),
    db.insert(auditLog).values({
      actorUserId,
      tenantId,
      action: 'subscription.override',
      target: `tenant:${tenantId}`,
      meta: {
        planId: input.planId,
        status: input.status,
        statusReason: input.statusReason,
        endDate: isoOrNull(input.endDate),
        previous: previous ? { planId: previous.planId, status: previous.status, source: previous.source } : null,
        cancelledStripeSubscriptionId: input.cancelledStripeSubscriptionId,
      },
    }),
  ] as const;
}

export function createPostgresAdminStore(getDb: () => Db): AdminStore {
  return {
    async overview(now) {
      const db = getDb();
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const [[users], [allTenants], byPlan, [unpaid], [signUps]] = await Promise.all([
        db.select({ n: count() }).from(user),
        db.select({ n: count() }).from(tenants),
        db
          .select({ planId: subscriptions.planId, n: count() })
          .from(subscriptions)
          .where(inArray(subscriptions.status, ['active', 'trialing']))
          .groupBy(subscriptions.planId),
        db.select({ n: count() }).from(invoices).where(eq(invoices.status, 'UNPAID')),
        db.select({ n: count() }).from(user).where(gte(user.createdAt, weekAgo)),
      ]);
      const activeSubscriptionsByPlan: Record<PlanId, number> = { free: 0, pro: 0, team: 0 };
      for (const row of byPlan) activeSubscriptionsByPlan[row.planId] = Number(row.n);
      return {
        users: Number(users?.n ?? 0),
        tenants: Number(allTenants?.n ?? 0),
        activeSubscriptionsByPlan,
        unpaidInvoices: Number(unpaid?.n ?? 0),
        signUpsLast7Days: Number(signUps?.n ?? 0),
      };
    },

    async listUsers({ q, cursor }) {
      const term = q?.trim();
      const match = term ? or(ilike(user.email, `%${likeEscape(term)}%`), ilike(user.name, `%${likeEscape(term)}%`)) : undefined;
      const rows = await getDb()
        .select({
          id: user.id,
          email: user.email,
          name: user.name,
          isPlatformAdmin: user.isPlatformAdmin,
          createdAt: user.createdAt,
          cursorAt: pgText(user.createdAt),
        })
        .from(user)
        .where(and(match, olderThan(user.createdAt, user.id, cursor)))
        .orderBy(desc(user.createdAt), desc(user.id))
        .limit(ADMIN_PAGE_SIZE + 1);
      const page = rows.slice(0, ADMIN_PAGE_SIZE);
      const last = page.at(-1);
      return {
        items: page.map(({ cursorAt: _c, ...r }) => ({ ...r, name: r.name || null, createdAt: iso(r.createdAt) })),
        nextCursor: rows.length > ADMIN_PAGE_SIZE && last ? encodeCursor({ at: last.cursorAt, id: last.id }) : null,
      };
    },

    async getUser(userId, now) {
      const db = getDb();
      const [found] = await db.select().from(user).where(eq(user.id, userId));
      if (!found) return null;
      const [rows, [sessions]] = await Promise.all([
        db
          .select({ tenantId: tenants.id, tenantName: tenants.name, tenantKind: tenants.kind, role: memberships.role })
          .from(memberships)
          .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
          .where(eq(memberships.userId, userId))
          .orderBy(tenants.name),
        db.select({ n: count() }).from(session).where(and(eq(session.userId, userId), gt(session.expiresAt, now))),
      ]);
      return {
        id: found.id,
        email: found.email,
        name: found.name || null,
        isPlatformAdmin: found.isPlatformAdmin,
        createdAt: iso(found.createdAt),
        emailVerified: found.emailVerified,
        defaultTenantId: found.defaultTenantId,
        activeSessions: Number(sessions?.n ?? 0),
        memberships: rows,
      };
    },

    async revokeSessions(actorUserId, userId) {
      const db = getDb();
      const [deleted] = await db.batch([
        db.delete(session).where(eq(session.userId, userId)).returning({ id: session.id }),
        db.insert(auditLog).values({ actorUserId, action: 'admin.sessions_revoked', target: `user:${userId}`, meta: {} }),
      ]);
      return deleted.length;
    },

    async personalTenantIds(userId) {
      const rows = await getDb()
        .select({ id: tenants.id })
        .from(tenants)
        .where(and(eq(tenants.createdBy, userId), eq(tenants.kind, 'personal')));
      return rows.map((r) => r.id);
    },

    async liveStripeTenantIds(tenantIds) {
      if (tenantIds.length === 0) return [];
      const rows = await getDb()
        .select({ tenantId: subscriptions.tenantId })
        .from(subscriptions)
        .where(
          and(
            inArray(subscriptions.tenantId, [...tenantIds]),
            eq(subscriptions.source, 'stripe'),
            isNotNull(subscriptions.stripeSubscriptionId),
            inArray(subscriptions.status, [...LIVE_STATUSES]),
          ),
        );
      return rows.map((r) => r.tenantId);
    },

    async endAdminSession(actorUserId, sessionToken) {
      const db = getDb();
      await db.batch([
        db.delete(session).where(and(eq(session.token, sessionToken), eq(session.audience, 'admin'))),
        db.insert(auditLog).values({ actorUserId, action: 'admin.signed_out', target: `user:${actorUserId}`, meta: {} }),
      ]);
    },

    async soleAdminTeamIds(userId) {
      return soleAdminTeamIds(getDb(), userId);
    },

    async deleteUser(actorUserId, target, personalTenantIds) {
      const db = getDb();
      // The same statements as `DELETE /api/v1/me` (`account/delete.ts`), with the
      // admin as the actor: the personal tenant (and everything that cascades from
      // it), pending verification tokens, then the user.
      await db.batch([
        db.insert(auditLog).values({
          actorUserId,
          action: 'admin.user.deleted',
          target: `user:${target.id}`,
          meta: { email: target.email, personalTenantIds: [...personalTenantIds] },
        }),
        db.delete(tenants).where(and(eq(tenants.createdBy, target.id), eq(tenants.kind, 'personal'))),
        db.delete(verification).where(eq(verification.identifier, target.email)),
        db.delete(user).where(eq(user.id, target.id)),
      ]);
    },

    async getTenant(tenantId) {
      const db = getDb();
      const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId));
      if (!tenant) return null;
      const [members, [sub], methods, bills] = await Promise.all([
        db
          .select({ userId: user.id, email: user.email, name: user.name, role: memberships.role })
          .from(memberships)
          .innerJoin(user, eq(user.id, memberships.userId))
          .where(eq(memberships.tenantId, tenantId))
          .orderBy(user.email),
        db.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId)),
        db
          .select({
            brand: paymentMethods.brand,
            last4: paymentMethods.last4,
            expMonth: paymentMethods.expMonth,
            expYear: paymentMethods.expYear,
            isDefault: paymentMethods.isDefault,
          })
          .from(paymentMethods)
          .where(eq(paymentMethods.tenantId, tenantId)),
        db
          .select()
          .from(invoices)
          .where(eq(invoices.tenantId, tenantId))
          .orderBy(desc(invoices.periodStart))
          .limit(24),
      ]);
      return {
        id: tenant.id,
        name: tenant.name,
        kind: tenant.kind,
        createdAt: iso(tenant.createdAt),
        members: members.map((m) => ({ ...m, name: m.name || null })),
        subscription: sub ? publicSubscription(toSubscription(sub)) : null,
        paymentMethods: methods,
        invoices: bills.map((b) => ({
          id: b.id,
          status: b.status,
          amountDue: b.amountDue,
          amountPaid: b.amountPaid,
          currency: b.currency,
          periodStart: iso(b.periodStart),
          periodEnd: iso(b.periodEnd),
          hostedInvoiceUrl: b.hostedInvoiceUrl,
        })),
      };
    },

    async getSubscription(tenantId) {
      const [row] = await getDb().select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId));
      return row ? toSubscription(row) : null;
    },

    async overrideSubscription(actorUserId, tenantId, input, now) {
      const db = getDb();
      const [previous] = await db.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId));
      const [[written]] = await db.batch(overrideSubscriptionQueries(db, actorUserId, tenantId, input, now, previous ?? null));
      if (!written) throw new Error('subscription override wrote no row');
      return publicSubscription(toSubscription(written));
    },

    async listSubscriptions({ plan, status }) {
      const rows = await getDb()
        .select({ sub: subscriptions, tenantName: tenants.name })
        .from(subscriptions)
        .innerJoin(tenants, eq(tenants.id, subscriptions.tenantId))
        .where(and(plan ? eq(subscriptions.planId, plan) : undefined, status ? eq(subscriptions.status, status) : undefined))
        .orderBy(desc(subscriptions.updatedAt))
        .limit(SUBSCRIPTION_LIST_LIMIT + 1);
      return {
        items: rows
          .slice(0, SUBSCRIPTION_LIST_LIMIT)
          .map(({ sub, tenantName }) => ({ ...publicSubscription(toSubscription(sub)), tenantId: sub.tenantId, tenantName })),
        truncated: rows.length > SUBSCRIPTION_LIST_LIMIT,
      };
    },

    async listAudit({ action, actor, cursor }) {
      const rows = await getDb()
        .select({
          id: auditLog.id,
          actorUserId: auditLog.actorUserId,
          tenantId: auditLog.tenantId,
          action: auditLog.action,
          target: auditLog.target,
          meta: auditLog.meta,
          at: auditLog.at,
          cursorAt: pgText(auditLog.at),
        })
        .from(auditLog)
        .where(
          and(
            action ? eq(auditLog.action, action) : undefined,
            actor ? eq(auditLog.actorUserId, actor) : undefined,
            olderThan(auditLog.at, auditLog.id, cursor),
          ),
        )
        .orderBy(desc(auditLog.at), desc(auditLog.id))
        .limit(ADMIN_PAGE_SIZE + 1);
      const page = rows.slice(0, ADMIN_PAGE_SIZE);
      const last = page.at(-1);
      return {
        items: page.map(({ cursorAt: _c, ...r }) => ({ ...r, at: iso(r.at) })),
        nextCursor: rows.length > ADMIN_PAGE_SIZE && last ? encodeCursor({ at: last.cursorAt, id: last.id }) : null,
      };
    },
  };
}
