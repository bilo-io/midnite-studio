import { composeSettingSpecs, SETTING_SPECS, type SettingSpec } from '@midnite/studio-shared';
import { optimizerManifest } from '@midnite/studio-feature-optimizer/renderer';

/**
 * The live settings registry (Phase 114 Theme A): `shared`'s Studio-owned page
 * specs plus each composed feature manifest's `settingSpecs`. Only the
 * optimizer's manifest carries any today — monitor's page has no persisted
 * preference, and the other feature-owned pages keep their specs in `shared`
 * until their keys move out of `ui-store`. `composeSettingSpecs` throws on a
 * duplicate key, so two features describing one setting fails at import.
 *
 * Description only: nothing reads this to write a store yet (Theme B's setter
 * is the first consumer).
 */
export const LIVE_SETTING_SPECS: readonly SettingSpec[] = composeSettingSpecs(
  SETTING_SPECS,
  optimizerManifest.settingSpecs ?? [],
);

const BY_KEY = new Map(LIVE_SETTING_SPECS.map((spec) => [spec.key, spec]));

/** The spec for a key or sub-key path, if the registry has one. */
export function settingSpecFor(key: string): SettingSpec | undefined {
  return BY_KEY.get(key);
}
