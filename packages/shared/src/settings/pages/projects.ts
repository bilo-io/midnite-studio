import { defineSetting, type PageOnlySetting, type SettingSpec } from '../setting-spec';

/** Settings ▸ Projects. Launch-and-run and Auto-mate widen what an agent may do unasked, so they are `never` (Strict). */
export const PROJECTS_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'launchAndRunEnabled',
    label: 'Allow launch-and-run from a card',
    aliases: ['launch and run'],
    help: "Reveals a second button beside Start on a card's composer, beside the existing type-but-don't-send default. Pressing it still shows a confirm dialog with the exact composed command first — this setting only removes the extra step of reaching the button, not the look-before-you-leap.",
    page: 'projects',
    section: 'launch-and-run',
    value: { kind: 'bool' },
    default: false,
    tier: 'never',
  }),
  defineSetting({
    key: 'blockedByFieldName',
    label: 'Blocked-by field name',
    aliases: ['blocked by field'],
    help: 'The dependency graph (Phase 75) reads three sources for what blocks what: GitHub’s own blocked-by relation, an issue description it can parse, and a project field with this name (case-insensitive), checked for every item regardless of type. Clear it to disable the field layer entirely — the other two still run.',
    page: 'projects',
    section: 'dependency-graph',
    value: { kind: 'text', max: 200 },
    default: 'Blocked by',
    example: null,
  }),
];

export const PROJECTS_PAGE_ONLY: readonly PageOnlySetting[] = [
  {
    key: 'automateEnabledByProject',
    page: 'projects',
    section: 'auto-mate',
    tier: 'never',
    reason: "Auto-mate's per-project on/off switch — lets agents start cards unasked, so page-only (Strict).",
  },
  {
    key: 'automateCapByProject',
    page: 'projects',
    section: 'auto-mate',
    tier: 'never',
    reason: "Auto-mate's per-project concurrency cap — how many agents it may start at once (Strict).",
  },
  {
    key: 'columnSkillByProject',
    page: 'projects',
    section: 'column-skill',
    tier: 'direct',
    reason: 'A per-project column → skill map, keyed by board column names.',
  },
];
