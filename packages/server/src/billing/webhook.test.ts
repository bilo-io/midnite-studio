import { describe, expect, it, vi } from 'vitest';

import { createStripe } from '../lib/stripe';
import { createMemoryBillingStore } from './memory-store';
import type { StripeSubscriptionLike } from './stripe-objects';
import { stripePort } from './stripe-port';
import { makeStripeWebhookHandler } from './webhook';

// Signatures are real: the SDK verifies headers made by its own
// `generateTestHeaderString`, with a dummy key and no network. Stripe's own
// state (what `retrieveSubscription` answers) is the `stripeNow` map: a
// subscription event's payload is stored there as it is delivered unless the
// test says Stripe has already moved on (`stale`).

const SECRET = 'whsec_test_secret';
const TENANT = '00000000-0000-4000-8000-0000000000aa';
const stripe = createStripe('sk_test_dummy');
const PRICES: Record<string, 'pro' | 'team'> = { price_pro: 'pro', price_team: 'team' };

function setup() {
  const store = createMemoryBillingStore([TENANT]);
  store.state.customers.set(TENANT, 'cus_1');
  const stripeNow = new Map<string, StripeSubscriptionLike>();
  const retrieveSubscription = vi.fn(async (id: string): Promise<StripeSubscriptionLike> => {
    const found = stripeNow.get(id);
    if (!found) throw new Error(`no such subscription ${id}`);
    return found;
  });
  const retrieveDefaultPaymentMethod = vi.fn(async (): Promise<string | null> => null);
  const port = stripePort(() => stripe, () => SECRET);
  const handler = makeStripeWebhookHandler({
    stripe: { constructEvent: port.constructEvent, retrieveSubscription, retrieveDefaultPaymentMethod },
    store,
    planForPrice: () => (price) => PRICES[price] ?? null,
  });
  return { store, handler, retrieveSubscription, retrieveDefaultPaymentMethod, stripeNow };
}

type Setup = ReturnType<typeof setup>;

/** Delivers a subscription event; Stripe's current state becomes its payload unless `stale`. */
function deliverSub(ctx: Setup, type: string, sub: StripeSubscriptionLike, created: number, opts: { stale?: boolean } = {}) {
  if (!opts.stale) ctx.stripeNow.set(sub.id, sub);
  return deliver(ctx.handler, event(type, sub, created));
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
    const ctx = setup();
    await deliverSub(ctx, 'customer.subscription.updated', subscription({ price: 'price_team', quantity: 3, periodEnd: 1_900_000_000 }), 2_000);
    const after = { ...ctx.store.state.subscriptions.get(TENANT) };
    expect(after).toMatchObject({ planId: 'team', seats: 3, status: 'active' });
    const stale = await deliverSub(ctx, 'customer.subscription.updated', subscription({ status: 'past_due', periodEnd: 1_800_000_000 }), 1_000, { stale: true });
    expect(stale.status).toBe(200);
    expect(ctx.store.state.subscriptions.get(TENANT)).toEqual(after);
  });

  it.each(['created first', 'updated first'] as const)(
    'Checkout’s created (incomplete) and updated (active) in the same second end active — %s',
    async (order) => {
      const ctx = setup();
      const active = subscription({});
      ctx.stripeNow.set('sub_1', active);
      const created = event('customer.subscription.created', subscription({ status: 'incomplete' }), 1_000);
      const updated = event('customer.subscription.updated', active, 1_000);
      for (const payload of order === 'created first' ? [created, updated] : [updated, created]) await deliver(ctx.handler, payload);
      expect(ctx.store.state.subscriptions.get(TENANT)).toMatchObject({ planId: 'pro', status: 'active' });
    },
  );

  it('never moves end_date backwards for the same subscription', async () => {
    const ctx = setup();
    await deliverSub(ctx, 'customer.subscription.updated', subscription({ periodEnd: 1_900_000_000 }), 1_000);
    await deliverSub(ctx, 'customer.subscription.updated', subscription({ periodEnd: 1_800_000_000, cancel_at_period_end: true }), 2_000);
    const row = ctx.store.state.subscriptions.get(TENANT);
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

  it('records the event only once it applied, so Stripe’s retry after a failure is applied', async () => {
    const ctx = setup();
    const write = ctx.store.writeSubscription.bind(ctx.store);
    ctx.store.writeSubscription = async () => {
      throw new Error('db down');
    };
    ctx.stripeNow.set('sub_1', subscription({}));
    const payload = event('customer.subscription.updated', subscription({}), 1_000, 'evt_retry');
    expect((await deliver(ctx.handler, payload)).status).toBe(500);
    expect(ctx.store.state.events.has('evt_retry')).toBe(false);
    ctx.store.writeSubscription = write;
    expect(await (await deliver(ctx.handler, payload)).json()).toEqual({ received: true });
    expect(ctx.store.state.subscriptions.get(TENANT)?.planId).toBe('pro');
  });

  it('a missing webhook secret is a 500, not a bad signature', async () => {
    const store = createMemoryBillingStore([TENANT]);
    const port = stripePort(() => stripe, () => {
      throw new Error('Missing or invalid environment for "stripe"');
    });
    const handler = makeStripeWebhookHandler({
      stripe: { constructEvent: port.constructEvent, retrieveSubscription: vi.fn(), retrieveDefaultPaymentMethod: vi.fn() },
      store,
      planForPrice: () => () => null,
    });
    const payload = event('charge.refunded', { id: 'ch_1' });
    expect((await deliver(handler, payload)).status).toBe(500);
  });
});

describe('POST /api/stripe/webhook — mapping', () => {
  it('a canceled subscription falls the tenant back to a free row', async () => {
    const ctx = setup();
    await deliverSub(ctx, 'customer.subscription.created', subscription({}), 1_000);
    await deliverSub(ctx, 'customer.subscription.deleted', subscription({ status: 'canceled', ended_at: 1_760_000_000 }), 2_000);
    expect(ctx.store.state.subscriptions.get(TENANT)).toMatchObject({ planId: 'free', status: 'canceled', seats: 1, stripeSubscriptionId: 'sub_1' });
  });

  it('the old subscription ending does not undo a newer live one', async () => {
    const ctx = setup();
    await deliverSub(ctx, 'customer.subscription.created', subscription({ id: 'sub_new', price: 'price_team', quantity: 2 }), 1_000);
    await deliverSub(ctx, 'customer.subscription.deleted', subscription({ id: 'sub_old', status: 'canceled' }), 2_000);
    expect(ctx.store.state.subscriptions.get(TENANT)).toMatchObject({ planId: 'team', stripeSubscriptionId: 'sub_new' });
  });

  it('an abandoned second Checkout (incomplete) does not replace a live paid plan', async () => {
    const ctx = setup();
    await deliverSub(ctx, 'customer.subscription.created', subscription({ id: 'sub_live' }), 1_000);
    await deliverSub(ctx, 'customer.subscription.created', subscription({ id: 'sub_abandoned', status: 'incomplete', price: 'price_team', quantity: 2 }), 2_000);
    expect(ctx.store.state.subscriptions.get(TENANT)).toMatchObject({ planId: 'pro', status: 'active', stripeSubscriptionId: 'sub_live' });
  });

  it('past_due carries payment_failed', async () => {
    const ctx = setup();
    await deliverSub(ctx, 'customer.subscription.updated', subscription({ status: 'unpaid' }), 1_000);
    expect(ctx.store.state.subscriptions.get(TENANT)).toMatchObject({ status: 'past_due', statusReason: 'payment_failed', planId: 'pro' });
  });

  it('takes the subscription’s default card as the default (Checkout sets it there)', async () => {
    const ctx = setup();
    await deliver(ctx.handler, event('payment_method.attached', { id: 'pm_1', customer: 'cus_1', type: 'card', card: { brand: 'visa', last4: '4242' } }));
    await deliverSub(ctx, 'customer.subscription.created', subscription({ default_payment_method: 'pm_1' }), 1_000);
    expect(ctx.store.state.paymentMethods.get('pm_1')?.isDefault).toBe(true);
  });

  it('checkout.session.completed links the customer and reads the subscription', async () => {
    const { handler, store, retrieveSubscription, stripeNow } = setup();
    store.state.customers.set(TENANT, null);
    stripeNow.set('sub_1', subscription({ customer: 'cus_9' }));
    await deliver(handler, event('checkout.session.completed', { id: 'cs_1', mode: 'subscription', client_reference_id: TENANT, customer: 'cus_9', subscription: 'sub_1' }));
    expect(store.state.customers.get(TENANT)).toBe('cus_9');
    expect(retrieveSubscription).toHaveBeenCalledWith('sub_1');
    expect(store.state.subscriptions.get(TENANT)).toMatchObject({ planId: 'pro', status: 'active' });
  });

  it('a card attached after customer.updated named it still ends up the default', async () => {
    const { handler, store, retrieveDefaultPaymentMethod } = setup();
    await deliver(handler, event('customer.updated', { id: 'cus_1', invoice_settings: { default_payment_method: 'pm_2' } }));
    retrieveDefaultPaymentMethod.mockResolvedValueOnce('pm_2');
    await deliver(handler, event('payment_method.attached', { id: 'pm_2', customer: 'cus_1', type: 'card', card: { brand: 'visa', last4: '1111' } }));
    expect(store.state.paymentMethods.get('pm_2')?.isDefault).toBe(true);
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
