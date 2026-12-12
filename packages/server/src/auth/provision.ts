import { randomUUID } from 'node:crypto';

import { and, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { auditLog, memberships, subscriptions, tenants, user } from '../db/schema';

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
// returns early once the user has a personal tenant; a unique index allows only one).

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
  const grantsAdmin = isPlatformAdminEmail(newUser.email, options.adminEmails);
  return [
    db.insert(tenants).values({ id: tenantId, name: personalTenantName(newUser), kind: 'personal', createdBy: newUser.id }),
    db.insert(memberships).values({ tenantId, userId: newUser.id, role: 'admin' }),
    db.insert(subscriptions).values({ tenantId, planId: 'free', status: 'active', source: 'admin', startDate: now }),
    db
      .update(user)
      .set({
        defaultTenantId: tenantId,
        ...(grantsAdmin ? { isPlatformAdmin: true } : {}),
      })
      .where(eq(user.id, newUser.id)),
    // Theme G: every grant of platform admin is audited, the allowlist's included.
    ...(grantsAdmin
      ? [
          db.insert(auditLog).values({
            actorUserId: null,
            action: 'admin.granted',
            target: `user:${newUser.id}`,
            meta: { email: newUser.email.trim().toLowerCase(), via: 'allowlist' },
          }),
        ]
      : []),
  ] as const;
}

/** Runs `provisionQueries` as one batch (one transaction). */
export async function provisionPersonalTenant(
  db: Db,
  newUser: NewUser,
  options: { adminEmails: readonly string[] },
): Promise<void> {
  const existing = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(and(eq(tenants.createdBy, newUser.id), eq(tenants.kind, 'personal')))
    .limit(1);
  if (existing[0]) return;
  await db.batch(provisionQueries(db, newUser, options));
}
