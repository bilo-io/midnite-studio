import { ACCOUNTS_PAGE_ONLY, ACCOUNTS_SETTING_SPECS } from './pages/accounts';
import { AGENT_PAGE_ONLY, AGENT_SETTING_SPECS } from './pages/agent';
import { API_CLIENT_SETTING_SPECS } from './pages/api-client';
import { APPEARANCE_SETTING_SPECS } from './pages/appearance';
import { BROWSER_PAGE_ONLY, BROWSER_SETTING_SPECS } from './pages/browser';
import { COMPANION_PAGE_ONLY, COMPANION_PAGE_SETTING_SPECS } from './pages/companion';
import { DIFF_SETTING_SPECS } from './pages/diff';
import { EDITOR_SETTING_SPECS } from './pages/editor';
import { GIT_SAFETY_SETTING_SPECS } from './pages/git-safety';
import { GRAPH_PAGE_ONLY, GRAPH_SETTING_SPECS } from './pages/graph';
import { MEDIA_SETTING_SPECS } from './pages/media';
import { PRIVACY_PAGE_ONLY, PRIVACY_SETTING_SPECS } from './pages/privacy';
import { PROJECTS_PAGE_ONLY, PROJECTS_SETTING_SPECS } from './pages/projects';
import { REVIEWS_SETTING_SPECS } from './pages/reviews';
import { SCREEN_LOCK_SETTING_SPECS } from './pages/screen-lock';
import { SIDEBAR_PAGE_ONLY, SIDEBAR_SETTING_SPECS } from './pages/sidebar';
import { TERMINAL_SETTING_SPECS } from './pages/terminal';
import { UPDATES_SETTING_SPECS } from './pages/updates';
import { WEB_APPS_PAGE_ONLY } from './pages/web-apps';
import { WORKFLOWS_SETTING_SPECS } from './pages/workflows';
import { registerSettingIntentRegistry } from '../companion';
import { composeSettingSpecs, type PageOnlySetting, type SettingExemption, type SettingSpec } from './setting-spec';
import { settingIntentRegistry } from './setting-vocabulary';

export * from './setting-spec';
export * from './setting-grammar';
export * from './setting-vocabulary';
export { COMPANION_PAGE_SETTING_SPECS } from './pages/companion';
export { NAV_VISIBILITY_SETTING_VIEWS } from './pages/sidebar';

/**
 * Every Studio-owned settings page's specs, one file per page under `pages/`
 * (Phase 114 Theme A). Feature-owned pages (the optimizer's `trashSafety` and
 * `optimizer`) ship their specs in their own manifest's `settingSpecs`; the
 * renderer composes the two into the live registry with
 * {@link composeSettingSpecs}, which refuses a duplicate key.
 */
export const SETTING_SPECS: readonly SettingSpec[] = composeSettingSpecs(
  APPEARANCE_SETTING_SPECS,
  PRIVACY_SETTING_SPECS,
  GRAPH_SETTING_SPECS,
  DIFF_SETTING_SPECS,
  SIDEBAR_SETTING_SPECS,
  SCREEN_LOCK_SETTING_SPECS,
  TERMINAL_SETTING_SPECS,
  AGENT_SETTING_SPECS,
  REVIEWS_SETTING_SPECS,
  PROJECTS_SETTING_SPECS,
  WORKFLOWS_SETTING_SPECS,
  MEDIA_SETTING_SPECS,
  GIT_SAFETY_SETTING_SPECS,
  API_CLIENT_SETTING_SPECS,
  COMPANION_PAGE_SETTING_SPECS,
  BROWSER_SETTING_SPECS,
  ACCOUNTS_SETTING_SPECS,
  UPDATES_SETTING_SPECS,
  EDITOR_SETTING_SPECS,
);

/**
 * The keys a voice `setting` intent may name (Phase 114 Theme D): every spec that
 * is not `never` and is not a whole list. Feature-owned specs join through the
 * renderer's live registry, which builds its own vocabulary the same way.
 */
export const SETTING_INTENT_KEYS: readonly string[] = SETTING_SPECS.filter(
  (spec) => spec.tier !== 'never' && spec.value.kind !== 'list',
).map((spec) => spec.key);

// `CompanionIntentSchema` learns the registry's keys here: `companion.ts` cannot import the
// registry, whose companion page imports it.
registerSettingIntentRegistry(settingIntentRegistry(SETTING_SPECS));

/** Preferences (and sub-keys) with a page control but no spec — each says why. */
export const SETTING_PAGE_ONLY: readonly PageOnlySetting[] = [
  ...PRIVACY_PAGE_ONLY,
  ...GRAPH_PAGE_ONLY,
  ...SIDEBAR_PAGE_ONLY,
  ...AGENT_PAGE_ONLY,
  ...PROJECTS_PAGE_ONLY,
  ...COMPANION_PAGE_ONLY,
  ...BROWSER_PAGE_ONLY,
  ...ACCOUNTS_PAGE_ONLY,
  ...WEB_APPS_PAGE_ONLY,
];

/**
 * `PREFERENCE_KEYS` entries the registry deliberately leaves out. Each is a
 * `KNOWN_ORPHANS` entry whose control lives outside Settings (the Loops panel,
 * the Knowledge canvas, the browser pane), so there is no page to place it on.
 */
export const SETTING_EXEMPT: readonly SettingExemption[] = [
  { key: 'browserLayout', reason: "Chosen from the browser pane's own layout control; no settings page (KNOWN_ORPHANS)." },
  { key: 'loopAgents', reason: 'Per-loop agent, picked in the Loops panel; no settings page (KNOWN_ORPHANS).' },
  { key: 'loopChoices', reason: 'Per-loop option choices, set in the Loops panel; no settings page (KNOWN_ORPHANS).' },
  { key: 'loopModels', reason: 'Per-loop model, picked in the Loops panel; no settings page (KNOWN_ORPHANS).' },
  { key: 'loopSchedules', reason: 'Per-loop schedule, set in the Loops panel; no settings page (KNOWN_ORPHANS).' },
  { key: 'loopEnabled', reason: "The Loops panel's own per-loop switch; no settings page (KNOWN_ORPHANS)." },
  { key: 'loopModifierSkills', reason: "loop-composer.tsx's per-option skill field; no settings page (KNOWN_ORPHANS)." },
  { key: 'loopRunOptions', reason: "loop-composer.tsx's Users filter and auto-rotate slider; no settings page (KNOWN_ORPHANS)." },
  { key: 'layoutId', reason: "The Knowledge canvas's own layout pills; no settings page (KNOWN_ORPHANS)." },
  { key: 'knowledgeDetailId', reason: "The Knowledge canvas's own detail-budget pills; no settings page (KNOWN_ORPHANS)." },
];
