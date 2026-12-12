import { describe, expect, it } from 'vitest';

import { adminRequestHeaders, createServerApi, isGateRefusal } from './server-api';

const SECRET = 's'.repeat(40);

function recorder(answer: unknown = { ok: true, data: null }, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof globalThis.fetch;
  return { calls, api: createServerApi({ origin: 'https://srv.test', appSecret: SECRET, fetch }) };
}

const header = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

describe('server-api', () => {
  it('sends X-Midnite-Client: admin and the Admin-App credential on EVERY call', async () => {
    const { calls, api } = recorder();
    const as = api.as('session-token');
    await api.signIn('root@example.test', 'pw');
    await as.overview();
    await as.signOut();
    await as.listUsers('ada', 'cur');
    await as.getUser('u1');
    await as.revokeSessions('u1');
    await as.deleteUser('u1', 'ada@example.test');
    await as.getTenant('t1');
    await as.overrideSubscription('t1', { planId: 'pro', status: 'active', statusReason: 'comp' });
    await as.listSubscriptions({ plan: 'pro' });
    await as.listAudit({ action: 'subscription.override' });
    expect(calls).toHaveLength(11);
    for (const { url, init } of calls) {
      expect(header(init, 'x-midnite-client'), url).toBe('admin');
      expect(header(init, 'authorization'), url).toBe(`Admin-App ${SECRET}`);
    }
  });

  it('adds the session token only on signed-in calls, never as a bearer', async () => {
    const { calls, api } = recorder();
    await api.signIn('root@example.test', 'pw');
    await api.as('session-token').overview();
    expect(header(calls[0]!.init, 'x-midnite-admin-session')).toBeNull();
    expect(header(calls[1]!.init, 'x-midnite-admin-session')).toBe('session-token');
    expect(header(calls[1]!.init, 'authorization')).not.toMatch(/bearer/i);
  });

  it('builds the routes', async () => {
    const { calls, api } = recorder();
    await api.as('t').listUsers('a b', undefined);
    await api.as('t').getUser('weird/id');
    expect(calls.map((c) => c.url)).toEqual(['https://srv.test/api/admin/users?q=a+b', 'https://srv.test/api/admin/users/weird%2Fid']);
  });

  it('never throws: a network failure or a junk body is an error result', async () => {
    const down = createServerApi({
      origin: 'https://srv.test',
      appSecret: SECRET,
      fetch: (async () => {
        throw new Error('ECONNREFUSED');
      }) as unknown as typeof fetch,
    });
    expect(await down.as('t').overview()).toMatchObject({ ok: false, kind: 'error' });
    const { api } = recorder({ nope: true });
    expect(await api.as('t').overview()).toMatchObject({ ok: false, kind: 'error' });
  });

  it('tells the gate’s refusal from a handler’s not-found', () => {
    expect(isGateRefusal({ ok: false, kind: 'not-found', message: 'Not found' })).toBe(true);
    expect(isGateRefusal({ ok: false, kind: 'not-found', message: 'User not found' })).toBe(false);
  });

  it('adminRequestHeaders', () => {
    const h = adminRequestHeaders(SECRET);
    expect(h.get('authorization')).toBe(`Admin-App ${SECRET}`);
    expect(h.get('x-midnite-client')).toBe('admin');
  });
});
