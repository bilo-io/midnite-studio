import { eq, sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { adminSignInAttempts } from '../db/schema';

// The admin sign-in lockout (Phase 156 Theme G): ten failed sign-ins for one
// email inside a fifteen-minute window lock that email's admin sign-in for
// fifteen minutes. It sits beside the per-IP limiter (5/min), which alone would
// let a spread-out guesser try 7,200 passwords a day against one account.
//
// The arithmetic is the pure `nextFailure` step; the stores only keep rows.

export const LOCKOUT_MAX_FAILURES = 10;
export const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export interface AttemptRow {
  failures: number;
  windowStartedAt: Date;
  lockedUntil: Date | null;
}

/** The row after one more failure at `now`. A window older than fifteen minutes starts over. */
export function nextFailure(previous: AttemptRow | undefined, now: Date): AttemptRow {
  const fresh = !previous || now.getTime() - previous.windowStartedAt.getTime() >= LOCKOUT_WINDOW_MS;
  const failures = fresh ? 1 : previous.failures + 1;
  const windowStartedAt = fresh ? now : previous.windowStartedAt;
  const lockedUntil =
    failures >= LOCKOUT_MAX_FAILURES ? new Date(now.getTime() + LOCKOUT_DURATION_MS) : (previous?.lockedUntil ?? null);
  return { failures, windowStartedAt, lockedUntil };
}

export const isLockedAt = (row: AttemptRow | undefined, now: Date) =>
  !!row?.lockedUntil && row.lockedUntil.getTime() > now.getTime();

export interface LockoutStore {
  isLocked(email: string, now: Date): Promise<boolean>;
  recordFailure(email: string, now: Date): Promise<void>;
  clear(email: string): Promise<void>;
}

const key = (email: string) => email.trim().toLowerCase();

export function createMemoryLockoutStore(): LockoutStore & { rows: Map<string, AttemptRow> } {
  const rows = new Map<string, AttemptRow>();
  return {
    rows,
    async isLocked(email, now) {
      return isLockedAt(rows.get(key(email)), now);
    },
    async recordFailure(email, now) {
      rows.set(key(email), nextFailure(rows.get(key(email)), now));
    },
    async clear(email) {
      rows.delete(key(email));
    },
  };
}

/** `nextFailure` as one upsert, so two concurrent failures both count. */
export function createPostgresLockoutStore(getDb: () => Db): LockoutStore {
  return {
    async isLocked(email, now) {
      const [row] = await getDb()
        .select({ lockedUntil: adminSignInAttempts.lockedUntil })
        .from(adminSignInAttempts)
        .where(eq(adminSignInAttempts.email, key(email)));
      return isLockedAt(row ? { failures: 0, windowStartedAt: now, lockedUntil: row.lockedUntil } : undefined, now);
    },
    async recordFailure(email, now) {
      const at = now.toISOString();
      const stale = sql`${adminSignInAttempts.windowStartedAt} <= ${at}::timestamptz - make_interval(secs => ${LOCKOUT_WINDOW_MS / 1000})`;
      const failures = sql`case when ${stale} then 1 else ${adminSignInAttempts.failures} + 1 end`;
      await getDb()
        .insert(adminSignInAttempts)
        .values({ email: key(email), failures: 1, windowStartedAt: now, lockedUntil: null })
        .onConflictDoUpdate({
          target: adminSignInAttempts.email,
          set: {
            failures,
            windowStartedAt: sql`case when ${stale} then ${at}::timestamptz else ${adminSignInAttempts.windowStartedAt} end`,
            lockedUntil: sql`case when ${failures} >= ${LOCKOUT_MAX_FAILURES} then ${at}::timestamptz + make_interval(secs => ${LOCKOUT_DURATION_MS / 1000}) else ${adminSignInAttempts.lockedUntil} end`,
          },
        });
    },
    async clear(email) {
      await getDb().delete(adminSignInAttempts).where(eq(adminSignInAttempts.email, key(email)));
    },
  };
}
