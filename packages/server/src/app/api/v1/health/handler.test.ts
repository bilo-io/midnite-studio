import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeHealthHandler } from './handler';

const call = (handler: ReturnType<typeof makeHealthHandler>) =>
  handler(new Request('https://account.example.com/api/v1/health'), {});

afterEach(() => {
  vi.useRealTimers();
});

describe('GET /api/v1/health', () => {
  it('answers 200 db up with the version when select 1 resolves', async () => {
    const ping = vi.fn().mockResolvedValue(undefined);
    const log = vi.fn();
    const res = await call(makeHealthHandler({ ping, version: () => '0.0.7+abc1234', log }));
    expect(log).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, db: 'up', version: '0.0.7+abc1234' });
    expect(ping).toHaveBeenCalledOnce();
  });

  it('answers 503 db down when the ping rejects', async () => {
    const res = await call(makeHealthHandler({ ping: () => Promise.reject(new Error('ECONNREFUSED')), version: () => 'v', log: () => {} }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, kind: 'error', message: 'Database unreachable', db: 'down', version: 'v' });
  });

  it('answers 503 db down when the ping throws synchronously', async () => {
    const ping = () => {
      throw new Error('getEnv: DATABASE_URL missing');
    };
    const log = vi.fn();
    const res = await call(makeHealthHandler({ ping, version: () => 'v', log }));
    expect(res.status).toBe(503);
    expect(log).toHaveBeenCalledWith('health: database down', { reason: 'Error: getEnv: DATABASE_URL missing' });
  });

  it('answers 503 db down when the ping outlasts the timeout', async () => {
    vi.useFakeTimers();
    const log = vi.fn();
    const pending = call(makeHealthHandler({ ping: () => new Promise(() => {}), version: () => 'v', timeoutMs: 2_000, log }));
    await vi.advanceTimersByTimeAsync(2_000);
    const res = await pending;
    expect(res.status).toBe(503);
    expect(log).toHaveBeenCalledWith('health: database down', { reason: 'timeout' });
    expect((await res.json()).db).toBe('down');
  });

  it('defaults to a 2 s timeout', async () => {
    vi.useFakeTimers();
    let settled = false;
    const pending = call(makeHealthHandler({ ping: () => new Promise(() => {}), version: () => 'v', log: () => {} })).then((r) => {
      settled = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).status).toBe(503);
  });
});
