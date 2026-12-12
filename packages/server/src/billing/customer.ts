import type { BillingStore } from './store';
import type { StripePort } from './stripe-port';

/**
 * The tenant's Stripe customer id, creating the customer on first need.
 *
 * Never two customers for one tenant: the create carries an idempotency key per
 * tenant (Stripe answers a concurrent or repeated create with the same customer),
 * and the store sets the id only while the column is still null. Should a
 * different customer win anyway, ours is deleted and theirs is used.
 */
export async function ensureStripeCustomer(
  deps: { store: Pick<BillingStore, 'customerForTenant' | 'linkCustomer'>; stripe: Pick<StripePort, 'createCustomer' | 'deleteCustomer'> },
  tenant: { tenantId: string; email: string; name: string | null },
): Promise<string> {
  const existing = await deps.store.customerForTenant(tenant.tenantId);
  if (existing) return existing;
  let created: string;
  try {
    created = await deps.stripe.createCustomer(tenant, `tenant-customer:${tenant.tenantId}`);
  } catch (error) {
    // A concurrent create under the same key (409 `idempotency_key_in_use`), or a
    // key reused with another admin's email: whoever won has linked by now.
    const winner = await deps.store.customerForTenant(tenant.tenantId);
    if (winner) return winner;
    throw error;
  }
  const winner = await deps.store.linkCustomer(tenant.tenantId, created);
  if (winner !== created) await deps.stripe.deleteCustomer(created);
  if (!winner) throw new Error('tenant not found');
  return winner;
}
