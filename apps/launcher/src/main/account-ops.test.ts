import { describe, expect, it, vi } from 'vitest';

import { createLauncherAccountOps } from './account-ops';

const ORIGIN = 'https://account.example.test';
const CODE = 'c'.repeat(43);
const ENTITLEMENTS = {
  planId: 'pro',
  status: 'active',
  anonymous: false,
  features: ['pro'],
  validUntil: '2026-12-12T10:01:00.000Z',
  fetchedAt: '2026-12-12T10:00:00.000Z',
};

function ops(options: { signedIn?: boolean; handoff?: 'ok' | 'fail'; write?: 'fail' } = {}) {
  const service = {
    authHeader: vi.fn(async () => (options.signedIn === false ? null : { Authorization: 'Bearer t' })),
    createHandoff: vi.fn(async () =>
      options.handoff === 'fail'
        ? ({ ok: false, kind: 'error', message: 'Not signed in' } as const)
        : ({ ok: true, value: { code: CODE, verifier: 'the-verifier' } } as const),
    ),
  };
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ ok: true, data: ENTITLEMENTS }));
  const log = vi.fn();
  const writeVerifier = vi.fn(async (_code: string, _verifier: string) => {
    if (options.write === 'fail') throw new Error('disk full');
  });
  return { service, fetch, log, writeVerifier, ops: createLauncherAccountOps({ service, origin: ORIGIN, fetch, writeVerifier, log }) };
}

describe('launcher account ops (Phase 156 Theme D)', () => {
  it('reads the plan from the entitlements route with the bearer', async () => {
    const { ops: account, fetch } = ops();
    expect(await account.plan()).toBe('pro');
    expect(fetch.mock.calls[0]![0]).toBe(`${ORIGIN}/api/v1/me/entitlements`);
    expect(fetch.mock.calls[0]![1]?.headers).toEqual({ Authorization: 'Bearer t' });
  });

  it('has no plan when signed out, anonymous, or the server fails', async () => {
    expect(await ops({ signedIn: false }).ops.plan()).toBeNull();
    const anonymous = ops();
    anonymous.fetch.mockResolvedValueOnce(Response.json({ ok: true, data: { ...ENTITLEMENTS, anonymous: true } }));
    expect(await anonymous.ops.plan()).toBeNull();
    const down = ops();
    down.fetch.mockRejectedValueOnce(new Error('offline'));
    expect(await down.ops.plan()).toBeNull();
    const missing = ops();
    missing.fetch.mockResolvedValueOnce(new Response('not found', { status: 404 }));
    expect(await missing.ops.plan()).toBeNull();
  });

  it('hands off to Studio once per sign-in, minting the code at open time', async () => {
    const { ops: account, service, writeVerifier } = ops();
    expect(await account.studioHandoffLink()).toBeNull();
    expect(service.createHandoff).not.toHaveBeenCalled();
    account.signedIn();
    expect(await account.studioHandoffLink()).toBe(`midnite-studio://account?handoff=${CODE}`);
    // The verifier goes to Studio beside the link, never in it.
    expect(writeVerifier).toHaveBeenCalledWith(CODE, 'the-verifier');
    expect(await account.studioHandoffLink()).toBeNull();
    expect(service.createHandoff).toHaveBeenCalledTimes(1);
  });

  it('drops the handoff on sign-out, and logs a failed mint without retrying', async () => {
    const signedOut = ops();
    signedOut.ops.signedIn();
    signedOut.ops.signedOut();
    expect(await signedOut.ops.studioHandoffLink()).toBeNull();

    const failing = ops({ handoff: 'fail' });
    failing.ops.signedIn();
    expect(await failing.ops.studioHandoffLink()).toBeNull();
    expect(failing.log).toHaveBeenCalledWith('[account] Studio handoff skipped: Not signed in');
    expect(await failing.ops.studioHandoffLink()).toBeNull();
    expect(failing.service.createHandoff).toHaveBeenCalledTimes(1);
  });

  it('skips the handoff when the verifier cannot be left for Studio', async () => {
    const failing = ops({ write: 'fail' });
    failing.ops.signedIn();
    expect(await failing.ops.studioHandoffLink()).toBeNull();
    expect(failing.log).toHaveBeenCalledWith('[account] Studio handoff skipped: could not leave the verifier');
  });

  it('manages the account on the server', () => {
    expect(ops().ops.manageUrl()).toBe(`${ORIGIN}/account`);
  });
});
