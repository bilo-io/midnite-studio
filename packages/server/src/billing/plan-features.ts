import type { PlanId } from '@midnite/studio-shared/account';

/**
 * What each plan unlocks, as the feature ids `GET /api/v1/me/entitlements`
 * answers with. A server constant for the alpha: Phase 157 replaces it with its
 * remote table, and nothing in an app may hard-code a plan name in its place.
 */
export const PLAN_FEATURES: Readonly<Record<PlanId, readonly string[]>> = Object.freeze({
  free: [],
  pro: ['pro'],
  team: ['pro', 'team'],
});
