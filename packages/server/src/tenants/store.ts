import { randomUUID } from 'node:crypto';

import type { Role } from '@midnite/studio-shared/account';
import type { TenantKind } from '@midnite/studio-shared/tenants';
import { and, asc, count, eq, gt, isNull, ne, sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { auditLog, invites, memberships, subscriptions, tenants, user } from '../db/schema';
import type { Membership } from '../lib/authz';

// Phase 156 Theme F — every read and write the tenant routes make, behind one
// interface so the handlers take it as a dependency and the tests pass the
// in-memory fake (`memory-store.ts`) instead of Neon. Each write that changes who
// belongs to a tenant goes out as one `db.batch` (one transaction) together with
// its `audit_log` row, so the log never misses a change that landed.
//
// The invariants are checked by the routes first (`invariants.ts`, for a clear
// answer) and again inside the write itself: accept, role change and removal are
// each one statement whose data-modifying CTEs write the audit row only when the
// guarded change actually happened. That closes the double-accept race outright
// (the second UPDATE re-checks `accepted_at is null` on the locked row) and
// narrows the seat-limit and last-admin races to two statements committing in
// the same instant; full serialisation would need a SERIALIZABLE transaction,
// which Neon's HTTP batch does not expose through Drizzle.

export interface TenantRow {
  id: string;
  name: string;
  kind: TenantKind;
}

export interface MemberRow {
  userId: string;
  email: string;
  name: string | null;
  role: Role;
  joinedAt: Date;
}

export interface InviteRow {
  id: string;
  tenantId: string;
  email: string;
  role: Role;
  expiresAt: Date;
  acceptedAt: Date | null;
}

export interface TenantStore {
  findMembership(tenantId: string, userId: string): Promise<Membership | null>;
  /** Every tenant `userId` belongs to, with their role and whether it is their default. */
  listForUser(userId: string): Promise<(TenantRow & { role: Role; isDefault: boolean })[]>;
  getTenant(tenantId: string): Promise<TenantRow | null>;
  listMembers(tenantId: string): Promise<MemberRow[]>;
  /** The subscription's `seats`, or null when the tenant has no subscription row. */
  seats(tenantId: string): Promise<number | null>;
  /** Invites neither accepted nor expired at `now`, other than one to `exceptEmail` (which a new invite replaces). */
  pendingInviteCount(tenantId: string, now: Date, exceptEmail?: string): Promise<number>;
  /** A `team` tenant with `userId` as its admin and a `free` subscription. */
  createTeamTenant(input: { name: string; userId: string; now: Date }): Promise<TenantRow>;
  renameTenant(input: { tenantId: string; name: string; actorUserId: string }): Promise<void>;
  createInvite(input: {
    tenantId: string;
    email: string;
    role: Role;
    tokenHash: string;
    expiresAt: Date;
    invitedBy: string;
  }): Promise<{ id: string }>;
  findInviteByHash(tokenHash: string): Promise<InviteRow | null>;
  /**
   * Marks the invite accepted, adds the membership and logs it — only if the
   * invite is still unused and the tenant still has a seat. False = nothing written.
   */
  acceptInvite(input: { invite: InviteRow; userId: string; now: Date }): Promise<boolean>;
  /** Changes the role and logs it — unless that would leave no admin. False = nothing written. */
  setRole(input: { tenantId: string; userId: string; role: Role; previousRole: Role; actorUserId: string }): Promise<boolean>;
  /**
   * Removes the membership (never the last admin's) and, if it was the member's
   * default tenant, points them back at their personal one. False = nothing written.
   */
  removeMember(input: { tenantId: string; userId: string; actorUserId: string }): Promise<boolean>;
  setDefaultTenant(userId: string, tenantId: string): Promise<void>;
}

export const AUDIT_ACTIONS = {
  tenantCreated: 'tenant.created',
  tenantRenamed: 'tenant.renamed',
  inviteCreated: 'invite.created',
  inviteAccepted: 'invite.accepted',
  roleChanged: 'membership.role_changed',
  memberRemoved: 'membership.removed',
} as const;

export function createPostgresTenantStore(getDb: () => Db): TenantStore {
  const audit = (db: Db, entry: { actorUserId: string | null; tenantId: string; action: string; target: string; meta?: Record<string, unknown> }) =>
    db.insert(auditLog).values({ ...entry, meta: entry.meta ?? {} });

  return {
    async findMembership(tenantId, userId) {
      const [row] = await getDb()
        .select({ tenantId: memberships.tenantId, userId: memberships.userId, role: memberships.role })
        .from(memberships)
        .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
        .limit(1);
      return row ?? null;
    },

    async listForUser(userId) {
      const rows = await getDb()
        .select({
          id: tenants.id,
          name: tenants.name,
          kind: tenants.kind,
          role: memberships.role,
          defaultTenantId: user.defaultTenantId,
        })
        .from(memberships)
        .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
        .innerJoin(user, eq(user.id, memberships.userId))
        .where(eq(memberships.userId, userId))
        .orderBy(asc(tenants.kind), asc(tenants.name));
      return rows.map(({ defaultTenantId, ...row }) => ({ ...row, isDefault: row.id === defaultTenantId }));
    },

    async getTenant(tenantId) {
      const [row] = await getDb()
        .select({ id: tenants.id, name: tenants.name, kind: tenants.kind })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      return row ?? null;
    },

    async listMembers(tenantId) {
      const rows = await getDb()
        .select({
          userId: memberships.userId,
          email: user.email,
          name: user.name,
          role: memberships.role,
          joinedAt: memberships.createdAt,
        })
        .from(memberships)
        .innerJoin(user, eq(user.id, memberships.userId))
        .where(eq(memberships.tenantId, tenantId))
        .orderBy(asc(memberships.createdAt));
      return rows.map((row) => ({ ...row, name: row.name || null }));
    },

    async seats(tenantId) {
      const [row] = await getDb()
        .select({ seats: subscriptions.seats })
        .from(subscriptions)
        .where(eq(subscriptions.tenantId, tenantId))
        .limit(1);
      return row?.seats ?? null;
    },

    async pendingInviteCount(tenantId, now, exceptEmail) {
      const [row] = await getDb()
        .select({ n: count() })
        .from(invites)
        .where(
          and(
            eq(invites.tenantId, tenantId),
            isNull(invites.acceptedAt),
            gt(invites.expiresAt, now),
            exceptEmail === undefined ? undefined : ne(invites.email, exceptEmail),
          ),
        );
      return row?.n ?? 0;
    },

    async createTeamTenant({ name, userId, now }) {
      const db = getDb();
      const id = randomUUID();
      await db.batch([
        db.insert(tenants).values({ id, name, kind: 'team', createdBy: userId }),
        db.insert(memberships).values({ tenantId: id, userId, role: 'admin' }),
        db.insert(subscriptions).values({ tenantId: id, planId: 'free', status: 'active', source: 'admin', startDate: now }),
        audit(db, { actorUserId: userId, tenantId: id, action: AUDIT_ACTIONS.tenantCreated, target: `tenant:${id}`, meta: { name } }),
      ]);
      return { id, name, kind: 'team' };
    },

    async renameTenant({ tenantId, name, actorUserId }) {
      const db = getDb();
      await db.batch([
        db.update(tenants).set({ name }).where(eq(tenants.id, tenantId)),
        audit(db, { actorUserId, tenantId, action: AUDIT_ACTIONS.tenantRenamed, target: `tenant:${tenantId}`, meta: { name } }),
      ]);
    },

    async createInvite({ tenantId, email, role, tokenHash, expiresAt, invitedBy }) {
      const db = getDb();
      const id = randomUUID();
      // The email is not written to the log: the invite row holds it, and the log outlives the row.
      await db.batch([
        // A new invite to the same address replaces any pending one: the old link stops working and frees its seat.
        db
          .update(invites)
          .set({ expiresAt: sql`now()` })
          .where(and(eq(invites.tenantId, tenantId), eq(invites.email, email), isNull(invites.acceptedAt), gt(invites.expiresAt, sql`now()`))),
        db.insert(invites).values({ id, tenantId, email, role, tokenHash, expiresAt, invitedBy }),
        audit(db, { actorUserId: invitedBy, tenantId, action: AUDIT_ACTIONS.inviteCreated, target: `invite:${id}`, meta: { role } }),
      ]);
      return { id };
    },

    async findInviteByHash(tokenHash) {
      const [row] = await getDb()
        .select({
          id: invites.id,
          tenantId: invites.tenantId,
          email: invites.email,
          role: invites.role,
          expiresAt: invites.expiresAt,
          acceptedAt: invites.acceptedAt,
        })
        .from(invites)
        .where(eq(invites.tokenHash, tokenHash))
        .limit(1);
      return row ?? null;
    },

    async acceptInvite({ invite, userId, now }) {
      const seatsLeft = sql`(select count(*) from ${memberships} where ${memberships.tenantId} = ${invite.tenantId})
        < coalesce((select ${subscriptions.seats} from ${subscriptions} where ${subscriptions.tenantId} = ${invite.tenantId}), 1)`;
      const meta = JSON.stringify({ inviteId: invite.id, role: invite.role });
      const result = await getDb().execute(sql`
        with accepted as (
          update ${invites} set accepted_at = ${now.toISOString()}::timestamptz, updated_at = now()
          where ${invites.id} = ${invite.id} and ${invites.acceptedAt} is null and ${seatsLeft}
          returning ${invites.tenantId} as tenant_id, ${invites.role} as role
        ), joined as (
          insert into ${memberships} (tenant_id, user_id, role)
          select tenant_id, ${userId}, role from accepted
          on conflict do nothing
          returning tenant_id
        )
        insert into ${auditLog} (actor_user_id, tenant_id, action, target, meta)
        select ${userId}, tenant_id, ${AUDIT_ACTIONS.inviteAccepted}, ${`user:${userId}`}, ${meta}::jsonb from joined
        returning 1 as ok`);
      return result.rows.length > 0;
    },

    async setRole({ tenantId, userId, role, previousRole, actorUserId }) {
      const meta = JSON.stringify({ from: previousRole, to: role });
      const result = await getDb().execute(sql`
        with changed as (
          update ${memberships} set role = ${role}, updated_at = now()
          where ${memberships.tenantId} = ${tenantId} and ${memberships.userId} = ${userId}
            and (${role} = 'admin' or ${memberships.role} <> 'admin'
              or (select count(*) from ${memberships} m where m.tenant_id = ${tenantId} and m.role = 'admin') > 1)
          returning ${memberships.userId} as user_id
        )
        insert into ${auditLog} (actor_user_id, tenant_id, action, target, meta)
        select ${actorUserId}, ${tenantId}::uuid, ${AUDIT_ACTIONS.roleChanged}, 'user:' || user_id, ${meta}::jsonb from changed
        returning 1 as ok`);
      return result.rows.length > 0;
    },

    async removeMember({ tenantId, userId, actorUserId }) {
      // Their personal tenant: where `GET /api/v1/me` lands them once this one is gone.
      const personal = sql`(select p.tenant_id from ${memberships} p
        inner join ${tenants} t on t.id = p.tenant_id
        where p.user_id = ${userId} and t.kind = 'personal' limit 1)`;
      const result = await getDb().execute(sql`
        with removed as (
          delete from ${memberships}
          where ${memberships.tenantId} = ${tenantId} and ${memberships.userId} = ${userId}
            and (${memberships.role} <> 'admin'
              or (select count(*) from ${memberships} m where m.tenant_id = ${tenantId} and m.role = 'admin') > 1)
          returning ${memberships.userId} as user_id
        ), repointed as (
          update ${user} set default_tenant_id = ${personal}
          where ${user.id} in (select user_id from removed) and ${user.defaultTenantId} = ${tenantId}
          returning 1
        )
        insert into ${auditLog} (actor_user_id, tenant_id, action, target, meta)
        select ${actorUserId}, ${tenantId}::uuid, ${AUDIT_ACTIONS.memberRemoved}, 'user:' || user_id, '{}'::jsonb from removed
        returning 1 as ok`);
      return result.rows.length > 0;
    },

    async setDefaultTenant(userId, tenantId) {
      await getDb().update(user).set({ defaultTenantId: tenantId }).where(eq(user.id, userId));
    },
  };
}
