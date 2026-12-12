import { describe, expect, it, vi } from 'vitest';

import { createStripe } from '../lib/stripe';
import { createMemoryBillingStore } from './memory-store';
import type { StripeSubscriptionLike } from './stripe-objects';
import { stripePort } from './stripe-port';
import { makeStripeWebhookHandler } from './webhook';

// Signatures are real: the SDK verifies headers made by its own
// `generateTestHeaderString`, with a dummy key and no network.

const SECRET = 'whsec_test_secret';
const TENANT = '00000000-0000-4000-8000-0000000000aa';
const stripe = createStripe('sk_test_dummy');
const PRICES: Record<string, 'pro' | 'team'> = { price_pro: 'pro', price_team: 'team' };

function setup() {
  const store = createMemoryBillingStore([TENANT]);
  store.state.customers.set(TENANT, 'cus_1');
  const retrieveSubscription = vi.fn(async (): Promise<StripeSubscriptionLike> => subscription({}));
  const port = stripePort(() => stripe, () => SECRET);
  const handler = makeStripeWebhookHandler({
    stripe: { constructEvent: port.constructEvent, retrieveSubscription },
    store,
    planForPrice: () => (price) => PRICES[price] ?? null,
  });
  return { store, handler, retrieveSubscription };
}

function subscription(over: Partial<StripeSubscriptionLike> & { price?: string; periodEnd?: number; quantity?: number }): StripeSubscriptionLike {
  const { price = 'price_pro', periodEnd = 1_800_000_000, quantity = 1, ...rest } = over;
  return {
    id: 'sub_1',
    customer: 'cus_1',
    status: 'active',
    start_date: 1_700_000_000,
    cancel_at_period_end: false,
    items: { data: [{ price: { id: price }, quantity, current_period_end: periodEnd }] },
    ...rest,
  };
}

let seq = 0;
function event(type: string, object: unknown, created = 1_750_000_000, id = `evt_${++seq}`) {
  return JSON.stringify({ id, object: 'event', type, created, data: { object } });
}

function deliver(handler: ReturnType<typeof setup>['handler'], payload: string, signature?: string | null) {
  const sig = signature === undefined ? stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET }) : signature;
  return handler(
    new Request('https://a.test/api/stripe/webhook', {
      method: 'POST',
      body: payload,
      headers: sig === null ? {} : { 'stripe-signature': sig },
    }),
    undefined,
  );
}

describe('POST /api/stripe/webhook — signatures', () => {
  it('rejects an unsigned request with 400 and applies nothing', async () => {
    const { handler, store } = setup();
    const response = await deliver(handler, event('customer.subscription.updated', subscription({})), null);
    expect(response.status).toBe(400);
    expect(store.state.events.size).toBe(0);
  });

  it('rejects a signature made with another secret', async () => {
    const { handler, store } = setup();
    const payload = event('customer.subscription.updated', subscription({}));
    const forged = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_wrong' });
    expect((await deliver(handler, payload, forged)).status).toBe(400);
    expect(store.state.subscriptions.size).toBe(0);
  });

  it('rejects a body changed after signing', async () => {
    const { handler } = setup();
    const payload = event('customer.subscription.updated', subscription({}));
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    expect((await deliver(handler, payload.replace('price_pro', 'price_team'), sig)).status).toBe(400);
  });
});

describe('POST /api/stripe/webhook — idempotency and ordering', () => {
  it('replaying the same event twice leaves one row and applies once', async () => {
    const { handler, store } = setup();
    const payload = event('invoice.paid', {
      id: 'in_1', customer: 'cus_1', status: 'paid', due_date: null, amount_due: 900, amount_paid: 900,
      currency: 'USD', hosted_invoice_url: 'https://pay.stripe.test/in_1', period_start: 1_700_000_000, period_end: 1_702_000_000,
    }, 1_750_000_000, 'evt_replay');
    expect(await (await deliver(handler, payload)).json()).toEqual({ received: true });
    expect(await (await deliver(handler, payload)).json()).toEqual({ received: true, duplicate: true });
    expect(store.state.events.size).toBe(1);
    expect(store.state.invoices.size).toBe(1);
    expect(store.state.invoices.get('in_1')).toMatchObject({ status: 'PAID', currency: 'usd', amountPaid: 900 });
  });

  it('an older subscription.updated after a newer one changes nothing', async () => {
    const { handler, store } = setup();
    await deliver(handler, event('customer.subscription.updated', subscription({ price: 'price_team', quantity: 3, periodEnd: 1_900_000_000 }), 2_000));
    const after = { ...store.state.subscriptions.get(TENANT) };
    expect(after).toMatchObject({ planId: 'team', seats: 3, status: 'active' });
    const stale = await deliver(handler, event('customer.subscription.updated', subscription({ status: 'past_due', periodEnd: 1_800_000_000 }), 1_000));
    expect(stale.status).toBe(200);
    expect(store.state.subscriptions.get(TENANT)).toEqual(after);
  });

  it('never moves end_date backwards for the same subscription', async () => {
    const { handler, store } = setup();
    await deliver(handler, event('customer.subscription.updated', subscription({ periodEnd: 1_900_000_000 }), 1_000));
    await deliver(handler, event('customer.subscription.updated', subscription({ periodEnd: 1_800_000_000, cancel_at_period_end: true }), 2_000));
    const row = store.state.subscriptions.get(TENANT);
    expect(row?.cancelAtPeriodEnd).toBe(true);
    expect(row?.endDate).toEqual(new Date(1_900_000_000 * 1000));
  });

  it('a late paid → finalized pair keeps the invoice PAID', async () => {
    const { handler, store } = setup();
    const invoice = (status: string) => ({
      id: 'in_2', customer: 'cus_1', status, due_date: null, amount_due: 900, amount_paid: status === 'paid' ? 900 : 0,
      currency: 'usd', period_start: 1_700_000_000, period_end: 1_702_000_000,
    });
    await deliver(handler, event('invoice.paid', invoice('paid'), 2_000));
    await deliver(handler, event('invoice.finalized', invoice('open'), 1_000));
    expect(store.state.invoices.get('in_2')?.status).toBe('PAID');
  });

  it('releases the claim when applying throws, so Stripe’s retry is applied', async () => {
    const { handler, store } = setup();
    store.writeSubscription = async () => {
      throw new Error('db down');
    };
    const payload = event('customer.subscription.updated', subscription({}), 1_000, 'evt_retry');
    expect((await deliver(handler, payload)).status).toBe(500);
    expect(store.state.events.has('evt_retry')).toBe(false);
  });
});

describe('POST /api/stripe/webhook — mapping', () => {
  it('a canceled subscription falls the tenant back to a free row', async () => {
    const { handler, store } = setup();
    await deliver(handler, event('customer.subscription.created', subscription({}), 1_000));
    await deliver(handler, event('customer.subscription.deleted', subscription({ status: 'canceled', ended_at: 1_760_000_000 }), 2_000));
    expect(store.state.subscriptions.get(TENANT)).toMatchObject({ planId: 'free', status: 'canceled', seats: 1, stripeSubscriptionId: 'sub_1' });
  });

  it('the old subscription ending does not undo a newer live one', async () => {
    const { handler, store } = setup();
    await deliver(handler, event('customer.subscription.created', subscription({ id: 'sub_new', price: 'price_team', quantity: 2 }), 1_000));
    await deliver(handler, event('customer.subscription.deleted', subscription({ id: 'sub_old', status: 'canceled' }), 2_000));
    expect(store.state.subscriptions.get(TENANT)).toMatchObject({ planId: 'team', stripeSubscriptionId: 'sub_new' });
  });

  it('past_due carries payment_failed', async () => {
    const { handler, store } = setup();
    await deliver(handler, event('customer.subscription.updated', subscription({ status: 'unpaid' })));
    expect(store.state.subscriptions.get(TENANT)).toMatchObject({ status: 'past_due', statusReason: 'payment_failed', planId: 'pro' });
  });

  it('checkout.session.completed links the customer and reads the subscription', async () => {
    const { handler, store, retrieveSubscription } = setup();
    store.state.customers.set(TENANT, null);
    retrieveSubscription.mockResolvedValueOnce(subscription({ customer: 'cus_9' }));
    await deliver(handler, event('checkout.session.completed', { id: 'cs_1', mode: 'subscription', client_reference_id: TENANT, customer: 'cus_9', subscription: 'sub_1' }));
    expect(store.state.customers.get(TENANT)).toBe('cus_9');
    expect(retrieveSubscription).toHaveBeenCalledWith('sub_1');
    expect(store.state.subscriptions.get(TENANT)).toMatchObject({ planId: 'pro', status: 'active' });
  });

  it('mirrors brand, last4 and expiry of a card, then the default and the detach', async () => {
    const { handler, store } = setup();
    const pm = { id: 'pm_1', customer: 'cus_1', type: 'card', card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030, fingerprint: 'fp' } };
    await deliver(handler, event('payment_method.attached', pm));
    await deliver(handler, event('customer.updated', { id: 'cus_1', invoice_settings: { default_payment_method: 'pm_1' } }));
    expect(store.state.paymentMethods.get('pm_1')).toEqual({
      tenantId: TENANT, stripePaymentMethodId: 'pm_1', type: 'card', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2030, isDefault: true,
    });
    await deliver(handler, event('payment_method.detached', { ...pm, customer: null }));
    expect(store.state.paymentMethods.size).toBe(0);
  });

  it('records and ignores an event type it does not handle', async () => {
    const { handler, store } = setup();
    expect((await deliver(handler, event('charge.refunded', { id: 'ch_1' }))).status).toBe(200);
    expect(store.state.events.size).toBe(1);
  });
});
