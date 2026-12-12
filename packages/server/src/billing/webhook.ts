import type { PlanId } from '@midnite/studio-shared/account';

import { fail, route } from '../lib/respond';
import type { BillingStore } from './store';
import {
  refId,
  type StripeCheckoutSessionLike,
  type StripeCustomerLike,
  type StripeEventLike,
  type StripeInvoiceLike,
  type StripePaymentMethodLike,
  type StripeSubscriptionLike,
} from './stripe-objects';
import type { StripePort } from './stripe-port';
import { invoiceRowFromStripe, mergeSubscription, paymentMethodRowFromStripe, subscriptionRowFromStripe } from './sync';

// `POST /api/stripe/webhook`. Stripe is the source of truth for money; this
// mirrors what it says into `subscriptions`, `invoices` and `payment_methods`.
//
// - Unsigned or badly signed: 400, and nothing is read.
// - Idempotent: each event id is claimed in `stripe_events` first; a replay is
//   answered 200 and not applied again. A claim whose processing throws is
//   released, and the 500 makes Stripe retry it.
// - Out-of-order safe: see `mergeSubscription` and `invoiceUpdateAllowed`.

export interface WebhookDeps {
  stripe: Pick<StripePort, 'constructEvent' | 'retrieveSubscription'>;
  store: BillingStore;
  /** The plan a Stripe price id stands for (from `planPriceIds(env)`), or null. */
  planForPrice: () => (priceId: string) => PlanId | null;
}

const received = (extra: Record<string, unknown> = {}) => Response.json({ received: true, ...extra }, { status: 200 });

export function makeStripeWebhookHandler(deps: WebhookDeps) {
  return route(async (request) => {
    const signature = request.headers.get('stripe-signature');
    if (!signature) return fail('invalid', 'Missing Stripe-Signature');
    const rawBody = await request.text();
    let event: StripeEventLike;
    try {
      event = await deps.stripe.constructEvent(rawBody, signature);
    } catch {
      return fail('invalid', 'Invalid signature');
    }
    if (!(await deps.store.claimEvent(event.id, event.type))) return received({ duplicate: true });
    try {
      await applyEvent(deps, event);
    } catch (error) {
      await deps.store.releaseEvent(event.id);
      throw error;
    }
    return received();
  });
}

/** Applies one verified event. Types it does not handle are recorded and ignored. */
export async function applyEvent(deps: WebhookDeps, event: StripeEventLike): Promise<void> {
  const eventAt = new Date(event.created * 1000);
  const object = event.data.object;
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = object as StripeCheckoutSessionLike;
      if (session.mode !== 'subscription') return;
      const customerId = refId(session.customer);
      if (session.client_reference_id && customerId) await deps.store.linkCustomer(session.client_reference_id, customerId);
      const subscriptionId = refId(session.subscription);
      // The subscription events normally carry this too; reading it here means a
      // lost `customer.subscription.created` still leaves the tenant on its plan.
      if (subscriptionId) await applySubscription(deps, await deps.stripe.retrieveSubscription(subscriptionId), eventAt);
      return;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await applySubscription(deps, object as StripeSubscriptionLike, eventAt);
      return;
    case 'invoice.created':
    case 'invoice.finalized':
    case 'invoice.paid':
    case 'invoice.payment_failed':
    case 'invoice.voided': {
      const invoice = object as StripeInvoiceLike;
      const tenantId = await tenantOf(deps, invoice.customer);
      if (tenantId) await deps.store.writeInvoice(invoiceRowFromStripe(invoice, tenantId));
      return;
    }
    case 'payment_method.attached': {
      const pm = object as StripePaymentMethodLike;
      const tenantId = await tenantOf(deps, pm.customer);
      if (tenantId) await deps.store.writePaymentMethod(paymentMethodRowFromStripe(pm, tenantId));
      return;
    }
    case 'payment_method.detached':
      await deps.store.removePaymentMethod((object as StripePaymentMethodLike).id);
      return;
    case 'customer.updated': {
      const customer = object as StripeCustomerLike;
      const tenantId = await deps.store.tenantForCustomer(customer.id);
      if (tenantId) await deps.store.setDefaultPaymentMethod(tenantId, refId(customer.invoice_settings?.default_payment_method));
      return;
    }
    default:
      return;
  }
}

async function tenantOf(deps: WebhookDeps, customer: StripeInvoiceLike['customer']): Promise<string | null> {
  const customerId = refId(customer);
  return customerId ? deps.store.tenantForCustomer(customerId) : null;
}

async function applySubscription(deps: WebhookDeps, sub: StripeSubscriptionLike, eventAt: Date): Promise<void> {
  const customerId = refId(sub.customer);
  if (!customerId) return;
  let tenantId = await deps.store.tenantForCustomer(customerId);
  // A customer not yet linked (checkout's event still in flight): trust the
  // tenant id checkout put on the subscription only if linking it agrees.
  const claimed = sub.metadata?.tenantId;
  if (!tenantId && claimed && (await deps.store.linkCustomer(claimed, customerId)) === customerId) tenantId = claimed;
  if (!tenantId) return;
  const incoming = subscriptionRowFromStripe(sub, { tenantId, planForPrice: deps.planForPrice(), eventAt });
  if (!incoming) return;
  const merged = mergeSubscription(await deps.store.readSubscription(tenantId), incoming);
  if (merged) await deps.store.writeSubscription(merged);
}
