import { and, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { memberships } from '../db/schema';

/**
 * Whether `userId` is an `admin` of `tenantId` — the one role that manages billing.
 *
 * A stand-in: Theme F's RBAC matrix (`can(role, action)`) replaces this with
 * `requireCan('billing.manage')`. Until then billing reads the role directly.
 */
export async function requireTenantAdmin(db: Db, userId: string, tenantId: string): Promise<boolean> {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
    .limit(1);
  return row?.role === 'admin';
}

/** The injectable form handlers take. */
export type IsTenantAdmin = (userId: string, tenantId: string) => Promise<boolean>;
