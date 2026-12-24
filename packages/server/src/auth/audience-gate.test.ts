import { describe, expect, it } from 'vitest';

import { ok } from '../lib/respond';
import { BLOCKED_AUTH_PATHS, withAppAudience, withoutSessionManagement } from './audience-gate';
import { makeResolveSession } from './session';

const bearer = (token: string) => new Request('https://srv.test/api/auth/get-session', { headers: { authorization: `Bearer ${token}` } });

describe('withAppAudience (Better Auth’s own routes)', () => {
  const inner = () => ok('reached');

  it('refuses an admin-audience bearer token', async () => {
    const res = await withAppAudience(async () => 'admin', inner)(bearer('t'), {});
    expect(res.status).toBe(401);
  });

  it('passes an app token, or no bearer at all', async () => {
    expect((await withAppAudience(async () => 'app', inner)(bearer('t'), {})).status).toBe(200);
    expect((await withAppAudience(async () => null, inner)(new Request('https://srv.test/'), {})).status).toBe(200);
  });
});

describe('withoutSessionManagement', () => {
  const inner = () => ok('reached');
  it('404s the endpoints that reach every session the user holds', async () => {
    for (const p of BLOCKED_AUTH_PATHS) {
      const res = await withoutSessionManagement(inner)(new Request(`https://srv.test/api/auth${p}`, { method: 'POST' }), {});
      expect(res.status, p).toBe(404);
    }
    expect((await withoutSessionManagement(inner)(new Request('https://srv.test/api/auth/list-sessions/'), {})).status).toBe(404);
  });
  it('passes everything else', async () => {
    expect((await withoutSessionManagement(inner)(new Request('https://srv.test/api/auth/sign-in/email', { method: 'POST' }), {})).status).toBe(200);
    expect((await withoutSessionManagement(inner)(new Request('https://srv.test/api/auth/get-session'), {})).status).toBe(200);
  });
});

describe('app-audience routes reject an admin-audience token', () => {
  const fakeAuth = (audience: string) =>
    (() => ({
      api: {
        getSession: async () => ({
          session: { token: 't', audience, expiresAt: new Date(), createdAt: new Date() },
          user: { id: 'u1', email: 'root@example.test', name: 'Root', isPlatformAdmin: true },
        }),
      },
    })) as unknown as Parameters<typeof makeResolveSession>[0];

  it('resolveAppSession sees nobody for an admin session', async () => {
    expect(await makeResolveSession(fakeAuth('admin'), 'app')(bearer('t'))).toBeNull();
  });

  it('and the admin resolver sees nobody for an app session', async () => {
    expect(await makeResolveSession(fakeAuth('app'), 'admin')(bearer('t'))).toBeNull();
    expect(await makeResolveSession(fakeAuth('admin'), 'admin')(bearer('t'))).toMatchObject({ userId: 'u1', audience: 'admin' });
  });

  // Review CRITICAL: an admin token sent to an app route must not be slid to 30 days.
  describe('sliding', () => {
    const NOW = new Date('2026-12-12T12:00:00Z');
    function recordingAuth(audience: string, expiresAt: Date) {
      const getSessionArgs: unknown[] = [];
      const updates: { token: string; data: { expiresAt: Date } }[] = [];
      const auth = (() => ({
        api: {
          getSession: async (arg: unknown) => {
            getSessionArgs.push(arg);
            return {
              session: { token: 't', audience, expiresAt, createdAt: NOW },
              user: { id: 'u1', email: 'root@example.test', name: 'Root', isPlatformAdmin: true },
            };
          },
        },
        $context: Promise.resolve({
          internalAdapter: {
            updateSession: async (token: string, data: { expiresAt: Date }) => {
              updates.push({ token, data });
            },
          },
        }),
      })) as unknown as Parameters<typeof makeResolveSession>[0];
      return { auth, getSessionArgs, updates };
    }
    const in12h = new Date(NOW.getTime() + 12 * 3600_000);

    it('never lets Better Auth refresh, for either audience', async () => {
      for (const audience of ['app', 'admin'] as const) {
        const r = recordingAuth('app', in12h);
        await makeResolveSession(r.auth, audience, { now: () => NOW })(bearer('t'));
        expect(r.getSessionArgs[0]).toMatchObject({ query: { disableRefresh: true } });
      }
    });

    it('an admin session hitting an app route keeps its expiry', async () => {
      const r = recordingAuth('admin', in12h);
      expect(await makeResolveSession(r.auth, 'app', { now: () => NOW })(bearer('t'))).toBeNull();
      expect(r.updates).toEqual([]);
    });

    it('an admin session never slides on an admin route either', async () => {
      const r = recordingAuth('admin', in12h);
      const user = await makeResolveSession(r.auth, 'admin', { now: () => NOW })(bearer('t'));
      expect(user?.expiresAt).toEqual(in12h);
      expect(r.updates).toEqual([]);
    });

    it('an app session past updateAge slides to a fresh 30 days', async () => {
      const r = recordingAuth('app', new Date(NOW.getTime() + 20 * 86400_000));
      const user = await makeResolveSession(r.auth, 'app', { now: () => NOW })(bearer('t'));
      const next = new Date(NOW.getTime() + 30 * 86400_000);
      expect(r.updates).toEqual([{ token: 't', data: { expiresAt: next } }]);
      expect(user?.expiresAt).toEqual(next);
    });

    it('a fresh app session is left alone', async () => {
      const r = recordingAuth('app', new Date(NOW.getTime() + 29 * 86400_000));
      await makeResolveSession(r.auth, 'app', { now: () => NOW })(bearer('t'));
      expect(r.updates).toEqual([]);
    });
  });
});
