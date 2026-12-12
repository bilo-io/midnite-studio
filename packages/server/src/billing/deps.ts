import type { PlanId } from '@midnite/studio-shared/account';

import { getDb } from '../db/client';
import { planPriceIds, seedPlanPrices } from '../db/plans';
import { getEnv } from '../env';
import { getStripe } from '../lib/stripe';
import { requireTenantAdmin, type IsTenantAdmin } from './authz';
import { makeCancelBilling } from './cancel';
import { createPostgresBillingStore } from './store';
import { stripePort } from './stripe-port';

// The real billing dependencies. All lazy: nothing reads the environment, opens
// the database or builds a Stripe client at import, so `next build` and the
// handler tests (which pass fakes) need no key.

export const billingStore = createPostgresBillingStore(getDb);

export const billingStripe = stripePort(getStripe, () => getEnv('stripe').STRIPE_WEBHOOK_SECRET);

export const isTenantAdmin: IsTenantAdmin = (userId, tenantId) => requireTenantAdmin(getDb(), userId, tenantId);

/** Each price id → its plan, from the environment. */
export function planForPrice(): (priceId: string) => PlanId | null {
  const prices = planPriceIds(getEnv('stripe'));
  return (priceId) => (Object.keys(prices) as PlanId[]).find((plan) => prices[plan] === priceId) ?? null;
}

let seeded: Promise<void> | undefined;

/**
 * Writes the environment's price ids into `plans` once per server instance,
 * on the first checkout rather than at import. A failure is forgotten so the next call retries.
 */
export function ensurePlanPrices(): Promise<void> {
  seeded ??= seedPlanPrices(getDb(), getEnv('stripe')).catch((error: unknown) => {
    seeded = undefined;
    throw error;
  });
  return seeded;
}

/** The plan's Stripe price, after the catalogue has been seeded. */
export async function priceForPlan(planId: PlanId): Promise<string | null> {
  await ensurePlanPrices();
  return planPriceIds(getEnv('stripe'))[planId];
}

/** Where Checkout and the Portal send the user back: the server's own origin (`BETTER_AUTH_URL`). */
export function accountOrigin(): string {
  return new URL(getEnv('auth').BETTER_AUTH_URL).origin;
}

export const cancelBilling = makeCancelBilling({ store: billingStore, stripe: billingStripe });
