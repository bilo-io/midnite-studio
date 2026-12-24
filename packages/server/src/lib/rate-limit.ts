import { sql, type SQL } from 'drizzle-orm';

import { logError, type Logger } from './log';
import { fail, type RouteHandler } from './respond';

// A per-IP, per-route token bucket for the public `/api/v1` routes.
//
// Three layers, so the arithmetic is tested without a database:
//   - `takeToken` — the pure bucket: refill since the last write, then take one.
//   - `RateLimitStore` — where buckets live: `createMemoryRateLimitStore` (tests,
//     local dev) and `createPostgresRateLimitStore` (the `rate_limits` table,
//     one atomic upsert per request, so concurrent serverless instances agree).
//   - `createRateLimiter` / `withRateLimit` — the clock, the key and the 429.

/** A bucket holds `capacity` tokens and refills at `refillPerMinute`. */
export interface RateLimitPolicy {
  capacity: number;
  refillPerMinute: number;
}

/** auth 10/min, admin sign-in 5/min (Theme G), every other public route 120/min (Phase 156 Theme A). */
export const RATE_LIMITS = {
  auth: { capacity: 10, refillPerMinute: 10 },
  adminSignIn: { capacity: 5, refillPerMinute: 5 },
  default: { capacity: 120, refillPerMinute: 120 },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitScope = keyof typeof RATE_LIMITS;

/** A stored bucket: `tokens` left at `refilledAt` (epoch ms). */
export interface Bucket {
  tokens: number;
  refilledAt: number;
}

export type RateLimitDecision = { allowed: true; remaining: number } | { allowed: false; retryAfterMs: number };

const perMs = (policy: RateLimitPolicy) => policy.refillPerMinute / 60_000;

/** Tokens available at `nowMs`: a missing bucket is full, and a clock behind the bucket refills nothing. */
export function availableTokens(bucket: Bucket | undefined, policy: RateLimitPolicy, nowMs: number): number {
  if (!bucket) return policy.capacity;
  const elapsed = Math.max(0, nowMs - bucket.refilledAt);
  return Math.min(policy.capacity, bucket.tokens + elapsed * perMs(policy));
}

/**
 * The pure bucket step. Allowed: the bucket to store (one token fewer, stamped
 * `nowMs`). Denied: nothing to store — refill is a function of elapsed time, so
 * leaving the bucket untouched is the same as writing its refilled value.
 */
export function takeToken(
  bucket: Bucket | undefined,
  policy: RateLimitPolicy,
  nowMs: number,
): { decision: RateLimitDecision; next: Bucket | undefined } {
  const available = availableTokens(bucket, policy, nowMs);
  if (available >= 1) {
    return {
      decision: { allowed: true, remaining: Math.floor(available - 1) },
      next: { tokens: available - 1, refilledAt: nowMs },
    };
  }
  return { decision: { allowed: false, retryAfterMs: Math.ceil((1 - available) / perMs(policy)) }, next: undefined };
}

export interface RateLimitStore {
  /** Take one token from `key`'s bucket at `now`, atomically. */
  take(key: string, policy: RateLimitPolicy, now: Date): Promise<RateLimitDecision>;
  /** Drop buckets last written before `before` (a full bucket needs no row). */
  prune(before: Date): Promise<void>;
}

/** Buckets in a Map. Per-process, so only for tests and local dev. */
export function createMemoryRateLimitStore(): RateLimitStore & { size(): number } {
  const buckets = new Map<string, Bucket>();
  return {
    async take(key, policy, now) {
      const { decision, next } = takeToken(buckets.get(key), policy, now.getTime());
      if (next) buckets.set(key, next);
      return decision;
    },
    async prune(before) {
      for (const [key, bucket] of buckets) if (bucket.refilledAt < before.getTime()) buckets.delete(key);
    },
    size: () => buckets.size,
  };
}

/** What the Postgres store needs from Drizzle: `db.execute`. A `Db` from `db/client.ts` fits. */
export interface SqlExecutor {
  execute(query: SQL): PromiseLike<{ rows: Record<string, unknown>[] }>;
}

/**
 * The `takeToken` step as ONE statement against `rate_limits`: insert a fresh
 * bucket, or refill and decrement the existing one — but only `WHERE` a token
 * is available, so a denied request writes nothing and returns no row. The
 * conflict path locks the row, which is what keeps two instances from both
 * spending the last token. `now` comes from the app's clock (not `now()`),
 * matching the memory store and the tests; `refilled_at` never moves backwards,
 * so an instance with a lagging clock cannot hand out refill twice.
 */
export function takeTokenQuery(key: string, policy: RateLimitPolicy, now: Date): SQL {
  const at = now.toISOString();
  const perSecond = policy.refillPerMinute / 60;
  const refilled = sql`least(${policy.capacity}::float8, "rate_limits"."tokens" + greatest(0, extract(epoch from (${at}::timestamptz - "rate_limits"."refilled_at")))::float8 * ${perSecond}::float8)`;
  return sql`insert into "rate_limits" ("key", "tokens", "refilled_at")
values (${key}, ${policy.capacity - 1}, ${at}::timestamptz)
on conflict ("key") do update set "tokens" = ${refilled} - 1, "refilled_at" = greatest("rate_limits"."refilled_at", ${at}::timestamptz)
where ${refilled} >= 1
returning "tokens"`;
}

export function createPostgresRateLimitStore(db: SqlExecutor): RateLimitStore {
  return {
    async take(key, policy, now) {
      const taken = await db.execute(takeTokenQuery(key, policy, now));
      const row = taken.rows[0];
      if (row) return { allowed: true, remaining: Math.max(0, Math.floor(Number(row.tokens))) };
      // Denied: read the bucket back only to say when to retry (approximate under contention).
      const current = await db.execute(
        sql`select "tokens", "refilled_at" from "rate_limits" where "key" = ${key}`,
      );
      const stored = current.rows[0];
      const bucket = stored
        ? { tokens: Number(stored.tokens), refilledAt: new Date(String(stored.refilled_at)).getTime() }
        : undefined;
      const { decision } = takeToken(bucket, policy, now.getTime());
      return decision.allowed ? { allowed: false, retryAfterMs: 1_000 } : decision;
    },
    async prune(before) {
      await db.execute(sql`delete from "rate_limits" where "refilled_at" < ${before.toISOString()}::timestamptz`);
    },
  };
}

/**
 * The caller's IP. On Vercel, `x-real-ip` and `x-forwarded-for` are set by the
 * edge and a client-sent value is overwritten, so they can be trusted there;
 * anywhere else (local dev) every caller may share `unknown`.
 */
export function clientIp(headers: Headers): string {
  const real = headers.get('x-real-ip')?.trim();
  if (real) return real;
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || 'unknown';
}

export const rateLimitKey = (scope: RateLimitScope, route: string, ip: string) => `${scope}:${route}:${ip}`;

export interface RateLimiter {
  check(request: Request, options: { scope: RateLimitScope; route: string }): Promise<RateLimitDecision>;
}

/**
 * Binds a store to a clock. A store failure (the database is down) fails OPEN
 * and is logged: every route the limiter guards needs the same database, so
 * blocking would only turn an outage into a wall of 429s.
 */
export function createRateLimiter({
  store,
  now = () => new Date(),
  log = logError,
}: {
  store: RateLimitStore;
  now?: () => Date;
  log?: Logger;
}): RateLimiter {
  return {
    async check(request, { scope, route }) {
      const policy = RATE_LIMITS[scope];
      try {
        return await store.take(rateLimitKey(scope, route, clientIp(request.headers)), policy, now());
      } catch (error) {
        log('rate limit store failed; allowing the request', {
          scope,
          route,
          error: error instanceof Error ? error.message : String(error),
        });
        return { allowed: true, remaining: policy.capacity };
      }
    },
  };
}

/** Guards a handler: `429 { ok: false, kind: 'rate-limited' }` with `Retry-After` once the bucket is empty. */
export function withRateLimit<C>(
  limiter: RateLimiter,
  options: { scope: RateLimitScope; route: string },
  handler: RouteHandler<C>,
): RouteHandler<C> {
  return async (request, context) => {
    const decision = await limiter.check(request, options);
    if (!decision.allowed) {
      const seconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
      return fail('rate-limited', 'Too many requests', 429, { headers: { 'retry-after': String(seconds) } });
    }
    return handler(request, context);
  };
}
