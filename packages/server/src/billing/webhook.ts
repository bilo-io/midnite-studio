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
// - Idempotent: an event id already in `stripe_events` is answered 200 and not
//   applied again. The id is recorded only *after* the event applied, so a crash
//   or timeout mid-apply leaves it unrecorded and Stripe's retry applies it;
//   two concurrent deliveries may both apply, which every write tolerates.
// - Out-of-order safe: subscription events re-read the subscription from Stripe
//   (its current state, not the event's snapshot) and go through
//   `mergeSubscription`; invoices through `invoiceUpdateAllowed`.

export interface WebhookDeps {
  stripe: Pick<StripePort, 'constructEvent' | 'retrieveSubscription' | 'retrieveDefaultPaymentMethod'>;
  store: BillingStore;
  /** The plan a Stripe price id stands for (from `planPriceIds(env)`), or null. */
  planForPrice: () => (priceId: string) => PlanId | null;
}

const received = (extra: Record<string, unknown> = {}) => Response.json({ received: true, ...extra }, { status: 200 });

/** The SDK's signature failure; anything else (a missing secret, say) is a 500, not a 400. */
function isSignatureError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { type?: unknown }).type === 'StripeSignatureVerificationError';
}

export function makeStripeWebhookHandler(deps: WebhookDeps) {
  return route(async (request) => {
    const signature = request.headers.get('stripe-signature');
    if (!signature) return fail('invalid', 'Missing Stripe-Signature');
    const rawBody = await request.text();
    let event: StripeEventLike;
    try {
      event = await deps.stripe.constructEvent(rawBody, signature);
    } catch (error) {
      if (isSignatureError(error)) return fail('invalid', 'Invalid signature');
      throw error;
    }
    if (await deps.store.hasEvent(event.id)) return received({ duplicate: true });
    await applyEvent(deps, event);
    await deps.store.recordEvent(event.id, event.type);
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
      // The subscription events normally carry this too; reading it here means a
      // lost `customer.subscription.created` still leaves the tenant on its plan.
      const subscriptionId = refId(session.subscription);
      if (subscriptionId) await applySubscription(deps, subscriptionId, eventAt);
      return;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await applySubscription(deps, (object as StripeSubscriptionLike).id, eventAt);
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
      const customerId = refId(pm.customer);
      const tenantId = customerId ? await deps.store.tenantForCustomer(customerId) : null;
      if (!customerId || !tenantId) return;
      await deps.store.writePaymentMethod(paymentMethodRowFromStripe(pm, tenantId));
      // `customer.updated` may have arrived first and found no row to mark.
      await deps.store.setDefaultPaymentMethod(tenantId, await deps.stripe.retrieveDefaultPaymentMethod(customerId));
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

/**
 * Re-reads the subscription and applies Stripe's current state, stamped with the
 * event's time. Events created in the same second (Checkout's `created` and
 * `updated` often are) then both write the current state, whichever order they
 * land in; a strictly older event is skipped.
 */
async function applySubscription(deps: WebhookDeps, subscriptionId: string, eventAt: Date): Promise<void> {
  const sub = await deps.stripe.retrieveSubscription(subscriptionId);
  const customerId = refId(sub.customer);
  if (!customerId) return;
  let tenantId = await deps.store.tenantForCustomer(customerId);
  // A customer not yet linked (checkout's event still in flight): trust the
  // tenant id checkout put on the subscription only if linking it agrees.
  const claimed = sub.metadata?.tenantId;
  if (!tenantId && claimed && (await deps.store.linkCustomer(claimed, customerId)) === customerId) tenantId = claimed;
  if (!tenantId) return;
  const existing = await deps.store.readSubscription(tenantId);
  if (existing?.stripeSyncedAt && eventAt < existing.stripeSyncedAt) return;
  const incoming = subscriptionRowFromStripe(sub, { tenantId, planForPrice: deps.planForPrice(), eventAt });
  if (!incoming) return;
  const merged = mergeSubscription(existing, incoming);
  if (merged) await deps.store.writeSubscription(merged);
  // Subscription-mode Checkout puts the card on the subscription, not the customer.
  const defaultPm = refId(sub.default_payment_method);
  if (merged && defaultPm && merged.status !== 'canceled') await deps.store.setDefaultPaymentMethod(tenantId, defaultPm);
}
