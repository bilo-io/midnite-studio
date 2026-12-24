import { and, eq, sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { auditLog, session, user } from '../db/schema';

// Granting and revoking platform admin (Phase 156 Theme G). Two ways only: the
// `MIDNITE_ADMIN_EMAILS` allowlist at sign-up (`auth/provision.ts`), and this,
// run by an operator with the database URL —
// `pnpm --filter @midnite/server admin:grant <email>` / `admin:revoke <email>`
// (`scripts/admin-grant.ts`). No API offers it, the admin API included.
// Revoking also ends the user's admin sessions; `requireAdminClient` would
// refuse them on the next request anyway, but a revoked admin should hold
// nothing that still says "admin".

export type GrantChange = 'grant' | 'revoke';

/** The statements for one change, unexecuted (so a test reads their SQL). Actor is null: the system. */
export function setPlatformAdminQueries(db: Db, target: { id: string; email: string }, change: GrantChange) {
  const grant = change === 'grant';
  const update = db.update(user).set({ isPlatformAdmin: grant, updatedAt: sql`now()` }).where(eq(user.id, target.id));
  const audit = db.insert(auditLog).values({
    actorUserId: null,
    action: grant ? 'admin.granted' : 'admin.revoked',
    target: `user:${target.id}`,
    meta: { email: target.email, via: 'cli' },
  });
  if (grant) return [update, audit] as const;
  return [update, db.delete(session).where(and(eq(session.userId, target.id), eq(session.audience, 'admin'))), audit] as const;
}

export type GrantOutcome = { ok: true; userId: string; changed: boolean } | { ok: false; reason: 'no-such-user' };

export async function setPlatformAdmin(db: Db, email: string, change: GrantChange): Promise<GrantOutcome> {
  const [found] = await db
    .select({ id: user.id, email: user.email, isPlatformAdmin: user.isPlatformAdmin })
    .from(user)
    .where(sql`lower(${user.email}) = ${email.trim().toLowerCase()}`);
  if (!found) return { ok: false, reason: 'no-such-user' };
  if (found.isPlatformAdmin === (change === 'grant')) return { ok: true, userId: found.id, changed: false };
  await db.batch(setPlatformAdminQueries(db, found, change));
  return { ok: true, userId: found.id, changed: true };
}
