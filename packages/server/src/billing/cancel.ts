import type { BillingStore } from './store';
import type { StripePort } from './stripe-port';

/**
 * `DELETE /api/v1/me`'s billing step: cancel each tenant's live subscription and
 * delete its Stripe customer (which also takes the saved cards with it) before
 * the tenants are deleted. A tenant that never reached Stripe costs no Stripe
 * call — so account deletion works on a deploy with no Stripe keys at all.
 */
export function makeCancelBilling(deps: { store: BillingStore; stripe: Pick<StripePort, 'cancelSubscription' | 'deleteCustomer'> }) {
  return async (tenantIds: readonly string[]): Promise<void> => {
    for (const row of await deps.store.billingFor(tenantIds)) {
      if (row.subscriptionId) await deps.stripe.cancelSubscription(row.subscriptionId);
      if (row.customerId) await deps.stripe.deleteCustomer(row.customerId);
    }
  };
}
