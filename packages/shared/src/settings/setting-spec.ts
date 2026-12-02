import type { CompanionAccess } from '../companion';
import { SETTINGS_PAGE_IDS, type SettingsPageId } from '../domain/view';

/**
 * Phase 114 Theme A — one registry for every user setting in the app.
 *
 * Phase 109 gave the companion's own 17 keys a spec table
 * (`COMPANION_SETTING_SPECS`); this file generalises that row shape so every
 * settings page can describe its controls the same way. Theme A is a
 * *description* layer only: nothing here reads or writes a store, and no
 * page, default or persisted shape changes because a spec exists. Theme B's
 * setter is the first thing that acts on these rows.
 *
 * Data only — zod-free and React-free like the rest of `shared`'s registries,
 * so a feature manifest (which imports `shared` and nothing else) can carry
 * its own pages' specs.
 */

/** Who may change a setting without the page — the vocabulary `COMMAND_ACCESS` and Phase 109 already use. */
export type SettingTier = CompanionAccess;

/** Every surface that can ask for a change. Tiers bind `voice`, `mcp` and `palette`; guards bind all four (Theme B). */
export const SETTING_SOURCES = ['voice', 'mcp', 'page', 'palette'] as const;
export type SettingSource = (typeof SETTING_SOURCES)[number];

/**
 * Which store a setting lives in. Both are renderer stores (Decision: renderer-side keys only):
 * `ui` is `useUiStore`; `companion` is the companion slice of it that Phase 109's
 * `broadcast-sync.ts` mirrors across windows.
 */
export type SettingStorage = 'ui' | 'companion';

/** How a number is said aloud — Phase 109's `percent`, plus the units the other pages use. */
export type SettingSpokenUnit = 'percent' | 'px' | 'ms' | 'seconds' | 'minutes' | 'days' | 'count' | 'multiple';

/**
 * What kind of value a setting takes, describing the **stored** value (a
 * millisecond key's range is in milliseconds even when its page shows
 * seconds). A superset of `CompanionSettingValueKind`, so every Phase 109
 * value kind is one of these unchanged.
 */
export type SettingValueKind =
  | { kind: 'bool' }
  | {
      kind: 'enum';
      values: readonly string[];
      /** How each value is said aloud. A value with no entry is said as itself. */
      spoken: Readonly<Record<string, string>>;
      nullable?: true;
    }
  | { kind: 'number'; min: number; max: number; step: number; spokenUnit?: SettingSpokenUnit; nullable?: true }
  | { kind: 'text'; max: number; nullable?: true }
  | { kind: 'list'; min: number };

/**
 * The fields Phase 109's `CompanionSettingSpec` already has. `setting-spec.test.ts`
 * asserts `CompanionSettingSpec` is assignable to this, which is what lets the
 * companion page's file reuse `COMPANION_SETTING_SPECS` without editing a row.
 */
export type SettingSpecCore<K extends string = string, V = unknown> = {
  /** A store key, or a dotted sub-key path (`navVisibility.media`) whose `value` describes the leaf. */
  key: K;
  /** What the page calls it — lifted from the page, not rewritten. */
  label: string;
  /** The words people use for it — the router's vocabulary and the grammar's nouns. */
  aliases: readonly string[];
  value: SettingValueKind;
  /** The strictest tier this key has. */
  tier: SettingTier;
  /** Values that drop this key to `direct`. */
  directValues?: readonly V[];
  /** Pure checks a change must pass beyond its value kind (Phase 109's guard ids, for now). */
  guards?: readonly string[];
  /** One sentence confirming the new value. A method so a one-key spec stays assignable to the wide type. */
  readBack(next: V): string;
  /** A phrase that changes it, for a page's "Try: …" hint; `null` for `never`-tier keys. */
  example: string | null;
};

/**
 * One row of the app-wide settings registry.
 *
 * `page` is `null` only for a `noControl` spec — a preference with no settings
 * page at all (the five orphaned `editor*` keys), which voice can set but
 * nothing can reveal.
 */
export type SettingSpec<K extends string = string, V = unknown> = SettingSpecCore<K, V> & {
  page: SettingsPageId | null;
  /** The `settingsSectionId` slug of the accordion the control sits in, when the page lists one. */
  section?: string;
  /** The page's own help text for the control. */
  help: string;
  /** The value `useUiStore` starts with — a test in `app` holds every row to the live store. */
  default: V;
  storage: SettingStorage;
  /** No control on any page to reveal (a consent record, an orphaned preference). */
  noControl?: true;
};

/**
 * A preference (or a sub-key of one) with a page control but no spec: a map
 * keyed by data, a list edited as a whole, or a leaf too structured to say
 * aloud. Still carries a tier, so the Strict table covers it too.
 */
export type PageOnlySetting = {
  key: string;
  page: SettingsPageId | null;
  section?: string;
  tier: SettingTier;
  reason: string;
};

/** A `PREFERENCE_KEYS` entry the registry deliberately does not describe, and why. */
export type SettingExemption = { key: string; reason: string };

type SettingInput<K extends string, V> = Omit<
  SettingSpec<K, V>,
  'storage' | 'tier' | 'aliases' | 'readBack' | 'example'
> &
  Partial<Pick<SettingSpec<K, V>, 'storage' | 'tier' | 'aliases' | 'readBack' | 'example'>>;

/**
 * Builds a spec with the defaults most rows share: `ui` storage, `direct`
 * tier, no aliases, no example, and a read-back worded from the value kind.
 */
export function defineSetting<const K extends string, V>(input: SettingInput<K, V>): SettingSpec<K, V> {
  const { label, value } = input;
  return {
    storage: 'ui',
    tier: 'direct',
    aliases: [],
    example: null,
    readBack: (next: V) => defaultSettingReadBack(label, value, next),
    ...input,
  };
}

const SPOKEN_UNIT: Record<SettingSpokenUnit, string> = {
  percent: 'percent',
  px: 'pixels',
  ms: 'milliseconds',
  seconds: 'seconds',
  minutes: 'minutes',
  days: 'days',
  count: '',
  multiple: '',
};

/** Says a value the way a read-back would — shared by {@link defaultSettingReadBack} and later read forms. */
export function describeSettingValue(value: SettingValueKind, next: unknown): string {
  if (next === null || next === undefined) return 'not set';
  switch (value.kind) {
    case 'bool':
      return next ? 'on' : 'off';
    case 'enum':
      return value.spoken[String(next)] ?? String(next);
    case 'number': {
      const n = Number(next);
      if (value.spokenUnit === 'percent') return `${Math.round(n * 100)} percent`;
      // Stored milliseconds are said in the unit a person would use.
      if (value.spokenUnit === 'ms' && n >= 1000) {
        return n % 60_000 === 0 ? `${n / 60_000} minutes` : `${n / 1000} seconds`;
      }
      const unit = value.spokenUnit ? SPOKEN_UNIT[value.spokenUnit] : '';
      return unit ? `${n} ${unit}` : String(n);
    }
    case 'text':
      return String(next) === '' ? 'empty' : `"${String(next)}"`;
    case 'list':
      return Array.isArray(next) ? `${next.length} item${next.length === 1 ? '' : 's'}` : 'updated';
  }
}

/** The read-back {@link defineSetting} gives a row that does not write its own. */
export function defaultSettingReadBack(label: string, value: SettingValueKind, next: unknown): string {
  return `${label} is ${describeSettingValue(value, next)}.`;
}

/** Shorthand for an enum whose values are said exactly as the page labels them. */
export function settingEnum(
  spoken: Readonly<Record<string, string>>,
  options: { nullable?: true } = {},
): Extract<SettingValueKind, { kind: 'enum' }> {
  return { kind: 'enum', values: Object.keys(spoken), spoken, ...options };
}

const SETTINGS_PAGE_ID_SET: ReadonlySet<string> = new Set(SETTINGS_PAGE_IDS);

/** The sections a validator checks a spec's `section` against — `frame`'s `SETTINGS_SECTIONS`, injected. */
export type SettingSectionIndex = Readonly<Partial<Record<SettingsPageId, readonly { id: string }[]>>>;

function defaultProblem(value: SettingValueKind, def: unknown): string | null {
  if (def === null) {
    return value.kind !== 'bool' && value.kind !== 'list' && value.nullable ? null : 'default is null but the value is not nullable';
  }
  switch (value.kind) {
    case 'bool':
      return typeof def === 'boolean' ? null : 'default is not a boolean';
    case 'enum':
      return typeof def === 'string' && value.values.includes(def) ? null : `default ${JSON.stringify(def)} is not one of its values`;
    case 'number':
      if (typeof def !== 'number' || !Number.isFinite(def)) return 'default is not a number';
      return def >= value.min && def <= value.max ? null : `default ${def} is outside ${value.min}–${value.max}`;
    case 'text':
      if (typeof def !== 'string') return 'default is not a string';
      return def.length <= value.max ? null : `default is longer than ${value.max}`;
    case 'list':
      if (!Array.isArray(def)) return 'default is not a list';
      return def.length >= value.min ? null : `default has fewer than ${value.min} items`;
  }
}

/**
 * Everything wrong with one spec, as sentences — empty when it is sound.
 * Checks the page id, the section slug (when `sections` is given — `shared`
 * cannot import `frame`, so the caller passes `SETTINGS_SECTIONS`), the value
 * kind's own shape, and that `default` is a value the kind allows.
 */
export function settingSpecProblems(spec: SettingSpec, sections?: SettingSectionIndex): string[] {
  const problems: string[] = [];
  const at = (msg: string) => problems.push(`${spec.key}: ${msg}`);
  if (!spec.key) at('empty key');
  if (!spec.label.trim()) at('empty label');
  if (!spec.help.trim()) at('empty help');
  if (spec.page === null) {
    if (!spec.noControl) at('a spec with no page must be noControl');
  } else if (!SETTINGS_PAGE_ID_SET.has(spec.page)) {
    at(`unknown page "${spec.page}"`);
  }
  if (spec.section !== undefined) {
    if (spec.page === null) at('a section needs a page');
    else if (sections && !(sections[spec.page] ?? []).some((s) => s.id === spec.section)) {
      at(`unknown section "${spec.section}" on page "${spec.page}"`);
    }
  }
  const { value } = spec;
  if (value.kind === 'enum' && value.values.length === 0) at('enum with no values');
  if (value.kind === 'number' && !(value.min <= value.max && value.step > 0)) at('number range is empty or its step is not positive');
  if (spec.tier === 'never' && spec.example !== null) at('a never-tier spec has no example');
  const bad = defaultProblem(value, spec.default);
  if (bad) at(bad);
  return problems;
}

/** {@link settingSpecProblems}, throwing on the first spec that has any. */
export function assertSettingSpec(spec: SettingSpec, sections?: SettingSectionIndex): void {
  const problems = settingSpecProblems(spec, sections);
  if (problems.length > 0) throw new Error(problems.join('; '));
}

/**
 * Joins spec groups into one registry — the shared pages plus each composed
 * feature manifest's `settingSpecs`. Throws on a duplicate key: two rows for
 * one setting would make every lookup by key a guess.
 */
export function composeSettingSpecs(...groups: readonly (readonly SettingSpec[])[]): readonly SettingSpec[] {
  const seen = new Set<string>();
  const out: SettingSpec[] = [];
  for (const group of groups) {
    for (const spec of group) {
      if (seen.has(spec.key)) throw new Error(`duplicate setting spec "${spec.key}"`);
      seen.add(spec.key);
      out.push(spec);
    }
  }
  return out;
}

/** The top-level store key a spec or page-only row describes (`navVisibility.media` → `navVisibility`). */
export const settingParentKey = (key: string): string => key.split('.')[0] ?? key;
