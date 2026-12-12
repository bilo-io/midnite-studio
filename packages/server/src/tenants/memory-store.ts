import type { Role } from '@midnite/studio-shared/account';

import { AUDIT_ACTIONS, type InviteRow, type MemberRow, type TenantRow, type TenantStore } from './store';

// An in-memory `TenantStore` for the handler tests: the same contract as the
// Postgres store, with the rows and the audit log in plain arrays to assert on.

export interface MemoryTenantStore extends TenantStore {
  tenants: TenantRow[];
  members: (MemberRow & { tenantId: string })[];
  invites: (InviteRow & { tokenHash: string; invitedBy: string })[];
  seatsByTenant: Map<string, number>;
  defaults: Map<string, string>;
  audit: { actorUserId: string | null; tenantId: string; action: string; target: string; meta: Record<string, unknown> }[];
}

let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

export function createMemoryTenantStore(): MemoryTenantStore {
  const adminCount = (tenantId: string) => store.members.filter((m) => m.tenantId === tenantId && m.role === 'admin').length;
  const store: MemoryTenantStore = {
    tenants: [],
    members: [],
    invites: [],
    seatsByTenant: new Map(),
    defaults: new Map(),
    audit: [],

    async findMembership(tenantId, userId) {
      const m = store.members.find((x) => x.tenantId === tenantId && x.userId === userId);
      return m ? { tenantId, userId, role: m.role } : null;
    },
    async listForUser(userId) {
      return store.members
        .filter((m) => m.userId === userId)
        .map((m) => {
          const t = store.tenants.find((x) => x.id === m.tenantId)!;
          return { ...t, role: m.role, isDefault: store.defaults.get(userId) === t.id };
        });
    },
    async getTenant(tenantId) {
      return store.tenants.find((t) => t.id === tenantId) ?? null;
    },
    async listMembers(tenantId) {
      return store.members.filter((m) => m.tenantId === tenantId).map(({ tenantId: _t, ...m }) => m);
    },
    async seats(tenantId) {
      return store.seatsByTenant.get(tenantId) ?? null;
    },
    async pendingInviteCount(tenantId, now, exceptEmail) {
      return store.invites.filter(
        (i) => i.tenantId === tenantId && !i.acceptedAt && i.expiresAt > now && i.email.toLowerCase() !== exceptEmail?.toLowerCase(),
      ).length;
    },
    async createTeamTenant({ name, userId, now }) {
      const tenant: TenantRow = { id: uuid(), name, kind: 'team' };
      store.tenants.push(tenant);
      store.members.push({ tenantId: tenant.id, userId, email: `${userId}@example.test`, name: null, role: 'admin', joinedAt: now });
      store.seatsByTenant.set(tenant.id, 1);
      store.audit.push({ actorUserId: userId, tenantId: tenant.id, action: AUDIT_ACTIONS.tenantCreated, target: `tenant:${tenant.id}`, meta: { name } });
      return tenant;
    },
    async renameTenant({ tenantId, name, actorUserId }) {
      store.tenants.find((t) => t.id === tenantId)!.name = name;
      store.audit.push({ actorUserId, tenantId, action: AUDIT_ACTIONS.tenantRenamed, target: `tenant:${tenantId}`, meta: { name } });
    },
    async createInvite(input) {
      const id = uuid();
      for (const i of store.invites) {
        if (i.tenantId === input.tenantId && i.email.toLowerCase() === input.email.toLowerCase() && !i.acceptedAt) i.expiresAt = new Date(0);
      }
      store.invites.push({ id, acceptedAt: null, ...input });
      store.audit.push({ actorUserId: input.invitedBy, tenantId: input.tenantId, action: AUDIT_ACTIONS.inviteCreated, target: `invite:${id}`, meta: { role: input.role } });
      return { id };
    },
    async findInviteByHash(tokenHash) {
      const found = store.invites.find((i) => i.tokenHash === tokenHash);
      if (!found) return null;
      const { tokenHash: _h, invitedBy: _b, ...row } = found;
      return row;
    },
    async acceptInvite({ invite, userId, now }) {
      const row = store.invites.find((i) => i.id === invite.id)!;
      const occupied = store.members.filter((m) => m.tenantId === invite.tenantId).length;
      if (row.acceptedAt || occupied >= (store.seatsByTenant.get(invite.tenantId) ?? 1)) return false;
      row.acceptedAt = now;
      store.members.push({ tenantId: invite.tenantId, userId, email: invite.email, name: null, role: invite.role, joinedAt: now });
      store.audit.push({ actorUserId: userId, tenantId: invite.tenantId, action: AUDIT_ACTIONS.inviteAccepted, target: `user:${userId}`, meta: { inviteId: invite.id, role: invite.role } });
      return true;
    },
    async setRole({ tenantId, userId, role, previousRole, actorUserId }) {
      if (role !== 'admin' && previousRole === 'admin' && adminCount(tenantId) <= 1) return false;
      store.members.find((m) => m.tenantId === tenantId && m.userId === userId)!.role = role;
      store.audit.push({ actorUserId, tenantId, action: AUDIT_ACTIONS.roleChanged, target: `user:${userId}`, meta: { from: previousRole, to: role } });
      return true;
    },
    async removeMember({ tenantId, userId, actorUserId }) {
      const target = store.members.find((m) => m.tenantId === tenantId && m.userId === userId);
      if (!target || (target.role === 'admin' && adminCount(tenantId) <= 1)) return false;
      store.members = store.members.filter((m) => !(m.tenantId === tenantId && m.userId === userId));
      if (store.defaults.get(userId) === tenantId) {
        const personal = store.members.find((m) => m.userId === userId && store.tenants.find((t) => t.id === m.tenantId)?.kind === 'personal');
        if (personal) store.defaults.set(userId, personal.tenantId);
        else store.defaults.delete(userId);
      }
      store.audit.push({ actorUserId, tenantId, action: AUDIT_ACTIONS.memberRemoved, target: `user:${userId}`, meta: {} });
      return true;
    },
    async setDefaultTenant(userId, tenantId) {
      store.defaults.set(userId, tenantId);
    },
  };
  return store;
}

/** Seeds a tenant with members (`[userId, role]`) and, for a team, a seat count. */
export function seedTenant(
  store: MemoryTenantStore,
  tenant: { id?: string; name?: string; kind: TenantRow['kind']; seats?: number },
  members: readonly (readonly [string, Role])[],
): TenantRow {
  const row: TenantRow = { id: tenant.id ?? uuid(), name: tenant.name ?? 'Acme', kind: tenant.kind };
  store.tenants.push(row);
  for (const [userId, role] of members) {
    store.members.push({ tenantId: row.id, userId, email: `${userId}@example.test`, name: null, role, joinedAt: new Date(0) });
  }
  store.seatsByTenant.set(row.id, tenant.seats ?? 1);
  return row;
}
