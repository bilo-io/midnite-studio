import type { Entitlements, PlanId } from './account';
import type { RemoteConfig, Tier } from './remote-config';

/**
 * Phase 157 Theme B — Plan tier ordering and pure access resolution.
 *
 * Remote config narrows or widens what the local defaults already say; it never
 * ships code. Unknown keys fail-open (`{ state: 'open' }`) so an older app
 * never locks itself out of a surface whose flag it does not know about.
 */
export const TIER_RANK: Readonly<Record<PlanId, number>> = {
  free: 0,
  pro: 1,
  team: 2,
} as const;

export type AccessResult =
  | { state: 'hidden' }
  | { state: 'locked'; minTier: Tier }
  | { state: 'open' };

export type AccessEntitlements = Pick<Entitlements, 'planId' | 'status'>;

/**
 * Resolve whether a user may see or use a remotely gated surface (`app:<id>`,
 * `module:<id>`, `feature:<id>`, or `auth.required`).
 */
export function resolveAccess(
  key: string,
  config: Pick<RemoteConfig, 'flags'>,
  entitlements: AccessEntitlements,
): AccessResult {
  if (!Object.hasOwn(config.flags, key)) {
    return { state: 'open' };
  }
  const flag = config.flags[key]!;
  if (!flag.enabled) {
    return { state: 'hidden' };
  }
  if (flag.minTier === 'free') {
    return { state: 'open' };
  }
  const active = entitlements.status === 'active' || entitlements.status === 'trialing';
  if (!active || TIER_RANK[entitlements.planId] < TIER_RANK[flag.minTier]) {
    return { state: 'locked', minTier: flag.minTier };
  }
  return { state: 'open' };
}
