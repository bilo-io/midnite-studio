import type { IconType } from 'react-icons';
import { LuAudioLines, LuFileText, LuImage, LuVideo } from 'react-icons/lu';

import { MEDIA_TABS, type MediaTab } from '@midnite/studio-shared';
import { monitorManifest } from '@midnite/studio-feature-monitor/renderer';
import { optimizerManifest } from '@midnite/studio-feature-optimizer/renderer';
import { vaultManifest } from '@midnite/studio-feature-vault/renderer';
import { captureManifest } from '@midnite/studio-feature-capture/renderer';
import { vanguardManifest } from '@midnite/studio-feature-vanguard/renderer';

import { pathForView, viewForPath, type ViewId } from '../store/ui-store';
import { VIEW_ICON } from './nav-icons';

/**
 * The rail's destinations as data — the one source both the sidenav
 * (`app.tsx`) and Settings ▸ Sidebar read, so the groups, their order, each
 * item's label, glyph and one-line description cannot drift between the two.
 * `description` is required: a new rail item does not compile without one.
 *
 * The rail reads as the suite's apps: a collapsible **Core** group (Dashboard,
 * Sessions) above a separator, then one accordion per app category — Workspace,
 * Mind, Agents, Git, Coder, Media, Money, Startup, GameDev — whose order the
 * user can drag (`navGroupOrder` in the UI store; Core stays first).
 */
export type RailNavItem = {
  view: ViewId;
  label: string;
  icon: IconType;
  description: string;
  /**
   * Set on the Media rows only: Documents, Images, Audio and Video are tabs of
   * the one `media` view, so each row opens that view on its tab. Visibility is
   * still keyed by `view`, so Settings ▸ Sidebar shows the four as one switch.
   */
  mediaTab?: MediaTab;
};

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

/** Four rows into the one `media` view, each on its own tab; its other tabs stay one click away inside the view. */
export const MEDIA_NAV_ITEMS: RailNavItem[] = [
  { view: 'media', mediaTab: 'doc', label: 'Documents', icon: LuFileText, description: 'Markdown documents in the Media page' },
  { view: 'media', mediaTab: 'image', label: 'Images', icon: LuImage, description: 'Generate and organise images' },
  { view: 'media', mediaTab: 'audio', label: 'Audio', icon: LuAudioLines, description: 'Music, loops and soundtracks' },
  { view: 'media', mediaTab: 'video', label: 'Video', icon: LuVideo, description: 'Edit and render video projects' },
];

export const MONEY_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'books',
    label: 'Books',
    icon: VIEW_ICON.books,
    description: 'Double-entry books on this computer: accounts, journal, reports and a tax estimate',
  },
];

export const STARTUP_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'startup',
    label: 'Startup',
    icon: VIEW_ICON.startup,
    description: 'Your company: roadmap, runway, projections, investor updates, invoices and vendors',
  },
];

/**
 * GameDev, its own accordion (not part of Media): Assets (sprites, modeling, animation, terrain, maps) and the
 * Game Engine (levels, editor, preview). Not in the requested list, so it trails the rail by default.
 */
export const GAMEDEV_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'assets',
    label: 'Assets',
    icon: VIEW_ICON.assets,
    description: 'Sprites, modeling, animation, terrain and maps for your games',
  },
  {
    view: 'game-engine',
    label: 'Game Engine',
    icon: VIEW_ICON['game-engine'],
    description: 'Your games: their levels, the level editor and a live preview',
  },
];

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

/** The route a rail row links to — `/media/<tab>` for a Media row, the view's own path otherwise. */
export function railItemHref(item: RailNavItem): string {
  return item.mediaTab === undefined ? pathForView(item.view) : `${pathForView('media')}/${item.mediaTab}`;
}

export type RailTarget = { view: ViewId; mediaTab?: MediaTab };

/** The inverse of {@link railItemHref}. */
export function railTargetForPath(path: string): RailTarget {
  const prefix = `${pathForView('media')}/`;
  if (path.startsWith(prefix)) {
    const tab = path.slice(prefix.length);
    if ((MEDIA_TABS as readonly string[]).includes(tab)) return { view: 'media', mediaTab: tab as MediaTab };
  }
  return { view: viewForPath(path) };
}

/** The shell's `activePath`: on the Media view it names the tab, so exactly that Media row lights up. */
export function railActivePath(activeView: ViewId, mediaTab: MediaTab): string {
  return activeView === 'media' ? `${pathForView('media')}/${mediaTab}` : pathForView(activeView);
}

/** Every rail row, Core first, in DEFAULT group order. */
export const ALL_RAIL_ITEMS: readonly RailNavItem[] = [...CORE_NAV_ITEMS, ...RAIL_GROUPS.flatMap((g) => g.items)];

/** A view's name for places that name a whole view (error cards, Settings): "Media" for the four Media rows. */
export function railViewLabel(view: ViewId): string | undefined {
  if (view === 'media') return 'Media';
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
