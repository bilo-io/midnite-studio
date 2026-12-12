import { and, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { auditLog, tenants, user } from '../db/schema';

// Deleting an account, in one batch (one transaction): the audit row, the
// user's personal tenant (its membership, subscription, payment methods and
// invoices cascade from `tenants`), then the user (sessions, OAuth accounts,
// remaining memberships, sent invites and pending desktop codes cascade from
// `user`). A team they created survives with `created_by` set to null.

/** The statements, unexecuted, so a test can read their SQL. */
export function deleteAccountQueries(db: Db, userId: string, personalTenantIds: readonly string[]) {
  return [
    db.insert(auditLog).values({
      actorUserId: userId,
      action: 'user.deleted',
      target: `user:${userId}`,
      meta: { personalTenantIds: [...personalTenantIds] },
    }),
    db.delete(tenants).where(and(eq(tenants.createdBy, userId), eq(tenants.kind, 'personal'))),
    db.delete(user).where(eq(user.id, userId)),
  ] as const;
}

export async function personalTenantIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(and(eq(tenants.createdBy, userId), eq(tenants.kind, 'personal')));
  return rows.map((r) => r.id);
}

export async function deleteAccount(db: Db, userId: string, tenantIds: readonly string[]): Promise<void> {
  await db.batch(deleteAccountQueries(db, userId, tenantIds));
}
