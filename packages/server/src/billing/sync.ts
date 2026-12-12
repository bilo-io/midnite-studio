import type { InvoiceStatus, PlanId, SubscriptionStatus } from '@midnite/studio-shared/account';

import { ENTITLED_STATUSES, mapInvoiceStatus, mapSubscriptionStatus } from './status';
import { fromUnix, refId, type StripeInvoiceLike, type StripePaymentMethodLike, type StripeSubscriptionLike } from './stripe-objects';

// Stripe objects → our rows, and the rule for whether a subscription row may be
// overwritten. Pure; the webhook (`billing/webhook.ts`) reads, decides here, and
// writes through `BillingStore`. The Postgres upsert re-checks the two rules that
// matter under a race — staleness and `end_date` never moving backwards — in SQL
// (`subscriptionUpsert` in `store.ts`); the cross-subscription rule is read-then-write.

export interface SubscriptionRow {
  tenantId: string;
  planId: PlanId;
  status: SubscriptionStatus;
  statusReason: string | null;
  startDate: Date;
  endDate: Date | null;
  cancelAtPeriodEnd: boolean;
  seats: number;
  stripeSubscriptionId: string | null;
  stripeSyncedAt: Date | null;
  source: 'stripe' | 'admin';
}

export interface InvoiceRow {
  tenantId: string;
  stripeInvoiceId: string;
  dueDate: Date | null;
  amountDue: number;
  amountPaid: number;
  currency: string;
  status: InvoiceStatus;
  hostedInvoiceUrl: string | null;
  periodStart: Date;
  periodEnd: Date;
}

export interface PaymentMethodRow {
  tenantId: string;
  stripePaymentMethodId: string;
  type: string;
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
}

/**
 * The row a Stripe subscription becomes. A subscription whose price matches no
 * plan is `null`: the server does not guess a plan it was not configured for.
 * A canceled (or expired) one becomes the tenant's `free` row, keeping the
 * Stripe id so a late event for it is still recognised as stale.
 */
export function subscriptionRowFromStripe(
  sub: StripeSubscriptionLike,
  ctx: { tenantId: string; planForPrice: (priceId: string) => PlanId | null; eventAt: Date },
): SubscriptionRow | null {
  const item = sub.items.data[0];
  if (!item) return null;
  const plan = ctx.planForPrice(item.price.id);
  if (!plan) return null;
  const mapped = mapSubscriptionStatus(sub.status);
  const periodEnd = fromUnix(item.current_period_end);
  return {
    tenantId: ctx.tenantId,
    planId: mapped.fallsBackToFree ? 'free' : plan,
    status: mapped.status,
    statusReason: mapped.statusReason,
    startDate: fromUnix(sub.start_date) ?? ctx.eventAt,
    endDate: mapped.fallsBackToFree ? (fromUnix(sub.ended_at) ?? periodEnd) : periodEnd,
    cancelAtPeriodEnd: mapped.fallsBackToFree ? false : sub.cancel_at_period_end,
    seats: mapped.fallsBackToFree ? 1 : Math.max(1, item.quantity ?? 1),
    stripeSubscriptionId: sub.id,
    stripeSyncedAt: ctx.eventAt,
    source: 'stripe',
  };
}

/**
 * What to write given the row already there, or `null` to write nothing.
 *
 * - An event older than the one the row was last written from changes nothing
 *   (a tie is applied: the webhook re-reads the subscription from Stripe, so the
 *   later write carries Stripe's current state).
 * - For the same subscription, `end_date` never moves backwards.
 * - Some *other* subscription that is not entitled (canceled, an abandoned
 *   second Checkout left `incomplete`, paused) never overrides a live paid one.
 */
export function mergeSubscription(existing: SubscriptionRow | null, incoming: SubscriptionRow): SubscriptionRow | null {
  if (!existing) return incoming;
  if (existing.stripeSyncedAt && incoming.stripeSyncedAt && incoming.stripeSyncedAt < existing.stripeSyncedAt) return null;
  const sameSubscription = existing.stripeSubscriptionId !== null && existing.stripeSubscriptionId === incoming.stripeSubscriptionId;
  if (
    !sameSubscription &&
    existing.source === 'stripe' &&
    existing.stripeSubscriptionId !== null &&
    existing.planId !== 'free' &&
    ENTITLED_STATUSES.includes(existing.status) &&
    !ENTITLED_STATUSES.includes(incoming.status)
  ) {
    return null;
  }
  if (sameSubscription && existing.endDate && (!incoming.endDate || incoming.endDate < existing.endDate)) {
    return { ...incoming, endDate: existing.endDate };
  }
  return incoming;
}

export function invoiceRowFromStripe(invoice: StripeInvoiceLike, tenantId: string): InvoiceRow {
  return {
    tenantId,
    stripeInvoiceId: invoice.id,
    dueDate: fromUnix(invoice.due_date),
    amountDue: invoice.amount_due,
    amountPaid: invoice.amount_paid,
    currency: invoice.currency.toLowerCase(),
    status: mapInvoiceStatus(invoice.status),
    hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
    periodStart: fromUnix(invoice.period_start) as Date,
    periodEnd: fromUnix(invoice.period_end) as Date,
  };
}

/** Brand, last four and expiry — and nothing else Stripe sends about the card. */
export function paymentMethodRowFromStripe(pm: StripePaymentMethodLike, tenantId: string): PaymentMethodRow {
  const card = pm.card ?? null;
  const last4 = card?.last4 && /^\d{4}$/.test(card.last4) ? card.last4 : null;
  return {
    tenantId,
    stripePaymentMethodId: pm.id,
    type: pm.type,
    brand: card?.brand ?? null,
    last4,
    expMonth: card?.exp_month ?? null,
    expYear: card?.exp_year ?? null,
  };
}

export { refId };
