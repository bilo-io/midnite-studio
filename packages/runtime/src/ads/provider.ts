import {
  pickCreative,
  type AdCadence,
  type AdCreative,
  type Entitlements,
} from '@midnite/studio-shared';

/**
 * Phase 157 Theme E — AdProvider seam.
 *
 * House ads only for alpha: third-party ad networks (such as Google AdSense or
 * AdMob) are NOT wired here because their program policies do not permit
 * desktop-application placements. Adding any external network later requires its
 * own phase and policy review behind this interface.
 */

export interface AdProviderContext {
  entitlements: Entitlements;
  now: number;
  rng?: () => number;
}

export interface AdProvider {
  readonly id: string;
  next(context: AdProviderContext): Promise<AdCreative | null>;
}

/**
 * Built-in house-ad provider backed by the remote config's `ads` cadence.
 * Accepts either a static {@link AdCadence} or a getter returning the current config.
 */
export function houseAdProvider(config: AdCadence | (() => AdCadence)): AdProvider {
  const getCadence = typeof config === 'function' ? config : () => config;
  return {
    id: 'house',
    async next(context) {
      const cadence = getCadence();
      if (!cadence.enabled) return null;
      return pickCreative(cadence.creatives, context.rng);
    },
  };
}
