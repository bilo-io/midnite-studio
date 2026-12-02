import {
  composeSettingSpecs,
  pageOnlyVocabularyRows,
  parseIntent,
  registerSettingIntentRegistry,
  settingIntentRegistry,
  SETTING_SPECS,
  settingVocabularyRows,
  type CompanionVocabulary,
  type SettingSpec,
} from '@midnite/studio-shared';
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

// The intent schema's key checks over the live registry, so a feature-owned setting the grammar
// offers (the optimizer's) validates here as the shared pages' do. Main keeps `shared`'s own, and its
// route prompt offers only those.
registerSettingIntentRegistry(settingIntentRegistry(LIVE_SETTING_SPECS));

const BY_KEY = new Map(LIVE_SETTING_SPECS.map((spec) => [spec.key, spec]));

/** The spec for a key or sub-key path, if the registry has one. */
export function settingSpecFor(key: string): SettingSpec | undefined {
  return BY_KEY.get(key);
}

/**
 * The "Try: …" phrases under a settings page's title (Phase 114 Theme D): the
 * first `limit` examples of that page's specs the companion may change, in
 * registry order. A `never` spec has no example, so it is never offered.
 */
export function settingTryHints(page: string, limit = 2): string[] {
  const specs = LIVE_SETTING_SPECS.filter((spec) => spec.page === page && spec.tier !== 'never' && spec.example);
  // Examples the grammar itself understands first; the rest still reach the router, which knows every row.
  const heard = (spec: SettingSpec): boolean => {
    const intent = parseIntent(spec.example as string, hintVocabulary());
    return (intent.kind === 'setting' || intent.kind === 'settingRead') && (intent.key === spec.key || (intent.alternatives ?? []).includes(spec.key));
  };
  return [...specs.filter(heard), ...specs.filter((spec) => !heard(spec))]
    .slice(0, limit)
    .map((spec) => spec.example as string);
}

let hintVocabularyCache: CompanionVocabulary | null = null;

/** Just the settings rows — enough for the grammar to say whether it hears an example. */
function hintVocabulary(): CompanionVocabulary {
  hintVocabularyCache ??= {
    views: [],
    settingsPages: [],
    commands: [],
    skills: [],
    repos: [],
    settings: settingVocabularyRows(LIVE_SETTING_SPECS),
    pageOnlySettings: pageOnlyVocabularyRows(LIVE_SETTING_SPECS),
  };
  return hintVocabularyCache;
}
