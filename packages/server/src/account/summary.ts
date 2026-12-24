import type { AccountSummary } from '@midnite/studio-shared/account';
import { and, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { memberships, tenants, user } from '../db/schema';
import { provisionPersonalTenant } from '../auth/provision';

// `AccountSummary` for a user: who they are, their default tenant and their role
// in it. A user whose provisioning batch never ran (see `auth/provision.ts`) is
// provisioned here, once, before the summary is read.

export type LoadAccountSummary = (userId: string) => Promise<AccountSummary | null>;

async function readSummary(db: Db, userId: string): Promise<AccountSummary | null | 'unprovisioned'> {
  const rows = await db
    .select({
      userId: user.id,
      email: user.email,
      name: user.name,
      isPlatformAdmin: user.isPlatformAdmin,
      tenantId: tenants.id,
      tenantName: tenants.name,
      role: memberships.role,
    })
    .from(user)
    .leftJoin(tenants, eq(tenants.id, user.defaultTenantId))
    .leftJoin(memberships, and(eq(memberships.tenantId, tenants.id), eq(memberships.userId, user.id)))
    .where(eq(user.id, userId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (!row.tenantId || !row.tenantName || !row.role) return 'unprovisioned';
  return {
    userId: row.userId,
    email: row.email,
    name: row.name || null,
    tenantId: row.tenantId,
    tenantName: row.tenantName,
    role: row.role,
    isPlatformAdmin: row.isPlatformAdmin,
  };
}

/** The user's personal tenant, if they still hold a membership of it. */
async function personalTenantWithMembership(db: Db, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: tenants.id })
    .from(tenants)
    .innerJoin(memberships, and(eq(memberships.tenantId, tenants.id), eq(memberships.userId, userId)))
    .where(and(eq(tenants.createdBy, userId), eq(tenants.kind, 'personal')))
    .limit(1);
  return row?.id ?? null;
}

/**
 * Reads the summary, repairing a user with no usable default tenant first: one
 * whose provisioning never ran, or whose default points at a tenant they are no
 * longer a member of. The repair falls back to their personal tenant, making it
 * if it is missing.
 */
export function makeLoadAccountSummary(db: () => Db, adminEmails: () => readonly string[]): LoadAccountSummary {
  return async (userId) => {
    const first = await readSummary(db(), userId);
    if (first !== 'unprovisioned') return first;
    const personal = await personalTenantWithMembership(db(), userId);
    if (personal) {
      await db().update(user).set({ defaultTenantId: personal }).where(eq(user.id, userId));
    } else {
      const [row] = await db().select({ email: user.email, name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
      if (!row) return null;
      await provisionPersonalTenant(db(), { id: userId, email: row.email, name: row.name }, { adminEmails: adminEmails() });
    }
    const second = await readSummary(db(), userId);
    return second === 'unprovisioned' ? null : second;
  };
}
