import { ANONYMOUS_ENTITLEMENTS, ApiResultSchema, EntitlementsSchema, InvoiceSummarySchema } from '@midnite/studio-shared/account';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { SessionUser } from '../auth/session';
import { makeAuthz } from '../lib/authz';
import { ensureStripeCustomer } from './customer';
import { makeCancelBilling } from './cancel';
import { makeCheckoutHandler, makeEntitlementsHandler, makeInvoicesHandler, makePortalHandler } from './handlers';
import { createMemoryBillingStore } from './memory-store';
import type { SubscriptionRow } from './sync';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const USER = { userId: 'u1', email: 'ada@example.test', name: 'Ada', defaultTenantId: TENANT } as SessionUser;
/** Theme F's real gate over a fake session and membership. */
const gate = (user: SessionUser | null, role: 'viewer' | 'editor' | 'admin' = 'admin') =>
  makeAuthz({ resolveSession: async () => user, findMembership: async (tenantId, userId) => ({ tenantId, userId, role }) });

const post = (body?: unknown) =>
  new Request('https://a.test/api/v1/billing/checkout', { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

function fakeStripe() {
  return {
    createCustomer: vi.fn(async () => 'cus_new'),
    deleteCustomer: vi.fn(async () => {}),
    cancelSubscription: vi.fn(async () => {}),
    createCheckoutSession: vi.fn(async () => 'https://checkout.stripe.test/cs_1'),
    createPortalSession: vi.fn(async () => 'https://billing.stripe.test/p_1'),
  };
}

function checkout(over: { admin?: boolean; user?: SessionUser | null } = {}) {
  const store = createMemoryBillingStore([TENANT]);
  const stripe = fakeStripe();
  const handler = makeCheckoutHandler({
    authz: gate(over.user === undefined ? USER : over.user, (over.admin ?? true) ? 'admin' : 'editor'),
    store,
    stripe,
    priceForPlan: async (plan) => `price_${plan}`,
    origin: () => 'https://account.test',
  });
  return { store, stripe, handler };
}

const paid = (over: Partial<SubscriptionRow> = {}): SubscriptionRow => ({
  tenantId: TENANT, planId: 'pro', status: 'active', statusReason: null, startDate: new Date(0), endDate: null,
  cancelAtPeriodEnd: false, seats: 1, stripeSubscriptionId: 'sub_1', stripeSyncedAt: new Date(0), source: 'stripe', ...over,
});

describe('POST /api/v1/billing/checkout', () => {
  it('creates the customer once and answers the Checkout url', async () => {
    const { handler, stripe, store } = checkout();
    const body = await (await handler(post({ planId: 'team', seats: 3 }), undefined)).json();
    expect(body).toEqual({ ok: true, data: { url: 'https://checkout.stripe.test/cs_1' } });
    expect(store.state.customers.get(TENANT)).toBe('cus_new');
    expect(stripe.createCustomer).toHaveBeenCalledWith({ tenantId: TENANT, email: USER.email, name: 'Ada' }, `tenant-customer:${TENANT}`);
    expect(stripe.createCheckoutSession).toHaveBeenCalledWith({
      customerId: 'cus_new', tenantId: TENANT, priceId: 'price_team', quantity: 3,
      successUrl: 'https://account.test/account?checkout=success', cancelUrl: 'https://account.test/account',
    });
    await handler(post({ planId: 'pro' }), undefined);
    expect(stripe.createCustomer).toHaveBeenCalledTimes(1);
  });

  it('is 401 signed out and 403 for a role that cannot billing.manage', async () => {
    expect((await checkout({ user: null }).handler(post({ planId: 'pro' }), undefined)).status).toBe(401);
    const forbidden = checkout({ admin: false });
    expect((await forbidden.handler(post({ planId: 'pro' }), undefined)).status).toBe(403);
    expect(forbidden.stripe.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('needs 2+ seats for team and a known plan', async () => {
    const { handler } = checkout();
    expect((await handler(post({ planId: 'team', seats: 1 }), undefined)).status).toBe(400);
    expect((await handler(post({ planId: 'team' }), undefined)).status).toBe(400);
    expect((await handler(post({ planId: 'free' }), undefined)).status).toBe(400);
    expect((await handler(post(), undefined)).status).toBe(400);
  });

  it('is a conflict while a paid plan is live', async () => {
    const { handler, store } = checkout();
    store.state.subscriptions.set(TENANT, paid());
    expect((await handler(post({ planId: 'team', seats: 2 }), undefined)).status).toBe(409);
  });
});

describe('POST /api/v1/billing/portal', () => {
  it('answers the portal url for an admin', async () => {
    const store = createMemoryBillingStore([TENANT]);
    store.state.customers.set(TENANT, 'cus_1');
    const stripe = fakeStripe();
    const handler = makePortalHandler({ authz: gate(USER), store, stripe, origin: () => 'https://account.test' });
    expect(await (await handler(post(), undefined)).json()).toEqual({ ok: true, data: { url: 'https://billing.stripe.test/p_1' } });
    expect(stripe.createPortalSession).toHaveBeenCalledWith({ customerId: 'cus_1', returnUrl: 'https://account.test/account' });
  });
});

describe('GET /api/v1/billing/invoices', () => {
  it('answers InvoiceSummary[] newest first, at most 24', async () => {
    const store = createMemoryBillingStore([TENANT]);
    for (let i = 0; i < 30; i++) {
      await store.writeInvoice({
        tenantId: TENANT, stripeInvoiceId: `in_${i}`, dueDate: null, amountDue: 900, amountPaid: 900, currency: 'usd',
        status: 'PAID', hostedInvoiceUrl: null, periodStart: new Date(i * 1000), periodEnd: new Date(i * 1000 + 1),
      });
    }
    const handler = makeInvoicesHandler({ authz: gate(USER), store });
    const body = ApiResultSchema(z.array(InvoiceSummarySchema)).parse(await (await handler(post(), undefined)).json());
    if (!body.ok) throw new Error('expected ok');
    expect(body.data).toHaveLength(24);
    expect(body.data[0]?.id).toBe(store.state.invoices.get('in_29')?.id);
  });
});

describe('GET /api/v1/me/entitlements', () => {
  const now = () => new Date('2026-12-12T00:00:00.000Z');
  const get = () => new Request('https://a.test/api/v1/me/entitlements');

  it('signed out is ANONYMOUS_ENTITLEMENTS, privately cached for 60 s', async () => {
    const readSubscription = vi.fn();
    const handler = makeEntitlementsHandler({ resolveSession: async () => null, store: { readSubscription }, now });
    const response = await handler(get(), undefined);
    expect(await response.json()).toEqual({ ok: true, data: ANONYMOUS_ENTITLEMENTS });
    expect(response.headers.get('cache-control')).toBe('private, max-age=60');
    expect(readSubscription).not.toHaveBeenCalled();
  });

  it('signed in is the tenant’s plan, valid for 7 days', async () => {
    const store = createMemoryBillingStore([TENANT]);
    store.state.subscriptions.set(TENANT, paid({ planId: 'team', status: 'past_due' }));
    const handler = makeEntitlementsHandler({ resolveSession: async () => USER, store, now });
    const body = ApiResultSchema(EntitlementsSchema).parse(await (await handler(get(), undefined)).json());
    expect(body).toEqual({
      ok: true,
      data: { planId: 'team', status: 'past_due', anonymous: false, features: ['pro', 'team'], validUntil: '2026-12-19T00:00:00.000Z', fetchedAt: '2026-12-12T00:00:00.000Z' },
    });
  });

  it('a canceled plan unlocks only free’s features', async () => {
    const store = createMemoryBillingStore([TENANT]);
    store.state.subscriptions.set(TENANT, paid({ status: 'canceled' }));
    const handler = makeEntitlementsHandler({ resolveSession: async () => USER, store, now });
    const body = await (await handler(get(), undefined)).json();
    expect(body.data.features).toEqual([]);
  });
});

describe('ensureStripeCustomer', () => {
  it('never keeps two customers: a losing create is deleted and the winner used', async () => {
    const store = createMemoryBillingStore([TENANT]);
    const stripe = fakeStripe();
    // Another request linked its customer between our read and our link.
    store.customerForTenant = async () => null;
    store.state.customers.set(TENANT, 'cus_winner');
    expect(await ensureStripeCustomer({ store, stripe }, { tenantId: TENANT, email: 'a@b.test', name: null })).toBe('cus_winner');
    expect(stripe.deleteCustomer).toHaveBeenCalledWith('cus_new');
  });
});

describe('ensureStripeCustomer — a create refused under a busy idempotency key', () => {
  it('uses the customer the concurrent request linked', async () => {
    const store = createMemoryBillingStore([TENANT]);
    const stripe = fakeStripe();
    stripe.createCustomer.mockImplementationOnce(async () => {
      store.state.customers.set(TENANT, 'cus_concurrent');
      throw Object.assign(new Error('idempotency_key_in_use'), { statusCode: 409 });
    });
    expect(await ensureStripeCustomer({ store, stripe }, { tenantId: TENANT, email: 'a@b.test', name: null })).toBe('cus_concurrent');
  });
});

describe('cancelBilling', () => {
  it('cancels the live subscription and deletes the customer; no Stripe call for a tenant that never reached it', async () => {
    const other = '00000000-0000-4000-8000-0000000000bb';
    const store = createMemoryBillingStore([TENANT, other]);
    store.state.customers.set(TENANT, 'cus_1');
    store.state.subscriptions.set(TENANT, paid());
    const stripe = fakeStripe();
    await makeCancelBilling({ store, stripe })([TENANT, other]);
    expect(stripe.cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_1');
    expect(stripe.deleteCustomer).toHaveBeenCalledExactlyOnceWith('cus_1');
  });
});
