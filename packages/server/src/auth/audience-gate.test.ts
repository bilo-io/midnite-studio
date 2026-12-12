import { describe, expect, it } from 'vitest';

import { ok } from '../lib/respond';
import { withAppAudience } from './audience-gate';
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

  it('asks Better Auth not to slide an admin session', async () => {
    const seen: unknown[] = [];
    const auth = (() => ({
      api: {
        getSession: async (arg: unknown) => {
          seen.push(arg);
          return null;
        },
      },
    })) as unknown as Parameters<typeof makeResolveSession>[0];
    await makeResolveSession(auth, 'admin')(bearer('t'));
    await makeResolveSession(auth, 'app')(bearer('t'));
    expect(seen[0]).toMatchObject({ query: { disableRefresh: true } });
    expect(seen[1]).not.toHaveProperty('query');
  });
});
