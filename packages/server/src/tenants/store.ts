import { randomUUID } from 'node:crypto';

import type { Role } from '@midnite/studio-shared/account';
import type { TenantKind } from '@midnite/studio-shared/tenants';
import { and, asc, count, eq, gt, isNull, sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { auditLog, invites, memberships, subscriptions, tenants, user } from '../db/schema';
import type { Membership } from '../lib/authz';

// Phase 156 Theme F — every read and write the tenant routes make, behind one
// interface so the handlers take it as a dependency and the tests pass the
// in-memory fake (`memory-store.ts`) instead of Neon. Each write that changes who
// belongs to a tenant goes out as one `db.batch` (one transaction) together with
// its `audit_log` row, so the log never misses a change that landed.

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
  /** Invites neither accepted nor expired at `now`. */
  pendingInviteCount(tenantId: string, now: Date): Promise<number>;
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
  /** Marks the invite accepted, adds the membership and logs it. */
  acceptInvite(input: { invite: InviteRow; userId: string; now: Date }): Promise<void>;
  setRole(input: { tenantId: string; userId: string; role: Role; previousRole: Role; actorUserId: string }): Promise<void>;
  /** Removes the membership and, if it was the member's default tenant, points them back at their personal one. */
  removeMember(input: { tenantId: string; userId: string; actorUserId: string }): Promise<void>;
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

    async pendingInviteCount(tenantId, now) {
      const [row] = await getDb()
        .select({ n: count() })
        .from(invites)
        .where(and(eq(invites.tenantId, tenantId), isNull(invites.acceptedAt), gt(invites.expiresAt, now)));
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
      const db = getDb();
      await db.batch([
        db.update(invites).set({ acceptedAt: now }).where(and(eq(invites.id, invite.id), isNull(invites.acceptedAt))),
        db.insert(memberships).values({ tenantId: invite.tenantId, userId, role: invite.role }).onConflictDoNothing(),
        audit(db, {
          actorUserId: userId,
          tenantId: invite.tenantId,
          action: AUDIT_ACTIONS.inviteAccepted,
          target: `user:${userId}`,
          meta: { inviteId: invite.id, role: invite.role },
        }),
      ]);
    },

    async setRole({ tenantId, userId, role, previousRole, actorUserId }) {
      const db = getDb();
      await db.batch([
        db.update(memberships).set({ role }).where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId))),
        audit(db, { actorUserId, tenantId, action: AUDIT_ACTIONS.roleChanged, target: `user:${userId}`, meta: { from: previousRole, to: role } }),
      ]);
    },

    async removeMember({ tenantId, userId, actorUserId }) {
      const db = getDb();
      // Their personal tenant: where `GET /api/v1/me` lands them once this one is gone.
      const personal = sql`(select ${memberships.tenantId} from ${memberships}
        inner join ${tenants} on ${tenants.id} = ${memberships.tenantId}
        where ${memberships.userId} = ${userId} and ${tenants.kind} = 'personal' limit 1)`;
      await db.batch([
        db.delete(memberships).where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId))),
        db
          .update(user)
          .set({ defaultTenantId: personal })
          .where(and(eq(user.id, userId), eq(user.defaultTenantId, tenantId))),
        audit(db, { actorUserId, tenantId, action: AUDIT_ACTIONS.memberRemoved, target: `user:${userId}` }),
      ]);
    },

    async setDefaultTenant(userId, tenantId) {
      await getDb().update(user).set({ defaultTenantId: tenantId }).where(eq(user.id, userId));
    },
  };
}
