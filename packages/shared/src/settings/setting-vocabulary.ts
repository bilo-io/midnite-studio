import {
  COMPANION_SETTING_KEYS,
  companionSettingsVocabulary,
  type CompanionSettingOp,
  type CompanionVocabulary,
  type SettingIntentRegistry,
} from '../companion';
import type { SettingSpec, SettingValueKind } from './setting-spec';

/**
 * Phase 114 Theme D — the registry as the companion's vocabulary.
 *
 * `CompanionVocabulary.settings` is built here from the specs, never written by
 * hand: Phase 109's companion rows first, exactly as `companionSettingsVocabulary`
 * gives them (now with their page, help and value kind), then every other spec
 * that is not `never`. `never` specs go to `pageOnlySettings` instead, so they
 * are known by name only to be refused.
 */

type SettingRow = NonNullable<CompanionVocabulary['settings']>[number];
type PageOnlyRow = NonNullable<CompanionVocabulary['pageOnlySettings']>[number];

const COMPANION_KEY_SET: ReadonlySet<string> = new Set(COMPANION_SETTING_KEYS);

/** A value kind described for the route prompt, the way Phase 109's rows are. */
export function describeSettingKind(value: SettingValueKind): string {
  switch (value.kind) {
    case 'bool':
      return 'true | false, or "op":"toggle"';
    case 'enum': {
      const listed = value.values.map((option) => `${option} (${value.spoken[option] ?? option})`).join(', ');
      return `${listed}${value.nullable ? ', or null for the default' : ''}`;
    }
    case 'number':
      return `${value.min} to ${value.max} in steps of ${value.step}${value.spokenUnit ? ` (${value.spokenUnit})` : ''}, or "op":"step" with a signed step`;
    case 'text':
      return `text up to ${value.max} characters`;
    case 'list':
      return `a list of at least ${value.min}`;
  }
}

function placement(spec: SettingSpec): Pick<SettingRow, 'page' | 'section' | 'help' | 'value'> {
  return {
    page: spec.page,
    ...(spec.section === undefined ? {} : { section: spec.section }),
    help: spec.help,
    // The wire row is mutable; the registry's arrays are not.
    value: spec.value.kind === 'enum' ? { ...spec.value, values: [...spec.value.values], spoken: { ...spec.value.spoken } } : spec.value,
  };
}

/** Every non-`never` spec as a vocabulary row: the companion's own first, unchanged, then the rest in registry order. */
export function settingVocabularyRows(specs: readonly SettingSpec[]): SettingRow[] {
  const byKey = new Map(specs.map((spec) => [spec.key, spec]));
  const companion = companionSettingsVocabulary().map((row) => {
    const spec = byKey.get(row.key);
    return spec === undefined ? row : { ...row, ...placement(spec) };
  });
  const rest = specs
    .filter((spec) => spec.tier !== 'never' && !COMPANION_KEY_SET.has(spec.key) && spec.value.kind !== 'list')
    .map(
      (spec): SettingRow => ({
        key: spec.key,
        label: spec.label,
        aliases: [...spec.aliases],
        values: describeSettingKind(spec.value),
        tier: spec.tier === 'confirm' ? 'confirm' : 'direct',
        example: spec.example ?? '',
        ...placement(spec),
      }),
    );
  return [...companion, ...rest];
}

/**
 * `never` things that are not registry specs at all — a secret, or a switch that lives in main's
 * `mcp.json` — named so that asking for one by voice is refused as page-only rather than sent to
 * the router (Phase 114 Theme D). Keys are names only: nothing stores a value under them.
 */
export const SETTING_PAGE_ONLY_NAMES: readonly PageOnlyRow[] = [
  { key: 'screenLock.passcode', label: 'Passcode', aliases: ['passcode', 'lock screen passcode', 'unlock passcode'], page: 'screenLock' },
  {
    key: 'mcp.allowUi',
    label: 'Let agents steer the UI',
    aliases: ['agent ui control', 'ui control', 'agents steering the ui', 'agent control of the ui'],
    page: 'mcp',
  },
  { key: 'mcp.switches', label: 'MCP switches', aliases: ['mcp', 'mcp server', 'mcp access'], page: 'mcp' },
  { key: 'agent.apiKeys', label: 'API keys', aliases: ['api key', 'api keys', 'agent api key'], page: 'agent' },
  { key: 'accounts.forgeTokens', label: 'Forge accounts', aliases: ['forge token', 'github token', 'access token'], page: 'accounts' },
];

/** Every `never` spec, and the {@link SETTING_PAGE_ONLY_NAMES}, by name — for the page-only refusal. */
export function pageOnlyVocabularyRows(specs: readonly SettingSpec[]): PageOnlyRow[] {
  return [
    ...specs
      .filter((spec) => spec.tier === 'never')
      .map((spec) => ({ key: spec.key, label: spec.label, aliases: [...spec.aliases], page: spec.page })),
    ...SETTING_PAGE_ONLY_NAMES.map((row) => ({ ...row, aliases: [...row.aliases] })),
  ];
}

/** On the spec's step grid from its min, within float noise. */
const onStep = (value: number, min: number, step: number): boolean => {
  if (step <= 0) return true;
  const steps = (value - min) / step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
};

/** Why `value` does not fit `kind`, or `null` — the setter checks again; this keeps a router's guess out of the intent. */
function valueProblem(spec: SettingSpec, value: unknown): string | null {
  const kind = spec.value;
  const bad = `${spec.label} can't be set to that.`;
  if (value === null) return kind.kind !== 'bool' && kind.kind !== 'list' && kind.nullable ? null : bad;
  switch (kind.kind) {
    case 'bool':
      return typeof value === 'boolean' ? null : bad;
    case 'enum':
      return typeof value === 'string' && kind.values.includes(value) ? null : bad;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) && value >= kind.min && value <= kind.max && onStep(value, kind.min, kind.step)
        ? null
        : `${spec.label} takes a number from ${kind.min} to ${kind.max}.`;
    case 'text':
      return typeof value === 'string' && value.length <= kind.max ? null : bad;
    case 'list':
      return `${spec.label} is changed on its page.`;
  }
}

/** The registry's half of `CompanionIntentSchema`'s key and value checks. */
export function settingIntentRegistry(specs: readonly SettingSpec[]): SettingIntentRegistry {
  const byKey = new Map(specs.map((spec) => [spec.key, spec]));
  const intentKeys = new Set(
    specs.filter((spec) => spec.tier !== 'never' && spec.value.kind !== 'list').map((spec) => spec.key),
  );
  const neverKeys = new Set([
    ...specs.filter((spec) => spec.tier === 'never').map((spec) => spec.key),
    ...SETTING_PAGE_ONLY_NAMES.map((row) => row.key),
  ]);
  return {
    isIntentKey: (key) => intentKeys.has(key),
    isNeverKey: (key) => neverKeys.has(key),
    problem: (intent: { key: string; value?: unknown; op?: CompanionSettingOp | undefined }) => {
      const spec = byKey.get(intent.key);
      if (spec === undefined || !intentKeys.has(intent.key)) return `${intent.key} is not a setting the companion may name.`;
      switch (intent.op ?? 'set') {
        case 'set':
          return valueProblem(spec, intent.value);
        case 'toggle':
          return spec.value.kind === 'bool' ? null : `${spec.label} can't be toggled.`;
        case 'step':
          return spec.value.kind === 'number' &&
            typeof intent.value === 'number' &&
            Number.isFinite(intent.value) &&
            intent.value !== 0 &&
            Math.abs(intent.value) <= spec.value.max - spec.value.min
            ? null
            : `${spec.label} can't be stepped by that.`;
        default:
          return `${spec.label} doesn't take "${intent.op}".`;
      }
    },
  };
}
