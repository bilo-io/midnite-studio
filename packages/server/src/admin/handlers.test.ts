import { drizzle } from 'drizzle-orm/neon-http';
import { describe, expect, it, vi } from 'vitest';

import type { SessionUser } from '../auth/session';
import * as schema from '../db/schema';
import { makeRequireAdminApp, makeRequireAdminClient } from '../lib/admin-client';
import { makeAdminHandlers, makeAdminSignInHandler, SIGN_IN_FAILED, type AdminSignInDeps } from './handlers';
import { createMemoryLockoutStore } from './lockout';
import { overrideSubscriptionQueries, type AdminStore, type StoredSubscription } from './store';
import { adminHeaders, SECRET, sessionUser } from './test-support';

const TENANT = '11111111-1111-4111-8111-111111111111';

function fakeStore(over: Partial<AdminStore> = {}): AdminStore {
  return {
    overview: vi.fn(async () => ({ users: 1, tenants: 1, activeSubscriptionsByPlan: { free: 0, pro: 1, team: 0 }, unpaidInvoices: 0, signUpsLast7Days: 1 })),
    listUsers: vi.fn(async () => ({ items: [], nextCursor: null })),
    getUser: vi.fn(async (id: string) => ({
      id,
      email: 'ada@example.test',
      name: 'Ada',
      isPlatformAdmin: false,
      createdAt: '2026-12-01T00:00:00.000Z',
      emailVerified: false,
      defaultTenantId: null,
      activeSessions: 2,
      memberships: [],
    })),
    revokeSessions: vi.fn(async () => 2),
    personalTenantIds: vi.fn(async () => [TENANT]),
    liveStripeTenantIds: vi.fn(async () => []),
    endAdminSession: vi.fn(async () => {}),
    soleAdminTeamIds: vi.fn(async () => []),
    deleteUser: vi.fn(async () => {}),
    getTenant: vi.fn(async () => ({
      id: TENANT,
      name: 'Ada',
      kind: 'personal' as const,
      createdAt: '2026-12-01T00:00:00.000Z',
      members: [],
      subscription: null,
      paymentMethods: [],
      invoices: [],
    })),
    getSubscription: vi.fn(async () => null),
    overrideSubscription: vi.fn(async (_actor, _tenant, input) => ({
      planId: input.planId,
      status: input.status,
      statusReason: input.statusReason,
      startDate: '2026-12-12T00:00:00.000Z',
      endDate: null,
      cancelAtPeriodEnd: false,
      seats: 1,
      source: 'admin' as const,
      hasStripeSubscription: false,
    })),
    listSubscriptions: vi.fn(async () => ({ items: [], truncated: false })),
    listAudit: vi.fn(async () => ({ items: [], nextCursor: null })),
    ...over,
  };
}

function handlers(user: SessionUser | null, store = fakeStore(), extra: { cancelStripeSubscription?: (id: string) => Promise<void> } = {}) {
  return makeAdminHandlers({
    requireAdminClient: makeRequireAdminClient({ appSecret: () => SECRET, resolveAdminSession: async () => user }),
    store,
    now: () => new Date('2026-12-12T12:00:00Z'),
    ...extra,
  });
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

/** One call per admin handler, so the 404 matrix covers every route. */
function everyCall(h: ReturnType<typeof handlers>, headers: Headers) {
  const get = (path: string) => new Request(`https://srv.test${path}`, { headers });
  const send = (method: string, path: string, body: unknown) =>
    new Request(`https://srv.test${path}`, { method, headers, body: JSON.stringify(body) });
  return {
    signOut: () => h.signOut(send('POST', '/api/admin/auth/sign-out', {}), {}),
    overview: () => h.overview(get('/api/admin/overview'), {}),
    listUsers: () => h.listUsers(get('/api/admin/users'), {}),
    getUser: () => h.getUser(get('/api/admin/users/u1'), ctx('u1')),
    revokeSessions: () => h.revokeSessions(send('POST', '/api/admin/users/u1/revoke-sessions', {}), ctx('u1')),
    deleteUser: () => h.deleteUser(send('DELETE', '/api/admin/users/u1', { confirmEmail: 'ada@example.test' }), ctx('u1')),
    getTenant: () => h.getTenant(get(`/api/admin/tenants/${TENANT}`), ctx(TENANT)),
    overrideSubscription: () =>
      h.overrideSubscription(
        send('POST', `/api/admin/tenants/${TENANT}/subscription-override`, { planId: 'pro', status: 'active', statusReason: 'comp' }),
        ctx(TENANT),
      ),
    listSubscriptions: () => h.listSubscriptions(get('/api/admin/subscriptions'), {}),
    listAudit: () => h.listAudit(get('/api/admin/audit'), {}),
  } satisfies Record<keyof ReturnType<typeof handlers>, () => Promise<Response>>;
}

describe('admin routes: the 404 matrix', () => {
  const cases: [string, Headers, SessionUser | null][] = [
    ['no app secret + an admin user', adminHeaders({ authorization: undefined }), sessionUser()],
    ['app secret + an app-audience token', adminHeaders(), sessionUser({ audience: 'app' })],
    ['app secret + the admin token of a since-revoked admin', adminHeaders(), sessionUser({ isPlatformAdmin: false })],
    ['a wrong app secret + an admin user', adminHeaders({ authorization: 'Admin-App nope' }), sessionUser()],
  ];

  for (const [name, headers, user] of cases) {
    it(`every admin route answers 404 for ${name}, and touches no data`, async () => {
      const store = fakeStore();
      const calls = everyCall(handlers(user, store), headers);
      for (const [route, call] of Object.entries(calls)) {
        const res = await call();
        expect(res.status, route).toBe(404);
      }
      for (const fn of Object.values(store)) expect(fn).not.toHaveBeenCalled();
    });
  }

  it('the same calls succeed for a platform admin through the admin app', async () => {
    const calls = everyCall(handlers(sessionUser()), adminHeaders());
    for (const [route, call] of Object.entries(calls)) {
      const res = await call();
      expect(res.status, route).toBe(200);
    }
  });
});

describe('subscription override', () => {
  const body = (extra: Record<string, unknown> = {}) =>
    new Request(`https://srv.test/api/admin/tenants/${TENANT}/subscription-override`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ planId: 'team', status: 'active', statusReason: 'Partner comp', ...extra }),
    });
  const liveStripe: StoredSubscription = {
    planId: 'pro',
    status: 'active',
    statusReason: null,
    startDate: '2026-11-01T00:00:00.000Z',
    endDate: null,
    cancelAtPeriodEnd: false,
    seats: 1,
    source: 'stripe',
    hasStripeSubscription: true,
    stripeSubscriptionId: 'sub_live',
  };

  it('writes source admin with the reason and the acting admin', async () => {
    const store = fakeStore();
    const res = await handlers(sessionUser(), store).overrideSubscription(body(), ctx(TENANT));
    expect(res.status).toBe(200);
    expect(store.overrideSubscription).toHaveBeenCalledWith(
      'admin-1',
      TENANT,
      expect.objectContaining({ planId: 'team', status: 'active', statusReason: 'Partner comp', cancelledStripeSubscriptionId: null }),
      expect.any(Date),
    );
  });

  it('requires a reason', async () => {
    const res = await handlers(sessionUser()).overrideSubscription(body({ statusReason: '' }), ctx(TENANT));
    expect(res.status).toBe(400);
  });

  it('409s over a live Stripe subscription unless cancelStripe is set', async () => {
    const store = fakeStore({ getSubscription: vi.fn(async () => liveStripe) });
    const res = await handlers(sessionUser(), store).overrideSubscription(body(), ctx(TENANT));
    expect(res.status).toBe(409);
    expect((await res.json()).kind).toBe('conflict');
    expect(store.overrideSubscription).not.toHaveBeenCalled();
  });

  it('cancels at Stripe first when asked, and records the cancelled id', async () => {
    const cancel = vi.fn(async () => {});
    const store = fakeStore({ getSubscription: vi.fn(async () => liveStripe) });
    const res = await handlers(sessionUser(), store, { cancelStripeSubscription: cancel }).overrideSubscription(
      body({ cancelStripe: true }),
      ctx(TENANT),
    );
    expect(res.status).toBe(200);
    expect(cancel).toHaveBeenCalledWith('sub_live');
    expect(store.overrideSubscription).toHaveBeenCalledWith(
      'admin-1',
      TENANT,
      expect.objectContaining({ cancelledStripeSubscriptionId: 'sub_live' }),
      expect.any(Date),
    );
  });

  it('refuses cancelStripe while Stripe cancellation is not wired', async () => {
    const store = fakeStore({ getSubscription: vi.fn(async () => liveStripe) });
    const res = await handlers(sessionUser(), store).overrideSubscription(body({ cancelStripe: true }), ctx(TENANT));
    expect(res.status).toBe(409);
    expect(store.overrideSubscription).not.toHaveBeenCalled();
  });

  it('the override batch writes an audit row with the actor and the reason', () => {
    const db = drizzle.mock({ schema });
    const [upsert, audit] = overrideSubscriptionQueries(
      db,
      'admin-1',
      TENANT,
      { planId: 'team', status: 'active', statusReason: 'Partner comp', endDate: null, cancelledStripeSubscriptionId: null },
      new Date('2026-12-12T12:00:00Z'),
      null,
    ).map((q) => q.toSQL());
    expect(upsert!.sql).toMatch(/^insert into "subscriptions"/);
    expect(upsert!.sql).toContain('on conflict ("tenant_id") do update');
    expect(upsert!.params).toContain('admin');
    expect(audit!.sql).toMatch(/^insert into "audit_log"/);
    expect(audit!.params).toEqual(expect.arrayContaining(['admin-1', TENANT, 'subscription.override', `tenant:${TENANT}`]));
    const meta = JSON.parse(String(audit!.params.find((p) => typeof p === 'string' && p.startsWith('{'))));
    expect(meta).toMatchObject({ statusReason: 'Partner comp', planId: 'team', status: 'active' });
  });
});

describe('delete user', () => {
  const del = (confirmEmail: string, id = 'u1') =>
    new Request(`https://srv.test/api/admin/users/${id}`, { method: 'DELETE', headers: adminHeaders(), body: JSON.stringify({ confirmEmail }) });

  it('needs the typed email to match', async () => {
    const store = fakeStore();
    const res = await handlers(sessionUser(), store).deleteUser(del('someone@else.test'), ctx('u1'));
    expect(res.status).toBe(400);
    expect(store.deleteUser).not.toHaveBeenCalled();
  });

  it('deletes with the admin as actor', async () => {
    const store = fakeStore();
    const res = await handlers(sessionUser(), store).deleteUser(del('ADA@example.test'), ctx('u1'));
    expect(res.status).toBe(200);
    expect(store.deleteUser).toHaveBeenCalledWith('admin-1', { id: 'u1', email: 'ada@example.test' }, [TENANT]);
  });

  it('refuses while a live Stripe subscription would be left billing (cancelBilling unwired)', async () => {
    const store = fakeStore({ liveStripeTenantIds: vi.fn(async () => [TENANT]) });
    const res = await handlers(sessionUser(), store).deleteUser(del('ada@example.test'), ctx('u1'));
    expect(res.status).toBe(409);
    expect(store.deleteUser).not.toHaveBeenCalled();
  });

  it('refuses the sole admin of a team, and the caller themself', async () => {
    const sole = fakeStore({ soleAdminTeamIds: vi.fn(async () => ['t']) });
    expect((await handlers(sessionUser(), sole).deleteUser(del('ada@example.test'), ctx('u1'))).status).toBe(409);
    const self = fakeStore();
    expect((await handlers(sessionUser({ userId: 'u1' }), self).deleteUser(del('ada@example.test'), ctx('u1'))).status).toBe(409);
  });
});

describe('sign-out', () => {
  it('ends the caller’s own admin session', async () => {
    const store = fakeStore();
    const res = await handlers(sessionUser({ sessionToken: 'the-admin-session' }), store).signOut(
      new Request('https://srv.test/api/admin/auth/sign-out', { method: 'POST', headers: adminHeaders() }),
      {},
    );
    expect(res.status).toBe(200);
    expect(store.endAdminSession).toHaveBeenCalledWith('admin-1', 'the-admin-session');
  });
});

describe('list routes', () => {
  it('rejects a forged cursor and an unknown plan', async () => {
    const h = handlers(sessionUser());
    expect((await h.listUsers(new Request('https://srv.test/api/admin/users?cursor=zzz', { headers: adminHeaders() }), {})).status).toBe(400);
    expect((await h.listSubscriptions(new Request('https://srv.test/api/admin/subscriptions?plan=gold', { headers: adminHeaders() }), {})).status).toBe(400);
  });
});

describe('POST /api/admin/auth/sign-in', () => {
  function signIn(over: Partial<AdminSignInDeps> = {}) {
    const deps: AdminSignInDeps = {
      requireAdminApp: makeRequireAdminApp({ appSecret: () => SECRET }),
      rateLimit: vi.fn(async () => ({ allowed: true as const, remaining: 4 })),
      lockout: createMemoryLockoutStore(),
      verifyAdminCredentials: vi.fn(async (email: string, password: string) =>
        email === 'root@example.test' && password === 'correct horse' ? { userId: 'admin-1', email, name: 'Root' } : null,
      ),
      createAdminSession: vi.fn(async () => ({ token: 'admin-token', expiresAt: new Date('2026-12-13T00:00:00Z') })),
      recordSignIn: vi.fn(async () => {}),
      now: () => new Date('2026-12-12T12:00:00Z'),
      ...over,
    };
    return { deps, handler: makeAdminSignInHandler(deps) };
  }
  const post = (body: unknown, headers = adminHeaders({ 'x-midnite-admin-session': undefined })) =>
    new Request('https://srv.test/api/admin/auth/sign-in', { method: 'POST', headers, body: JSON.stringify(body) });

  it('404s without the app credential, before the limiter or the password check', async () => {
    const { deps, handler } = signIn();
    const res = await handler(post({ email: 'root@example.test', password: 'correct horse' }, new Headers()), {});
    expect(res.status).toBe(404);
    expect(deps.rateLimit).not.toHaveBeenCalled();
    expect(deps.verifyAdminCredentials).not.toHaveBeenCalled();
  });

  it('returns an admin session token for a platform admin', async () => {
    const { deps, handler } = signIn();
    const res = await handler(post({ email: 'Root@Example.test', password: 'correct horse' }), {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      data: { token: 'admin-token', expiresAt: '2026-12-13T00:00:00.000Z', admin: { userId: 'admin-1', email: 'root@example.test', name: 'Root' } },
    });
    expect(deps.recordSignIn).toHaveBeenCalledWith('admin-1');
  });

  it('answers one message for a wrong password or a non-admin', async () => {
    const { handler } = signIn();
    const res = await handler(post({ email: 'root@example.test', password: 'nope' }), {});
    expect(res.status).toBe(401);
    expect((await res.json()).message).toBe(SIGN_IN_FAILED);
  });

  it('is rate limited per IP', async () => {
    const { handler } = signIn({ rateLimit: async () => ({ allowed: false, retryAfterMs: 12_000 }) });
    const res = await handler(post({ email: 'root@example.test', password: 'correct horse' }), {});
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('12');
  });

  it('locks the account after 10 failures — even the right password is refused then', async () => {
    const { deps, handler } = signIn();
    for (let i = 0; i < 10; i += 1) await handler(post({ email: 'root@example.test', password: `wrong-${i}` }), {});
    const res = await handler(post({ email: 'root@example.test', password: 'correct horse' }), {});
    expect(res.status).toBe(429);
    expect(deps.createAdminSession).not.toHaveBeenCalled();
  });
});
