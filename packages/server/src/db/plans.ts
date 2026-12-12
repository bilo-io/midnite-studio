import type { PlanId } from '@midnite/studio-shared/account';

import type { Env } from '../env';
import type { Db } from './client';
import { plans } from './schema';

/**
 * The plan catalogue, as migration 0003 inserts it (`schema.test.ts` keeps the
 * two in step). Price ids are not here: they differ per Stripe account and mode,
 * so they come from the environment at seed time.
 */
export const PLAN_SEED = [
  { id: 'free', name: 'Free', seatBased: false, sort: 0 },
  { id: 'pro', name: 'Pro', seatBased: false, sort: 1 },
  { id: 'team', name: 'Team', seatBased: true, sort: 2 },
] as const satisfies readonly { id: PlanId; name: string; seatBased: boolean; sort: number }[];

/** Each plan's Stripe price id; `free` has none. */
export function planPriceIds(env: Pick<Env<'stripe'>, 'STRIPE_PRICE_PRO_MONTHLY' | 'STRIPE_PRICE_TEAM_MONTHLY'>): Record<PlanId, string | null> {
  return { free: null, pro: env.STRIPE_PRICE_PRO_MONTHLY, team: env.STRIPE_PRICE_TEAM_MONTHLY };
}

/**
 * Upserts the catalogue with the environment's price ids. Idempotent, so it is
 * safe to run after every `db-migrate` against a branch whose Stripe prices changed.
 * No caller yet: Theme E (Stripe) wires it into its setup path.
 */
export async function seedPlanPrices(db: Db, env: Parameters<typeof planPriceIds>[0]): Promise<void> {
  const prices = planPriceIds(env);
  for (const plan of PLAN_SEED) {
    const row = { ...plan, stripePriceId: prices[plan.id] };
    await db
      .insert(plans)
      .values(row)
      .onConflictDoUpdate({
        target: plans.id,
        set: { name: row.name, seatBased: row.seatBased, sort: row.sort, stripePriceId: row.stripePriceId },
      });
  }
}
