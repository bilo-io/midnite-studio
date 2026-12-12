import { describe, expect, it } from 'vitest';

import type { SessionUser } from '../auth/session';
import { adminHeaders, SECRET, sessionUser } from '../admin/test-support';
import { adminRoute, hasAdminAppCredential, makeRequireAdminApp, makeRequireAdminClient, safeEqual } from './admin-client';
import { ok } from './respond';

describe('safeEqual', () => {
  it('compares in constant time and refuses unequal lengths', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abd', 'abc')).toBe(false);
    expect(safeEqual('ab', 'abc')).toBe(false);
    expect(safeEqual('', 'abc')).toBe(false);
  });
});

describe('hasAdminAppCredential', () => {
  const req = (h: Headers) => new Request('https://x.test/api/admin/overview', { headers: h });
  it('wants the Admin-App scheme, the exact secret and the client header', () => {
    expect(hasAdminAppCredential(req(adminHeaders()), SECRET)).toBe(true);
    expect(hasAdminAppCredential(req(adminHeaders({ authorization: `Bearer ${SECRET}` })), SECRET)).toBe(false);
    expect(hasAdminAppCredential(req(adminHeaders({ authorization: `Admin-App ${SECRET}x` })), SECRET)).toBe(false);
    expect(hasAdminAppCredential(req(adminHeaders({ 'x-midnite-client': 'studio' })), SECRET)).toBe(false);
    expect(hasAdminAppCredential(req(adminHeaders({ 'x-midnite-client': undefined })), SECRET)).toBe(false);
  });
  it('never matches when the server has no secret', () => {
    expect(hasAdminAppCredential(req(adminHeaders({ authorization: 'Admin-App ' })), '')).toBe(false);
  });
});

describe('requireAdminClient', () => {
  const call = async (headers: Headers, user: SessionUser | null, appSecret: () => string = () => SECRET) => {
    const seen: string[] = [];
    const require = makeRequireAdminClient({
      appSecret,
      resolveAdminSession: async (token) => {
        seen.push(token);
        return user;
      },
    });
    return { result: await require(new Request('https://x.test/api/admin/overview', { headers })), seen };
  };

  it('answers the caller for the app credential + an admin session of a platform admin', async () => {
    const { result } = await call(adminHeaders(), sessionUser());
    expect(result).toMatchObject({ userId: 'admin-1' });
  });

  it('404s without the app secret, even for a platform admin — and never looks the session up', async () => {
    const { result, seen } = await call(adminHeaders({ authorization: undefined }), sessionUser());
    expect((result as Response).status).toBe(404);
    expect(seen).toEqual([]);
  });

  it('404s with the app secret and an app-audience session', async () => {
    const { result } = await call(adminHeaders(), sessionUser({ audience: 'app' }));
    expect((result as Response).status).toBe(404);
  });

  it('404s with the app secret and the admin session of a since-revoked admin', async () => {
    const { result } = await call(adminHeaders(), sessionUser({ isPlatformAdmin: false }));
    expect((result as Response).status).toBe(404);
  });

  it('404s with no session header, or a session that resolves to nobody', async () => {
    expect(((await call(adminHeaders({ 'x-midnite-admin-session': undefined }), sessionUser())).result as Response).status).toBe(404);
    expect(((await call(adminHeaders(), null)).result as Response).status).toBe(404);
  });

  it('404s (not 500) when ADMIN_APP_SECRET is unset', async () => {
    const { result } = await call(adminHeaders(), sessionUser(), () => {
      throw new Error('unset');
    });
    expect((result as Response).status).toBe(404);
  });

  it('the 404 body says nothing about why', async () => {
    const { result } = await call(adminHeaders(), sessionUser({ isPlatformAdmin: false }));
    expect(await (result as Response).json()).toEqual({ ok: false, kind: 'not-found', message: 'Not found' });
  });
});

describe('makeRequireAdminApp', () => {
  it('checks the credential only', () => {
    const check = makeRequireAdminApp({ appSecret: () => SECRET });
    const req = (h: Headers) => new Request('https://x.test/', { headers: h });
    expect(check(req(adminHeaders({ 'x-midnite-admin-session': undefined })))).toBe(true);
    expect(check(req(adminHeaders({ authorization: undefined })))).toBe(false);
  });
});

describe('adminRoute', () => {
  it('runs the handler only for an admin caller', async () => {
    let ran = 0;
    const handler = adminRoute(
      makeRequireAdminClient({ appSecret: () => SECRET, resolveAdminSession: async () => sessionUser({ audience: 'app' }) }),
      () => {
        ran += 1;
        return ok(null);
      },
    );
    const res = await handler(new Request('https://x.test/', { headers: adminHeaders() }), {});
    expect(res.status).toBe(404);
    expect(ran).toBe(0);
  });
});
