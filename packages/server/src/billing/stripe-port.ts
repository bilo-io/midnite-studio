import type Stripe from 'stripe';

import type { StripeEventLike, StripeSubscriptionLike } from './stripe-objects';

// The Stripe calls billing makes, as a port: handlers take one, so tests pass a
// fake and no test needs a key or the network. `stripePort` adapts the SDK.

export interface CheckoutInput {
  customerId: string;
  tenantId: string;
  priceId: string;
  quantity: number;
  successUrl: string;
  cancelUrl: string;
}

export interface StripePort {
  createCustomer(input: { tenantId: string; email: string; name: string | null }, idempotencyKey: string): Promise<string>;
  deleteCustomer(customerId: string): Promise<void>;
  cancelSubscription(subscriptionId: string): Promise<void>;
  /** The Checkout session's URL. */
  createCheckoutSession(input: CheckoutInput): Promise<string>;
  /** The Customer Portal session's URL. */
  createPortalSession(input: { customerId: string; returnUrl: string }): Promise<string>;
  /** Stripe's current state of the subscription (the webhook applies this, not the event's snapshot). */
  retrieveSubscription(subscriptionId: string): Promise<StripeSubscriptionLike>;
  /** The customer's default payment method id (`invoice_settings.default_payment_method`), or null. */
  retrieveDefaultPaymentMethod(customerId: string): Promise<string | null>;
  /** Verifies the `Stripe-Signature` header over the raw body; rejects when it does not match. */
  constructEvent(rawBody: string, signature: string): Promise<StripeEventLike>;
}

/** Stripe's "no such object" — treated as already gone by the delete paths. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'resource_missing';
}

export function stripePort(stripe: () => Stripe, webhookSecret: () => string): StripePort {
  return {
    async createCustomer({ tenantId, email, name }, idempotencyKey) {
      // Params carry only what is stable per tenant attempt, so a retry under the same key sends the same
      // body (Stripe refuses a reused key with different params). The name is set by the Portal later.
      void name;
      const customer = await stripe().customers.create({ email, metadata: { tenantId } }, { idempotencyKey });
      return customer.id;
    },

    async deleteCustomer(customerId) {
      try {
        await stripe().customers.del(customerId);
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    },

    async cancelSubscription(subscriptionId) {
      try {
        await stripe().subscriptions.cancel(subscriptionId);
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    },

    async createCheckoutSession(input) {
      const session = await stripe().checkout.sessions.create({
        mode: 'subscription',
        customer: input.customerId,
        client_reference_id: input.tenantId,
        line_items: [{ price: input.priceId, quantity: input.quantity }],
        subscription_data: { metadata: { tenantId: input.tenantId } },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
      });
      if (!session.url) throw new Error('checkout session has no url');
      return session.url;
    },

    async createPortalSession({ customerId, returnUrl }) {
      const session = await stripe().billingPortal.sessions.create({ customer: customerId, return_url: returnUrl });
      return session.url;
    },

    async retrieveSubscription(subscriptionId) {
      return (await stripe().subscriptions.retrieve(subscriptionId)) as unknown as StripeSubscriptionLike;
    },

    async retrieveDefaultPaymentMethod(customerId) {
      const customer = await stripe().customers.retrieve(customerId);
      if (customer.deleted) return null;
      const ref = customer.invoice_settings?.default_payment_method;
      return typeof ref === 'string' ? ref : (ref?.id ?? null);
    },

    async constructEvent(rawBody, signature) {
      return (await stripe().webhooks.constructEventAsync(rawBody, signature, webhookSecret())) as unknown as StripeEventLike;
    },
  };
}
