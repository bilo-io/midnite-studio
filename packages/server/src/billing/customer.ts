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
  const created = await deps.stripe.createCustomer(tenant, `tenant-customer:${tenant.tenantId}`);
  const winner = await deps.store.linkCustomer(tenant.tenantId, created);
  if (winner !== created) await deps.stripe.deleteCustomer(created);
  if (!winner) throw new Error('tenant not found');
  return winner;
}
