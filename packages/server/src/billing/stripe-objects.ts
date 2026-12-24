// The slices of Stripe objects the webhook reads, typed structurally rather than
// with the SDK's own types: fixtures in tests stay small, and a field this file
// does not name is one the server does not depend on. Matches API version
// `STRIPE_API_VERSION` (`lib/stripe.ts`) — notably, a subscription's period
// lives on its items there, not on the subscription.

/** An expandable reference: an id, or the object it names. */
export type Ref = string | { id: string } | null | undefined;

export function refId(ref: Ref): string | null {
  if (!ref) return null;
  return typeof ref === 'string' ? ref : ref.id;
}

export interface StripeEventLike {
  id: string;
  type: string;
  /** Seconds since the epoch. */
  created: number;
  data: { object: unknown };
}

export interface StripeSubscriptionLike {
  id: string;
  customer: Ref;
  status: string;
  start_date: number;
  cancel_at_period_end: boolean;
  ended_at?: number | null;
  default_payment_method?: Ref;
  metadata?: Record<string, string> | null;
  items: {
    data: Array<{
      price: { id: string };
      quantity?: number | null;
      current_period_start?: number | null;
      current_period_end?: number | null;
    }>;
  };
}

export interface StripeInvoiceLike {
  id: string;
  customer: Ref;
  status: string | null;
  due_date: number | null;
  amount_due: number;
  amount_paid: number;
  currency: string;
  hosted_invoice_url?: string | null;
  period_start: number;
  period_end: number;
}

export interface StripePaymentMethodLike {
  id: string;
  customer: Ref;
  type: string;
  card?: { brand?: string | null; last4?: string | null; exp_month?: number | null; exp_year?: number | null } | null;
}

export interface StripeCustomerLike {
  id: string;
  metadata?: Record<string, string> | null;
  invoice_settings?: { default_payment_method?: Ref } | null;
}

export interface StripeCheckoutSessionLike {
  id: string;
  mode: string;
  client_reference_id: string | null;
  customer: Ref;
  subscription: Ref;
}

/** Seconds since the epoch → `Date`; null stays null. */
export function fromUnix(seconds: number | null | undefined): Date | null {
  return typeof seconds === 'number' ? new Date(seconds * 1000) : null;
}
