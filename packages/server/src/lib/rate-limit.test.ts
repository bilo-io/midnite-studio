import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import {
  availableTokens,
  clientIp,
  createMemoryRateLimitStore,
  createPostgresRateLimitStore,
  createRateLimiter,
  RATE_LIMITS,
  rateLimitKey,
  takeToken,
  takeTokenQuery,
  withRateLimit,
  type SqlExecutor,
} from './rate-limit';
import { ok } from './respond';

const T0 = Date.parse('2026-12-12T10:00:00Z');

/** A clock the test moves by hand. */
function fakeClock(start = T0) {
  let at = start;
  return { now: () => new Date(at), advance: (ms: number) => (at += ms) };
}

const req = (ip = '203.0.113.7') => new Request('https://account.example.com/api/v1/x', { headers: { 'x-real-ip': ip } });

describe('takeToken (pure bucket)', () => {
  const policy = { capacity: 3, refillPerMinute: 60 };

  it('treats a missing bucket as full', () => {
    expect(takeToken(undefined, policy, T0)).toEqual({
      decision: { allowed: true, remaining: 2 },
      next: { tokens: 2, refilledAt: T0 },
    });
  });

  it('denies an empty bucket and says when one token is back, writing nothing', () => {
    const { decision, next } = takeToken({ tokens: 0.25, refilledAt: T0 }, policy, T0);
    expect(decision).toEqual({ allowed: false, retryAfterMs: 750 });
    expect(next).toBeUndefined();
  });

  it('refills by elapsed time, capped at capacity, and ignores a clock that went backwards', () => {
    expect(availableTokens({ tokens: 0, refilledAt: T0 }, policy, T0 + 1_500)).toBe(1.5);
    expect(availableTokens({ tokens: 0, refilledAt: T0 }, policy, T0 + 60_000)).toBe(3);
    expect(availableTokens({ tokens: 1, refilledAt: T0 }, policy, T0 - 5_000)).toBe(1);
  });
});

describe('createRateLimiter over the memory store', () => {
  it('lets auth take 10 a minute per IP and route, then 429s until a token refills', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ store: createMemoryRateLimitStore(), now: clock.now });
    const opts = { scope: 'auth' as const, route: '/api/v1/auth/login' };
    for (let i = 0; i < 10; i += 1) expect((await limiter.check(req(), opts)).allowed).toBe(true);
    expect(await limiter.check(req(), opts)).toEqual({ allowed: false, retryAfterMs: 6_000 });

    // Another IP and another route have their own buckets.
    expect((await limiter.check(req('198.51.100.1'), opts)).allowed).toBe(true);
    expect((await limiter.check(req(), { scope: 'auth', route: '/api/v1/auth/signup' })).allowed).toBe(true);

    clock.advance(5_999);
    expect((await limiter.check(req(), opts)).allowed).toBe(false);
    clock.advance(1);
    expect(await limiter.check(req(), opts)).toEqual({ allowed: true, remaining: 0 });
  });

  it('gives every other route 120 a minute', async () => {
    const limiter = createRateLimiter({ store: createMemoryRateLimitStore(), now: fakeClock().now });
    const opts = { scope: 'default' as const, route: '/api/v1/me' };
    for (let i = 0; i < RATE_LIMITS.default.capacity; i += 1) expect((await limiter.check(req(), opts)).allowed).toBe(true);
    expect((await limiter.check(req(), opts)).allowed).toBe(false);
  });

  it('fails open, and logs, when the store throws', async () => {
    const log = vi.fn();
    const store = { take: () => Promise.reject(new Error('db down')), prune: async () => {} };
    const limiter = createRateLimiter({ store, now: fakeClock().now, log });
    expect(await limiter.check(req(), { scope: 'auth', route: '/r' })).toEqual({ allowed: true, remaining: 10 });
    expect(log).toHaveBeenCalledOnce();
  });

  it('prunes buckets last written before a cutoff', async () => {
    const clock = fakeClock();
    const store = createMemoryRateLimitStore();
    const limiter = createRateLimiter({ store, now: clock.now });
    await limiter.check(req('a'), { scope: 'default', route: '/r' });
    clock.advance(60_000);
    await limiter.check(req('b'), { scope: 'default', route: '/r' });
    await store.prune(new Date(T0 + 30_000));
    expect(store.size()).toBe(1);
  });
});

describe('withRateLimit', () => {
  it('answers 429 rate-limited with Retry-After in whole seconds, and skips the handler', async () => {
    const handler = vi.fn(() => ok('hi'));
    const limiter = { check: async () => ({ allowed: false as const, retryAfterMs: 1_200 }) };
    const res = await withRateLimit(limiter, { scope: 'auth', route: '/r' }, handler)(req(), {});
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('2');
    expect(await res.json()).toEqual({ ok: false, kind: 'rate-limited', message: 'Too many requests' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('runs the handler when allowed', async () => {
    const limiter = { check: async () => ({ allowed: true as const, remaining: 5 }) };
    const res = await withRateLimit(limiter, { scope: 'default', route: '/r' }, () => ok('hi'))(req(), {});
    expect(await res.json()).toEqual({ ok: true, data: 'hi' });
  });
});

describe('clientIp / rateLimitKey', () => {
  it('prefers x-real-ip, then the first x-forwarded-for hop, then unknown', () => {
    expect(clientIp(new Headers({ 'x-real-ip': ' 1.1.1.1 ', 'x-forwarded-for': '2.2.2.2' }))).toBe('1.1.1.1');
    expect(clientIp(new Headers({ 'x-forwarded-for': '2.2.2.2, 10.0.0.1' }))).toBe('2.2.2.2');
    expect(clientIp(new Headers())).toBe('unknown');
  });

  it('keys by scope, route and ip', () => {
    expect(rateLimitKey('auth', '/api/v1/auth/login', '1.1.1.1')).toBe('auth:/api/v1/auth/login:1.1.1.1');
  });
});

describe('createPostgresRateLimitStore', () => {
  const dialect = new PgDialect();
  const policy = RATE_LIMITS.auth;
  const now = new Date(T0);

  it('takes a token in one upsert that writes only when a token is available', () => {
    const { sql: text, params } = dialect.sqlToQuery(takeTokenQuery('auth:/r:1.1.1.1', policy, now));
    expect(text).toMatch(/^insert into "rate_limits"/);
    expect(text).toContain('on conflict ("key") do update set');
    expect(text).toMatch(/where least\(.*\) >= 1\s+returning "tokens"$/s);
    expect(params).toContain('auth:/r:1.1.1.1');
    expect(params).toContain(9);
    expect(params).toContain(now.toISOString());
  });

  it('reads an allowed decision off the returned row', async () => {
    const db: SqlExecutor = { execute: vi.fn(async () => ({ rows: [{ tokens: 4.6 }] })) };
    expect(await createPostgresRateLimitStore(db).take('k', policy, now)).toEqual({ allowed: true, remaining: 4 });
    expect(db.execute).toHaveBeenCalledOnce();
  });

  it('on no row, reads the bucket back to compute Retry-After', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ tokens: 0.5, refilled_at: now.toISOString() }] });
    expect(await createPostgresRateLimitStore({ execute }).take('k', policy, now)).toEqual({ allowed: false, retryAfterMs: 3_000 });
  });
});
