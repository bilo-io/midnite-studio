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

  it('builds the remote-config routes (Phase 157 Theme F), credential on each', async () => {
    const { calls, api } = recorder();
    const as = api.as('t');
    await as.getConfigDraft();
    await as.saveConfigDraft({ flags: {}, banners: [], ads: { enabled: false, everyActiveMinutes: 30, maxPerDay: 3, skipAfterSeconds: 5, graceFirstSessionMinutes: 0, audience: { anonymous: true }, creatives: [] } });
    await as.publishConfig();
    await as.listConfigVersions();
    await as.rollbackConfig(3);
    await as.uploadConfigImage(new Blob([new Uint8Array([1])], { type: 'image/png' }), 'a.png');
    expect(calls.map((c) => `${c.init.method} ${c.url.replace('https://srv.test', '')}`)).toEqual([
      'GET /api/admin/config/draft',
      'PUT /api/admin/config/draft',
      'POST /api/admin/config/publish',
      'GET /api/admin/config/versions',
      'POST /api/admin/config/rollback',
      'POST /api/admin/config/upload',
    ]);
    for (const { init } of calls) expect(header(init, 'authorization')).toBe(`Admin-App ${SECRET}`);
    expect(JSON.parse(String(calls[4]!.init.body))).toEqual({ version: 3 });
    const upload = calls[5]!.init;
    expect(upload.body).toBeInstanceOf(FormData);
    expect((upload.body as FormData).get('file')).toBeInstanceOf(Blob);
    // fetch sets the multipart boundary itself; a JSON content-type here would break the upload.
    expect(header(upload, 'content-type')).toBeNull();
  });

  it('adminRequestHeaders', () => {
    const h = adminRequestHeaders(SECRET);
    expect(h.get('authorization')).toBe(`Admin-App ${SECRET}`);
    expect(h.get('x-midnite-client')).toBe('admin');
  });
});
