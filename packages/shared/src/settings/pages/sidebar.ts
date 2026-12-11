import type { ViewId } from '../../domain/view';
import { defineSetting, settingEnum, type PageOnlySetting, type SettingSpec } from '../setting-spec';

/**
 * The rail views Settings ▸ Sidebar ▸ Sidenav can hide, with the rail's own
 * names — `RAIL_VIEW_IDS` and the page's `VIEW_LABELS` in `app`, which a test
 * there holds this list to.
 */
export const NAV_VISIBILITY_SETTING_VIEWS: readonly (readonly [ViewId, string])[] = [
  ['dashboard', 'Dashboard'],
  ['files', 'Files'],
  ['search', 'Search'],
  ['sessions', 'Sessions'],
  ['optimizer', 'Optimizer'],
  ['monitor', 'Monitor'],
  ['vanguard', 'Guardian'],
  ['vault', 'Vault'],
  ['notes', 'Notes'],
  ['capture', 'Capture'],
  ['knowledge', 'Knowledge'],
  ['agents', 'Agents'],
  ['councils', 'Councils'],
  ['workflows', 'Graphs'],
  ['prompts', 'Prompts'],
  ['chats', 'Chats'],
  ['models', 'Models'],
  ['tasks', 'Tasks'],
  ['graph', 'Timeline'],
  ['actions', 'Actions'],
  ['reviews', 'Reviews'],
  ['history', 'History'],
  ['git-host', 'Self-Hosted'],
  ['tests', 'Tests'],
  ['database', 'Database'],
  ['apiClient', 'API Client'],
  ['media', 'Media'],
  ['books', 'Books'],
  ['startup', 'Startup'],
  ['assets', 'Assets'],
  ['environments', 'Environments'],
  ['game-engine', 'Game Engine'],
  ['science', 'Science'],
  ['health', 'Health'],
  ['browser', 'Browser'],
];

/**
 * `navVisibility.<view>` — one sub-key spec per rail view (Decision 4: named
 * sub-keys, never a generic path). The map is sparse: an absent view is shown,
 * so each leaf's default is `true`.
 */
const navVisibilitySpecs: readonly SettingSpec[] = NAV_VISIBILITY_SETTING_VIEWS.map(([view, name]) =>
  defineSetting({
    key: `navVisibility.${view}`,
    label: `Show ${name} in the sidenav`,
    aliases: [`${name.toLowerCase()} in the rail`, `${name.toLowerCase()} in the sidenav`],
    help: 'Show or hide each view in the left rail. Hidden views are not reachable from their keyboard shortcuts either. Settings stays in the rail footer.',
    page: 'sidebar',
    section: 'sidenav',
    value: { kind: 'bool' },
    default: true,
    readBack: (next: boolean) => `${name} is ${next ? 'back in' : 'hidden from'} the rail.`,
    example: `hide ${name} from the rail`,
  }),
);

/** Settings ▸ Sidebar. */
export const SIDEBAR_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'navMode',
    label: 'Side navigation',
    aliases: ['side navigation', 'sidenav mode', 'nav mode'],
    help: 'Lock the nav open or closed, or let it stay collapsed and expand on hover.',
    page: 'sidebar',
    section: 'navigation',
    value: settingEnum({ auto: 'Auto', expanded: 'Locked open', collapsed: 'Locked closed' }),
    default: 'auto',
    example: 'lock the side navigation open',
  }),
  ...navVisibilitySpecs,
  defineSetting({
    key: 'autoFetchEnabled',
    label: 'Automatically fetch every listed repository',
    aliases: ['auto fetch', 'automatic fetch'],
    help: 'Runs in the background, in main — once for the whole app regardless of how many windows are open — paused while no window is visible or the machine is idle/locked (Phase 84 Theme B).',
    page: 'sidebar',
    section: 'repository-sync',
    value: { kind: 'bool' },
    default: true,
    example: 'turn auto fetch off',
  }),
  defineSetting({
    key: 'autoFetchIntervalMs',
    label: 'Auto fetch interval',
    aliases: ['fetch interval', 'auto fetch interval'],
    help: 'Fetch all listed repositories automatically. Range is 10s to 10m.',
    page: 'sidebar',
    section: 'repository-sync',
    value: { kind: 'number', min: 10_000, max: 600_000, step: 1_000, spokenUnit: 'ms' },
    default: 60_000,
    example: 'set the auto fetch interval to two minutes',
  }),
];

export const SIDEBAR_PAGE_ONLY: readonly PageOnlySetting[] = [
  {
    key: 'sectionFilters',
    page: 'sidebar',
    section: 'view-filters',
    tier: 'direct',
    reason: 'A per-view map of filter choices, set one view at a time from the panel\'s own filter button.',
  },
];
