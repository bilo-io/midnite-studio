import { describe, expect, it, vi } from 'vitest';

import { createBillingClient } from './billing-client';

const ORIGIN = 'https://account.test';

function setup(answer: unknown, signedIn = true) {
  const fetch = vi.fn(async () => Response.json(answer));
  const openExternal = vi.fn(async () => {});
  const client = createBillingClient({
    origin: ORIGIN,
    fetch,
    authHeader: async () => (signedIn ? { Authorization: 'Bearer tok' } : null),
    openExternal,
  });
  return { client, fetch, openExternal };
}

describe('billing client', () => {
  it('posts the checkout with the bearer and opens the Stripe page', async () => {
    const { client, fetch, openExternal } = setup({ ok: true, data: { url: 'https://checkout.stripe.com/c/pay/cs_1' } });
    expect(await client.checkout({ planId: 'team', seats: 3 })).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledWith(
      `${ORIGIN}/api/v1/billing/checkout`,
      expect.objectContaining({ method: 'POST', body: '{"planId":"team","seats":3}', headers: expect.objectContaining({ Authorization: 'Bearer tok' }) }),
    );
    expect(openExternal).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_1');
  });

  it('signed out makes no request', async () => {
    const { client, fetch } = setup({}, false);
    expect(await client.portal()).toEqual({ ok: false, kind: 'unauthorized', message: 'Sign in to manage billing' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('passes the server failure through and opens nothing', async () => {
    const { client, openExternal } = setup({ ok: false, kind: 'forbidden', message: 'Only a workspace admin can manage billing' });
    expect(await client.portal()).toEqual({ ok: false, kind: 'forbidden', message: 'Only a workspace admin can manage billing' });
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('refuses to open a non-Stripe url', async () => {
    const { client, openExternal } = setup({ ok: true, data: { url: 'https://evil.test/pay' } });
    expect((await client.portal()).ok).toBe(false);
    expect(openExternal).not.toHaveBeenCalled();
  });
});
