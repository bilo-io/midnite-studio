import { and, eq, ne, sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { auditLog, memberships, tenants, user, verification } from '../db/schema';

// Deleting an account, in one batch (one transaction): the audit row, the
// user's personal tenant (its membership, subscription, payment methods and
// invoices cascade from `tenants`), then the user (sessions, OAuth accounts,
// remaining memberships, sent invites and pending desktop codes cascade from
// `user`). A team they created survives with `created_by` set to null.

/** The statements, unexecuted, so a test can read their SQL. */
export function deleteAccountQueries(db: Db, userId: string, email: string, personalTenantIds: readonly string[]) {
  return [
    db.insert(auditLog).values({
      actorUserId: userId,
      action: 'user.deleted',
      target: `user:${userId}`,
      meta: { personalTenantIds: [...personalTenantIds] },
    }),
    db.delete(tenants).where(and(eq(tenants.createdBy, userId), eq(tenants.kind, 'personal'))),
    // Pending password-reset and verification tokens for the address.
    db.delete(verification).where(eq(verification.identifier, email)),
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

export async function deleteAccount(db: Db, userId: string, email: string, tenantIds: readonly string[]): Promise<void> {
  await db.batch(deleteAccountQueries(db, userId, email, tenantIds));
}

/**
 * Team tenants where `userId` is the only admin. Deleting the account would leave
 * each with nobody able to manage it (or its subscription), so the delete is
 * refused until another member is made admin or the team is deleted.
 */
export function soleAdminTeamsQuery(db: Db, userId: string) {
  const others = db
    .select({ one: sql`1` })
    .from(memberships)
    .where(
      and(
        eq(memberships.tenantId, tenants.id),
        eq(memberships.role, 'admin'),
        ne(memberships.userId, userId),
      ),
    );
  return db
    .select({ id: tenants.id })
    .from(tenants)
    .innerJoin(memberships, eq(memberships.tenantId, tenants.id))
    .where(
      and(
        eq(memberships.userId, userId),
        eq(memberships.role, 'admin'),
        eq(tenants.kind, 'team'),
        sql`not exists ${others}`,
      ),
    );
}

export async function soleAdminTeamIds(db: Db, userId: string): Promise<string[]> {
  return (await soleAdminTeamsQuery(db, userId)).map((r) => r.id);
}
