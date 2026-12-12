import { describe, expect, it } from 'vitest';

import { adminHeaders, SECRET } from './admin/test-support';
import { adminGate, config } from './proxy';

const req = (headers: Headers, method = 'GET') => new Request('https://srv.test/api/admin/overview', { method, headers });

describe('the /api/admin proxy gate', () => {
  it('covers every admin path', () => {
    expect(config.matcher).toEqual(['/api/admin/:path*']);
  });

  it('404s a stranger before routing, for any method', async () => {
    for (const method of ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const res = adminGate(req(adminHeaders({ authorization: undefined }), method), () => SECRET);
      expect(res.status, method).toBe(404);
      expect(await res.json()).toEqual({ ok: false, kind: 'not-found', message: 'Not found' });
    }
  });

  it('404s an app-audience bearer with no app credential', () => {
    expect(adminGate(req(new Headers({ authorization: 'Bearer some-app-token' })), () => SECRET).status).toBe(404);
  });

  it('passes the admin app through to the route (which checks the session)', () => {
    const res = adminGate(req(adminHeaders()), () => SECRET);
    expect(res.headers.get('x-middleware-next')).toBe('1');
  });

  it('404s everything when ADMIN_APP_SECRET is unset', () => {
    const res = adminGate(req(adminHeaders()), () => {
      throw new Error('unset');
    });
    expect(res.status).toBe(404);
  });
});
