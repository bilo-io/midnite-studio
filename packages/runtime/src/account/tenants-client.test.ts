import { describe, expect, it, vi } from 'vitest';

import { createTenantsClient } from './tenants-client';

const ORIGIN = 'https://account.example.test';
const TENANT = '00000000-0000-4000-8000-0000000000aa';

function client(answer: unknown, opts: { signedIn?: boolean; throws?: boolean } = {}) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => {
    if (opts.throws) throw new Error('offline');
    return Response.json(answer);
  });
  const tenants = createTenantsClient({
    origin: ORIGIN,
    fetch,
    authHeader: async () => (opts.signedIn === false ? null : { Authorization: 'Bearer tok' }),
  });
  return { tenants, fetch };
}

describe('tenants client', () => {
  it('lists tenants with the bearer and unwraps the envelope', async () => {
    const summary = { id: TENANT, name: 'Acme', kind: 'team', role: 'admin', isDefault: true };
    const { tenants, fetch } = client({ ok: true, data: [summary] });
    expect(await tenants.list()).toEqual({ ok: true, value: [summary] });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${ORIGIN}/api/v1/tenants`);
    expect(init?.method).toBe('GET');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('sends role changes to the member route with a JSON body', async () => {
    const { tenants, fetch } = client({ ok: true, data: null });
    expect(await tenants.setRole({ tenantId: TENANT, userId: 'u/1', role: 'editor' })).toEqual({ ok: true, value: null });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${ORIGIN}/api/v1/tenants/${TENANT}/members/u%2F1`);
    expect(init).toMatchObject({ method: 'PATCH', body: JSON.stringify({ role: 'editor' }) });
  });

  it("reads the default tenant's subscription, or null (Phase 156 D)", async () => {
    const sub = {
      planId: 'pro',
      status: 'active',
      statusReason: null,
      startDate: '2026-12-01T00:00:00.000Z',
      endDate: '2027-01-01T00:00:00.000Z',
      cancelAtPeriodEnd: false,
    };
    const { tenants, fetch } = client({ ok: true, data: sub });
    expect(await tenants.subscription()).toEqual({ ok: true, value: sub });
    expect(fetch.mock.calls[0]![0]).toBe(`${ORIGIN}/api/v1/me/subscription`);
    expect(await client({ ok: true, data: null }).tenants.subscription()).toEqual({ ok: true, value: null });
  });

  it("passes the server's failure kind through", async () => {
    const { tenants } = client({ ok: false, kind: 'conflict', message: 'seat limit' });
    expect(await tenants.invite({ tenantId: TENANT, email: 'a@b.co', role: 'viewer' })).toEqual({
      ok: false,
      kind: 'conflict',
      message: 'seat limit',
    });
  });

  it('is unauthorized signed out, without a request', async () => {
    const { tenants, fetch } = client({}, { signedIn: false });
    expect(await tenants.members({ tenantId: TENANT })).toMatchObject({ ok: false, kind: 'unauthorized' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never throws: offline and malformed answers are errors', async () => {
    expect(await client({}, { throws: true }).tenants.list()).toMatchObject({ ok: false, kind: 'error' });
    expect(await client({ ok: true, data: 'nope' }).tenants.list()).toMatchObject({ ok: false, kind: 'error' });
  });
});
