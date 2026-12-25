import type { IconComponent } from '@midnite/studio-frame';
import {
  LuArrowLeftRight,
  LuAudioLines,
  LuBookOpen,
  LuCalculator,
  LuChartColumn,
  LuFileText,
  LuImage,
  LuLayoutDashboard,
  LuLibrary,
  LuListTree,
  LuVideo,
} from 'react-icons/lu';

import { MEDIA_TABS, STARTUP_TABS, isStartupTab, type MediaTab, type StartupTab } from '@midnite/studio-shared';
import type { LedgerTab } from '@midnite/studio-feature-ledger/renderer';
import { monitorManifest } from '@midnite/studio-feature-monitor/renderer';
import { optimizerManifest } from '@midnite/studio-feature-optimizer/renderer';
import { vaultManifest } from '@midnite/studio-feature-vault/renderer';
import { captureManifest } from '@midnite/studio-feature-capture/renderer';
import { vanguardManifest } from '@midnite/studio-feature-vanguard/renderer';
import { HEALTH_NAV_GROUP } from '@midnite/studio-module-health/renderer';
import { SCIENCE_NAV_GROUP } from '@midnite/studio-module-science/renderer';
import { STARTUP_NAV_GROUP } from '@midnite/studio-module-startup/renderer';

import type { HealthTab } from '../features/health/health-ui-store';
import type { ScienceTab } from '../features/science/science-ui-store';
import { pathForView, viewForPath, type ViewId } from '../store/ui-store';
import { VIEW_ICON } from './nav-icons';

/**
 * The rail's destinations as data — the one source both the sidenav
 * (`app.tsx`) and Settings ▸ Sidebar read, so the groups, their order, each
 * item's label, glyph and one-line description cannot drift between the two.
 * `description` is required: a new rail item does not compile without one.
 *
 * The rail reads as the suite's apps: a collapsible **Core** group (Dashboard)
 * above a separator, then one accordion per app category — Workspace,
 * Mind, Agents, Git, Coder, Media, Money, Startup, GameDev — whose order the
 * user can drag (`navGroupOrder` in the UI store; Core stays first).
 */
export type RailNavItem = {
  view: ViewId;
  label: string;
  icon: IconComponent;
  description: string;
  /**
   * Set on the rows of a tabbed view (and the four fields below): Documents, Images and the rest are tabs of
   * the one `media` view, so each row opens that view on its tab and has its own switch in Settings ▸ Sidebar
   * (`NAV_VIEW_TABS` in `shared`).
   */
  mediaTab?: MediaTab;
  booksTab?: LedgerTab;
  startupTab?: StartupTab;
  scienceTab?: ScienceTab;
  healthTab?: HealthTab;
};

/** The tab a row of a tabbed view opens; `undefined` for a row that is a whole view. */
export function railItemTab(item: RailNavItem): string | undefined {
  return item.mediaTab ?? item.booksTab ?? item.startupTab ?? item.scienceTab ?? item.healthTab;
}

/** The Core group's key — not reorderable: it always heads the rail, above the separator. */
export const CORE_GROUP_KEY = 'core';

export const CORE_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'dashboard',
    label: 'Dashboard',
    icon: VIEW_ICON.dashboard,
    description: "The repository's front page: activity, checks and what needs attention",
  },
];

export const WORKSPACE_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'files',
    label: 'Explorer',
    icon: VIEW_ICON.files,
    description: 'Browse the checked-out tree and preview files',
  },
  {
    view: 'search',
    label: 'Search',
    icon: VIEW_ICON.search,
    description: 'Search commits by message, author or pickaxe',
  },
  {
    view: 'sessions',
    label: 'Sessions',
    icon: VIEW_ICON.sessions,
    description: 'Every terminal and agent session, live and finished',
  },
  // Label and description come from each feature's manifest (Phase 113); the glyph stays here, because it is a component.
  { ...optimizerManifest.views[0].rail, view: 'optimizer', icon: VIEW_ICON.optimizer },
  { ...monitorManifest.views[0].rail, view: 'monitor', icon: VIEW_ICON.monitor },
  // The Vanguard view's rail label is "Guardian".
  { ...vanguardManifest.views[0].rail, view: 'vanguard', icon: VIEW_ICON.vanguard },
  { ...vaultManifest.views[0].rail, view: 'vault', icon: VIEW_ICON.vault },
];

export const MIND_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'notes',
    label: 'Notes',
    icon: VIEW_ICON.notes,
    description: 'Markdown notes, kept per repository or globally',
  },
  { ...captureManifest.views[0].rail, view: 'capture', icon: VIEW_ICON.capture },
  {
    view: 'knowledge',
    label: 'Knowledge',
    icon: VIEW_ICON.knowledge,
    description: "Explore the repository's knowledge graph of code and concepts",
  },
];

/** Every view here is a detachable page role (`agents-detachable.test.ts`). Chats and Models trail the requested four. */
export const AGENT_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'agents',
    label: 'Agents',
    icon: VIEW_ICON.agents,
    description: 'Build and manage your own agents',
  },
  {
    view: 'councils',
    label: 'Councils',
    icon: VIEW_ICON.councils,
    description: 'Agent councils that debate a question',
  },
  {
    view: 'workflows',
    label: 'Graphs',
    icon: VIEW_ICON.workflows,
    description: 'Build and run node-based automations',
  },
  {
    view: 'prompts',
    label: 'Prompts',
    icon: VIEW_ICON.prompts,
    description: 'Author prompt templates and preview them with live values and repo context',
  },
  {
    view: 'chats',
    label: 'Chats',
    icon: VIEW_ICON.chats,
    description: 'Talk to your agents, and review the changes they propose before they land',
  },
  {
    view: 'models',
    label: 'Models',
    icon: VIEW_ICON.models,
    description: 'Install, discover and run local and cloud models',
  },
];

/** The modules "Midnyte Git" the app will ship. */
export const GIT_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'tasks',
    label: 'Tasks',
    icon: VIEW_ICON.tasks,
    description: 'Issues and projects from the forge, as a table or board',
  },
  {
    view: 'graph',
    label: 'Timeline',
    icon: VIEW_ICON.graph,
    description: 'Commit timeline, branches and worktrees',
  },
  {
    view: 'actions',
    label: 'Actions',
    icon: VIEW_ICON.actions,
    description: 'CI workflow runs and their logs',
  },
  {
    view: 'reviews',
    label: 'Reviews',
    icon: VIEW_ICON.reviews,
    description: 'Pull requests you opened, are asked to review, or all open',
  },
  {
    view: 'history',
    label: 'History',
    icon: VIEW_ICON.history,
    description: "The reflog and this app's own journal of git writes",
  },
  {
    view: 'git-host',
    label: 'Self-Hosted',
    icon: VIEW_ICON['git-host'],
    description: 'Mirrors of your repos, and the local forge, runners and storage behind them',
  },
];

export const CODER_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'tests',
    label: 'Tests',
    icon: VIEW_ICON.tests,
    description: 'Discover test suites by package and run them',
  },
  {
    view: 'database',
    label: 'Database',
    icon: VIEW_ICON.database,
    description: 'Connections, schema tree and a query editor with results',
  },
  {
    view: 'apiClient',
    label: 'API Client',
    icon: VIEW_ICON.apiClient,
    description: 'Send requests from collections stored in the repository',
  },
];

/** Library at the top, followed by Documents, Images, Audio and Video. */
export const MEDIA_NAV_ITEMS: RailNavItem[] = [
  { view: 'media', mediaTab: 'library', label: 'Library', icon: LuLibrary, description: 'Saved and generated media library' },
  { view: 'media', mediaTab: 'doc', label: 'Documents', icon: LuFileText, description: 'Markdown documents in the Media page' },
  { view: 'media', mediaTab: 'image', label: 'Images', icon: LuImage, description: 'Generate and organise images' },
  { view: 'media', mediaTab: 'audio', label: 'Audio', icon: LuAudioLines, description: 'Music, loops and soundtracks' },
  { view: 'media', mediaTab: 'video', label: 'Video', icon: LuVideo, description: 'Edit and render video projects' },
];

export const MONEY_NAV_ITEMS: RailNavItem[] = [
  { view: 'books', booksTab: 'overview', label: 'Overview', icon: LuLayoutDashboard, description: 'Books summary: balances, profit and recent entries' },
  { view: 'books', booksTab: 'journal', label: 'Journal', icon: LuBookOpen, description: 'Double-entry journal entries and ledger postings' },
  { view: 'books', booksTab: 'accounts', label: 'Accounts', icon: LuListTree, description: 'Chart of accounts and category balances' },
  { view: 'books', booksTab: 'reports', label: 'Reports', icon: LuChartColumn, description: 'Income statement and balance sheet reports' },
  { view: 'books', booksTab: 'tax', label: 'Tax', icon: LuCalculator, description: 'Estimated tax liability and deductions' },
  { view: 'books', booksTab: 'import', label: 'Import', icon: LuArrowLeftRight, description: 'Import bank CSV transactions into your books' },
];

const STARTUP_DESCRIPTIONS: Record<StartupTab, string> = {
  projections: 'Forecast revenue, costs and cash',
  overview: 'Your company at a glance',
  roadmap: 'Milestones and what ships when',
  runway: 'How long the money lasts',
  updates: 'Investor updates',
  invoices: 'Invoices you have sent and what is owed',
  vendors: 'Vendors, contracts and renewals',
};

export const STARTUP_NAV_ITEMS: RailNavItem[] = STARTUP_TABS.map((tab) => {
  const row = STARTUP_NAV_GROUP.views.find((v) => v.id === `startup.${tab}`);
  return {
    view: 'startup' as const,
    startupTab: tab,
    label: row?.label ?? tab,
    icon: row?.icon ?? VIEW_ICON.startup,
    description: STARTUP_DESCRIPTIONS[tab],
  };
});

/**
 * GameDev, its own accordion: Assets (Subjects, Animations), Environments (Terrains, Maps) and Game Engine.
 */
export const GAMEDEV_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'assets',
    label: 'Assets',
    icon: VIEW_ICON.assets,
    description: '2D sprites, 3D models and animations for your games',
  },
  {
    view: 'environments',
    label: 'Environments',
    icon: VIEW_ICON.environments,
    description: 'Terrains and maps for your games',
  },
  {
    view: 'game-engine',
    label: 'Game Engine',
    icon: VIEW_ICON['game-engine'],
    description: 'Your games: their levels, the level editor and a live preview',
  },
];

const SCIENCE_DESCRIPTIONS: Record<ScienceTab, string> = {
  notebooks: 'Notebooks for maths, physics, chemistry and biology',
  templates: 'Starting points for a new notebook',
  reference: 'Constants, formulae and the periodic table',
};

export const SCIENCE_NAV_ITEMS: RailNavItem[] = SCIENCE_NAV_GROUP.views.map((v) => ({
  view: 'science' as const,
  scienceTab: v.id as ScienceTab,
  label: v.label,
  icon: v.icon,
  description: SCIENCE_DESCRIPTIONS[v.id as ScienceTab],
}));

const HEALTH_DESCRIPTIONS: Record<HealthTab, string> = {
  today: "Today's numbers and what is planned",
  biometrics: 'Weight and body measurements',
  nutrition: 'Meals and macros',
  workouts: 'Training plans and sessions',
  progress: 'Trends over time',
};

export const HEALTH_NAV_ITEMS: RailNavItem[] = HEALTH_NAV_GROUP.views.map((v) => ({
  view: 'health' as const,
  healthTab: v.id as HealthTab,
  label: v.label,
  icon: v.icon,
  description: HEALTH_DESCRIPTIONS[v.id as HealthTab],
}));

export const RAIL_GROUP_KEYS = [
  'workspace',
  'mind',
  'agents',
  'git',
  'coder',
  'media',
  'money',
  'startup',
  'gamedev',
  'science',
  'health',
] as const;
export type RailGroupKey = (typeof RAIL_GROUP_KEYS)[number];

export type RailGroup = { key: RailGroupKey; title: string; items: RailNavItem[] };

/** The category groups in their DEFAULT order. Keys match `collapsedNavSections` and `navGroupOrder`. */
export const RAIL_GROUPS: readonly RailGroup[] = [
  { key: 'workspace', title: 'Workspace', items: WORKSPACE_NAV_ITEMS },
  { key: 'mind', title: 'Mind', items: MIND_NAV_ITEMS },
  { key: 'agents', title: 'Agents', items: AGENT_NAV_ITEMS },
  { key: 'git', title: 'Git', items: GIT_NAV_ITEMS },
  { key: 'coder', title: 'Coder', items: CODER_NAV_ITEMS },
  { key: 'media', title: 'Media', items: MEDIA_NAV_ITEMS },
  { key: 'money', title: 'Money', items: MONEY_NAV_ITEMS },
  { key: 'startup', title: 'Startup', items: STARTUP_NAV_ITEMS },
  { key: 'gamedev', title: 'GameDev', items: GAMEDEV_NAV_ITEMS },
  { key: 'science', title: 'Science', items: SCIENCE_NAV_ITEMS },
  { key: 'health', title: 'Health', items: HEALTH_NAV_ITEMS },
];

export const DEFAULT_RAIL_GROUP_ORDER: readonly RailGroupKey[] = RAIL_GROUP_KEYS;

export function isRailGroupKey(key: unknown): key is RailGroupKey {
  return typeof key === 'string' && (RAIL_GROUP_KEYS as readonly string[]).includes(key);
}

/**
 * A persisted order made whole: known keys in the stored order (duplicates and
 * unknown ids dropped), then any group the stored order does not name, in
 * default order — so a group added in a later release appears rather than
 * vanishing, and a hand-edited blob cannot break the rail.
 */
export function normalizeRailGroupOrder(order: unknown): RailGroupKey[] {
  const seen = new Set<RailGroupKey>();
  if (Array.isArray(order)) {
    for (const key of order) if (isRailGroupKey(key)) seen.add(key);
  }
  for (const key of DEFAULT_RAIL_GROUP_ORDER) seen.add(key);
  return [...seen];
}

/** The groups in the user's order. */
export function orderRailGroups(order: unknown): RailGroup[] {
  const byKey = new Map(RAIL_GROUPS.map((group) => [group.key, group]));
  return normalizeRailGroupOrder(order).map((key) => byKey.get(key)!);
}

/**
 * The rail's sections in the user's order, without the groups that have nothing to show: `shown` maps a group's
 * rows to the ones on screen. An empty group keeps its place in the stored order and returns with its first row.
 */
export function railSections<T>(
  order: unknown,
  shown: (items: RailNavItem[]) => T[],
): { key: RailGroupKey; title: string; items: T[] }[] {
  return orderRailGroups(order)
    .map((group) => ({ key: group.key, title: group.title, items: shown(group.items) }))
    .filter((section) => section.items.length > 0);
}

/** `key` moved to `toIndex` (clamped) in the normalised order; an unknown key leaves the order as it was. */
export function moveRailGroup(order: unknown, key: string, toIndex: number): RailGroupKey[] {
  const next = normalizeRailGroupOrder(order);
  const from = next.indexOf(key as RailGroupKey);
  if (from === -1) return next;
  next.splice(from, 1);
  const to = Math.max(0, Math.min(next.length, Math.trunc(toIndex)));
  next.splice(to, 0, key as RailGroupKey);
  return next;
}

const BOOKS_TAB_SET = new Set<string>(['overview', 'journal', 'accounts', 'reports', 'tax', 'import']);
const SCIENCE_TAB_SET = new Set<string>(['notebooks', 'templates', 'reference']);
const HEALTH_TAB_SET = new Set<string>(['today', 'biometrics', 'nutrition', 'workouts', 'progress']);

/** The route a rail row links to — `/<view>/<tab>` for tabbed rows, the view's own path otherwise. */
export function railItemHref(item: RailNavItem): string {
  if (item.mediaTab !== undefined) return `${pathForView('media')}/${item.mediaTab}`;
  if (item.booksTab !== undefined) return `${pathForView('books')}/${item.booksTab}`;
  if (item.startupTab !== undefined) return `${pathForView('startup')}/${item.startupTab}`;
  if (item.scienceTab !== undefined) return `${pathForView('science')}/${item.scienceTab}`;
  if (item.healthTab !== undefined) return `${pathForView('health')}/${item.healthTab}`;
  return pathForView(item.view);
}

export type RailTarget = {
  view: ViewId;
  mediaTab?: MediaTab;
  booksTab?: LedgerTab;
  startupTab?: StartupTab;
  scienceTab?: ScienceTab;
  healthTab?: HealthTab;
};

/** The inverse of {@link railItemHref}. */
export function railTargetForPath(path: string): RailTarget {
  const mediaPrefix = `${pathForView('media')}/`;
  if (path.startsWith(mediaPrefix)) {
    const tab = path.slice(mediaPrefix.length);
    if ((MEDIA_TABS as readonly string[]).includes(tab)) return { view: 'media', mediaTab: tab as MediaTab };
  }
  const booksPrefix = `${pathForView('books')}/`;
  if (path.startsWith(booksPrefix)) {
    const tab = path.slice(booksPrefix.length);
    if (BOOKS_TAB_SET.has(tab)) return { view: 'books', booksTab: tab as LedgerTab };
  }
  const startupPrefix = `${pathForView('startup')}/`;
  if (path.startsWith(startupPrefix)) {
    const tab = path.slice(startupPrefix.length);
    if (isStartupTab(tab)) return { view: 'startup', startupTab: tab };
  }
  const sciencePrefix = `${pathForView('science')}/`;
  if (path.startsWith(sciencePrefix)) {
    const tab = path.slice(sciencePrefix.length);
    if (SCIENCE_TAB_SET.has(tab)) return { view: 'science', scienceTab: tab as ScienceTab };
  }
  const healthPrefix = `${pathForView('health')}/`;
  if (path.startsWith(healthPrefix)) {
    const tab = path.slice(healthPrefix.length);
    if (HEALTH_TAB_SET.has(tab)) return { view: 'health', healthTab: tab as HealthTab };
  }
  return { view: viewForPath(path) };
}

/** The shell's `activePath`: on a tabbed view it names the active tab, so exactly that row lights up. */
export function railActivePath(
  activeView: ViewId,
  mediaTab: MediaTab,
  tabs?: {
    booksTab?: LedgerTab;
    startupTab?: StartupTab;
    scienceTab?: ScienceTab;
    healthTab?: HealthTab;
  },
): string {
  if (activeView === 'media') return `${pathForView('media')}/${mediaTab}`;
  if (activeView === 'books' && tabs?.booksTab) return `${pathForView('books')}/${tabs.booksTab}`;
  if (activeView === 'startup' && tabs?.startupTab) return `${pathForView('startup')}/${tabs.startupTab}`;
  if (activeView === 'science' && tabs?.scienceTab) return `${pathForView('science')}/${tabs.scienceTab}`;
  if (activeView === 'health' && tabs?.healthTab) return `${pathForView('health')}/${tabs.healthTab}`;
  return pathForView(activeView);
}

/** Every rail row, Core first, in DEFAULT group order. */
export const ALL_RAIL_ITEMS: readonly RailNavItem[] = [...CORE_NAV_ITEMS, ...RAIL_GROUPS.flatMap((g) => g.items)];

/** A view's name for places that name a whole view (error cards, Settings). */
export function railViewLabel(view: ViewId): string | undefined {
  if (view === 'media') return 'Media';
  if (view === 'books') return 'Books';
  if (view === 'startup') return 'Startup';
  if (view === 'science') return 'Science';
  if (view === 'health') return 'Health';
  return ALL_RAIL_ITEMS.find((item) => item.view === view)?.label;
}

/**
 * Where a dragged group lands when dropped on `targetKey`'s section, as an index for {@link moveRailGroup}:
 * before the target, or after it when `after` (the pointer is in the target's lower half). Dropping on Core,
 * which is not reorderable, puts the group first.
 */
export function railGroupDropIndex(order: unknown, dragKey: string, targetKey: string, after: boolean): number {
  if (targetKey === CORE_GROUP_KEY) return 0;
  const without = normalizeRailGroupOrder(order).filter((key) => key !== dragKey);
  const at = without.indexOf(targetKey as RailGroupKey);
  if (at === -1) return without.length;
  return after ? at + 1 : at;
}
