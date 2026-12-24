import { describe, expect, it, vi } from 'vitest';

import { API_FAIL_KINDS, DEFAULT_STATUS, fail, ok, route } from './respond';

const request = (url = 'https://account.example.com/api/v1/thing?token=secret') => new Request(url);

describe('ok / fail', () => {
  it('ok wraps data in the success envelope', async () => {
    const res = ok({ id: 1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: { id: 1 } });
  });

  it('fail answers with the kind default status unless told otherwise', async () => {
    for (const kind of API_FAIL_KINDS) {
      const res = fail(kind, 'nope');
      expect(res.status).toBe(DEFAULT_STATUS[kind]);
      expect(await res.json()).toEqual({ ok: false, kind, message: 'nope' });
    }
    expect(fail('error', 'down', 503).status).toBe(503);
  });

  it('fail keeps extra headers', () => {
    expect(fail('rate-limited', 'slow down', 429, { headers: { 'retry-after': '3' } }).headers.get('retry-after')).toBe('3');
  });
});

describe('route', () => {
  it('passes a handler response through', async () => {
    const handler = route(() => ok('fine'));
    expect(await (await handler(request(), {})).json()).toEqual({ ok: true, data: 'fine' });
  });

  it('turns a throw into a 500 error envelope with no stack or message in the body', async () => {
    const log = vi.fn();
    const handler = route(
      async () => {
        throw new Error('relation "users" does not exist at postgres://user:pw@host');
      },
      { log },
    );
    const res = await handler(request(), {});
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ ok: false, kind: 'error', message: 'Internal error' });
    expect(body).not.toMatch(/postgres|at |users/);
    expect(log).toHaveBeenCalledOnce();
    const [, detail] = log.mock.calls[0]!;
    expect(detail).toMatchObject({ method: 'GET', path: '/api/v1/thing' });
    expect(JSON.stringify(detail)).not.toContain('token=secret');
    expect(detail).toMatchObject({ error: 'Error' });
    expect(JSON.stringify(detail)).not.toContain('postgres://');
  });

  it('catches a non-Error throw too', async () => {
    const handler = route(
      () => {
        throw 'boom';
      },
      { log: () => {} },
    );
    expect((await handler(request(), {})).status).toBe(500);
  });
});
