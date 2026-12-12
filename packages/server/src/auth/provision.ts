import { randomUUID } from 'node:crypto';

import { and, eq, isNull } from 'drizzle-orm';

import type { Db } from '../db/client';
import { memberships, subscriptions, tenants, user } from '../db/schema';

// What every new user gets, made in Better Auth's `user.create.after` hook:
// a `personal` tenant named after them, an `admin` membership of it, a `free`
// subscription granted by the system (`source: 'admin'`), and `default_tenant_id`
// pointing at it — plus `is_platform_admin` when their email is listed in
// `MIDNITE_ADMIN_EMAILS`.
//
// One transaction: Neon's HTTP driver has no interactive transactions, but
// `db.batch` sends its statements as one transaction, so the tenant id is made
// here rather than by Postgres. The user row itself is Better Auth's insert,
// committed just before; a failure here leaves a user with no tenant, which
// `GET /api/v1/me` repairs by running this again (`provisionPersonalTenant`
// returns early once `default_tenant_id` is set).

export interface NewUser {
  id: string;
  email: string;
  name?: string | null;
}

/** "Ada Lovelace" → "Ada Lovelace's workspace"; no name → the email's local part. */
export function personalTenantName(newUser: NewUser): string {
  const base = newUser.name?.trim() || newUser.email.split('@')[0] || 'My';
  return `${base}'s workspace`;
}

export function isPlatformAdminEmail(email: string, adminEmails: readonly string[]): boolean {
  return adminEmails.includes(email.trim().toLowerCase());
}

/** The provisioning statements, unexecuted, so a test can read their SQL. */
export function provisionQueries(
  db: Db,
  newUser: NewUser,
  options: { adminEmails: readonly string[]; tenantId?: string; now?: Date },
) {
  const tenantId = options.tenantId ?? randomUUID();
  const now = options.now ?? new Date();
  return [
    db.insert(tenants).values({ id: tenantId, name: personalTenantName(newUser), kind: 'personal', createdBy: newUser.id }),
    db.insert(memberships).values({ tenantId, userId: newUser.id, role: 'admin' }),
    db.insert(subscriptions).values({ tenantId, planId: 'free', status: 'active', source: 'admin', startDate: now }),
    db
      .update(user)
      .set({
        defaultTenantId: tenantId,
        ...(isPlatformAdminEmail(newUser.email, options.adminEmails) ? { isPlatformAdmin: true } : {}),
      })
      // Never repoints a user who already has a default tenant.
      .where(and(eq(user.id, newUser.id), isNull(user.defaultTenantId))),
  ] as const;
}

/** Runs `provisionQueries` as one batch (one transaction). */
export async function provisionPersonalTenant(
  db: Db,
  newUser: NewUser,
  options: { adminEmails: readonly string[] },
): Promise<void> {
  const existing = await db
    .select({ defaultTenantId: user.defaultTenantId })
    .from(user)
    .where(eq(user.id, newUser.id))
    .limit(1);
  if (existing[0]?.defaultTenantId) return;
  await db.batch(provisionQueries(db, newUser, options));
}
