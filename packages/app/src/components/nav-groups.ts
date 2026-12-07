import type { IconType } from 'react-icons';

import { monitorManifest } from '@midnite/studio-feature-monitor/renderer';
import { optimizerManifest } from '@midnite/studio-feature-optimizer/renderer';
import { vaultManifest } from '@midnite/studio-feature-vault/renderer';
import { captureManifest } from '@midnite/studio-feature-capture/renderer';
import { vanguardManifest } from '@midnite/studio-feature-vanguard/renderer';

import type { ViewId } from '../store/ui-store';
import { VIEW_ICON } from './nav-icons';

/**
 * The rail's destinations as data — the one source both the sidenav
 * (`app.tsx`) and Settings ▸ Sidebar read, so the groups, their order, each
 * item's label, glyph and one-line description cannot drift between the two.
 * `description` is required: a new rail item does not compile without one.
 */
export type RailNavItem = {
  view: ViewId;
  label: string;
  icon: IconType;
  description: string;
};

/** Top-level views above the sections; the rail draws no header for them. */
export const PINNED_NAV_ITEMS: RailNavItem[] = [
  {
    view: 'dashboard',
    label: 'Dashboard',
    icon: VIEW_ICON.dashboard,
    description: "The repository's front page: activity, checks and what needs attention",
  },
  {
    view: 'books',
    label: 'Books',
    icon: VIEW_ICON.books,
    description: 'Double-entry books on this computer: accounts, journal, reports and a tax estimate',
  },
  {
    view: 'startup',
    label: 'Startup',
    icon: VIEW_ICON.startup,
    description: 'Your company: roadmap, runway, projections, investor updates, invoices and vendors',
  },
  {
    view: 'notes',
    label: 'Notes',
    icon: VIEW_ICON.notes,
    description: 'Markdown notes, kept per repository or globally',
  },
  {
    view: 'chats',
    label: 'Chats',
    icon: VIEW_ICON.chats,
    description: 'Talk to your agents, and review the changes they propose before they land',
  },
  {
    view: 'sessions',
    label: 'Sessions',
    icon: VIEW_ICON.sessions,
    description: 'Every terminal and agent session, live and finished',
  },
  {
    view: 'knowledge',
    label: 'Knowledge',
    icon: VIEW_ICON.knowledge,
    description: "Explore the repository's knowledge graph of code and concepts",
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
  // Label and description come from the optimizer feature's manifest
  // (Phase 113 Theme C); the glyph stays here, because it is a component.
  { ...optimizerManifest.views[0].rail, view: 'optimizer', icon: VIEW_ICON.optimizer },
  // Phase 113 Theme I: the same, for the Monitor view.
  { ...monitorManifest.views[0].rail, view: 'monitor', icon: VIEW_ICON.monitor },
  // Phase 113 Theme J: and for the Vault view.
  { ...vaultManifest.views[0].rail, view: 'vault', icon: VIEW_ICON.vault },
  // Phase 113 Theme K: and for the Capture view.
  { ...captureManifest.views[0].rail, view: 'capture', icon: VIEW_ICON.capture },
  // Phase 120 Theme B: and for the Vanguard view (chord-free).
  { ...vanguardManifest.views[0].rail, view: 'vanguard', icon: VIEW_ICON.vanguard },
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
    label: 'Midnyte Git',
    icon: VIEW_ICON['git-host'],
    description: 'Mirrors of your repos, and the local forge, runners and storage behind them',
  },
];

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
    label: 'Prompt Lab',
    icon: VIEW_ICON.prompts,
    description: 'Author prompt templates and preview them with live values and repo context',
  },
  {
    view: 'media',
    label: 'Media',
    icon: VIEW_ICON.media,
    description: 'Docs, images, video and audio in one place',
  },
  {
    view: 'models',
    label: 'Models',
    icon: VIEW_ICON.models,
    description: 'Install, discover and run local and cloud models',
  },
];

/**
 * GameDev, its own accordion (not part of Media): Assets (sprites, modeling, animation, terrain, maps) and the
 * Game Engine (levels, editor, preview).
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

export type RailGroupKey = 'workspace' | 'git' | 'agents' | 'gamedev';

/** The four headed sections, in rail order. Keys match `collapsedNavSections`. */
export const RAIL_GROUPS: readonly { key: RailGroupKey; title: string; items: RailNavItem[] }[] = [
  { key: 'workspace', title: 'Workspace', items: WORKSPACE_NAV_ITEMS },
  { key: 'git', title: 'Git', items: GIT_NAV_ITEMS },
  { key: 'agents', title: 'Agents', items: AGENT_NAV_ITEMS },
  { key: 'gamedev', title: 'GameDev', items: GAMEDEV_NAV_ITEMS },
];
