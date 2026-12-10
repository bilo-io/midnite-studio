import type { SuiteAppId } from '@midnite/studio-shared';

export const SUITE_GRID_COLS = 12;
export const SUITE_ROW_HEIGHT = 28;
export const SUITE_GRID_MARGIN: [number, number] = [12, 12];

export const SUITE_WIDGET_IDS = [
  'quick-nav',
  'repo-overview',
  'agent-roster',
  'recent-sessions',
  'forge-pulls',
  'forge-issues',
  'forge-runs',
  'monitor-vitals',
  'notes-recent',
  'fin-bank-cards',
  'fin-assets',
  'fin-allocation',
  'fin-accounts',
  'fin-chart',
  'fin-watchlist',
  'fin-markets',
  'fin-transactions',
  'fin-news',
  'clock',
  'date',
  'scratchpad',
] as const;

export type SuiteWidgetId = (typeof SUITE_WIDGET_IDS)[number];

export type SuiteWidgetLayout = {
  i: SuiteWidgetId;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type SuiteWidgetCategory =
  | 'workspace'
  | 'agents'
  | 'git'
  | 'mind'
  | 'finance'
  | 'system'
  | 'datetime'
  | 'productivity';

export const SUITE_WIDGET_CATEGORIES: readonly { key: SuiteWidgetCategory; label: string }[] = [
  { key: 'workspace', label: 'Workspace' },
  { key: 'agents', label: 'Agents & sessions' },
  { key: 'git', label: 'Git & forge' },
  { key: 'mind', label: 'Mind & notes' },
  { key: 'finance', label: 'Finance' },
  { key: 'system', label: 'System' },
  { key: 'datetime', label: 'Date & time' },
  { key: 'productivity', label: 'Productivity' },
];

export type SuiteWidgetSpec = {
  id: SuiteWidgetId;
  title: string;
  description: string;
  category: SuiteWidgetCategory;
  minW: number;
  minH: number;
  defaultSize: { w: number; h: number };
};

export const SUITE_WIDGETS: Record<SuiteWidgetId, SuiteWidgetSpec> = {
  'quick-nav': {
    id: 'quick-nav',
    title: 'App views',
    description: 'Quick shortcuts to every view available in this app.',
    category: 'workspace',
    minW: 3,
    minH: 4,
    defaultSize: { w: 6, h: 6 },
  },
  'repo-overview': {
    id: 'repo-overview',
    title: 'Active repository',
    description: 'Selected repository name, branch and local checkout path.',
    category: 'workspace',
    minW: 3,
    minH: 4,
    defaultSize: { w: 6, h: 5 },
  },
  'agent-roster': {
    id: 'agent-roster',
    title: 'Agent roster',
    description: 'Installed coding agents and their availability.',
    category: 'agents',
    minW: 3,
    minH: 4,
    defaultSize: { w: 4, h: 7 },
  },
  'recent-sessions': {
    id: 'recent-sessions',
    title: 'Live sessions',
    description: 'Running terminal and agent sessions.',
    category: 'agents',
    minW: 3,
    minH: 4,
    defaultSize: { w: 4, h: 7 },
  },
  'forge-pulls': {
    id: 'forge-pulls',
    title: 'Open pull requests',
    description: 'Open PRs on the active repository.',
    category: 'git',
    minW: 3,
    minH: 4,
    defaultSize: { w: 4, h: 7 },
  },
  'forge-issues': {
    id: 'forge-issues',
    title: 'Open issues',
    description: 'Open issues on the active repository.',
    category: 'git',
    minW: 3,
    minH: 4,
    defaultSize: { w: 4, h: 7 },
  },
  'forge-runs': {
    id: 'forge-runs',
    title: 'Latest workflow runs',
    description: 'Recent CI runs on the active repository.',
    category: 'git',
    minW: 3,
    minH: 4,
    defaultSize: { w: 4, h: 7 },
  },
  'monitor-vitals': {
    id: 'monitor-vitals',
    title: 'System vitals',
    description: 'Live CPU and memory usage for this Mac.',
    category: 'system',
    minW: 3,
    minH: 4,
    defaultSize: { w: 4, h: 5 },
  },
  'notes-recent': {
    id: 'notes-recent',
    title: 'Recent notes',
    description: 'Latest markdown notes in your workspace.',
    category: 'mind',
    minW: 3,
    minH: 4,
    defaultSize: { w: 6, h: 7 },
  },
  'fin-bank-cards': {
    id: 'fin-bank-cards',
    title: 'Bank cards',
    description: 'One simulated card per currency — deposit and withdraw, every change logged.',
    category: 'finance',
    minW: 3,
    minH: 6,
    defaultSize: { w: 4, h: 9 },
  },
  'fin-assets': {
    id: 'fin-assets',
    title: 'Assets',
    description: 'A card for each asset you hold, with price, sparkline and gain or loss.',
    category: 'finance',
    minW: 3,
    minH: 6,
    defaultSize: { w: 4, h: 9 },
  },
  'fin-allocation': {
    id: 'fin-allocation',
    title: 'Allocation',
    description: 'Your portfolio as a donut in each asset’s brand colour, with the total.',
    category: 'finance',
    minW: 3,
    minH: 6,
    defaultSize: { w: 4, h: 9 },
  },
  'fin-accounts': {
    id: 'fin-accounts',
    title: 'Accounts',
    description: 'Read-only brokerage and exchange accounts: balances, positions, allocation and performance.',
    category: 'finance',
    minW: 4,
    minH: 9,
    defaultSize: { w: 5, h: 14 },
  },
  'fin-chart': {
    id: 'fin-chart',
    title: 'Chart',
    description: 'Search any stock or coin; candles, line, area, % change or OHLC.',
    category: 'finance',
    minW: 5,
    minH: 11,
    defaultSize: { w: 8, h: 22 },
  },
  'fin-watchlist': {
    id: 'fin-watchlist',
    title: 'Watchlist',
    description: 'The assets you watch, sortable, with an inline chart on every row.',
    category: 'finance',
    minW: 4,
    minH: 5,
    defaultSize: { w: 4, h: 10 },
  },
  'fin-markets': {
    id: 'fin-markets',
    title: 'Markets',
    description: 'Every other known asset — star one to move it onto your watchlist.',
    category: 'finance',
    minW: 4,
    minH: 5,
    defaultSize: { w: 4, h: 12 },
  },
  'fin-transactions': {
    id: 'fin-transactions',
    title: 'Transactions',
    description: 'Deposits, withdrawals, buys and sells — searchable and sortable.',
    category: 'finance',
    minW: 4,
    minH: 5,
    defaultSize: { w: 7, h: 11 },
  },
  'fin-news': {
    id: 'fin-news',
    title: 'Market news',
    description: 'Headlines for your watchlist from RSS and news searches.',
    category: 'finance',
    minW: 3,
    minH: 5,
    defaultSize: { w: 5, h: 11 },
  },
  clock: {
    id: 'clock',
    title: 'Clock',
    description: 'The current time, to the second.',
    category: 'datetime',
    minW: 2,
    minH: 3,
    defaultSize: { w: 3, h: 5 },
  },
  date: {
    id: 'date',
    title: 'Date',
    description: 'Today’s date and week number.',
    category: 'datetime',
    minW: 2,
    minH: 3,
    defaultSize: { w: 3, h: 5 },
  },
  scratchpad: {
    id: 'scratchpad',
    title: 'Scratchpad',
    description: 'Freeform notes that live on this dashboard.',
    category: 'productivity',
    minW: 3,
    minH: 4,
    defaultSize: { w: 6, h: 7 },
  },
};

export const SUITE_NEW_TAB_LAYOUT: SuiteWidgetLayout[] = [
  { i: 'clock', x: 0, y: 0, w: 3, h: 5 },
  { i: 'date', x: 3, y: 0, w: 3, h: 5 },
];

const GENERAL_WIDGETS: readonly SuiteWidgetId[] = ['quick-nav', 'repo-overview', 'clock', 'date', 'scratchpad'];

const APP_ALLOWED_WIDGETS: Partial<Record<SuiteAppId, readonly SuiteWidgetId[]>> = {
  agents: [...GENERAL_WIDGETS, 'agent-roster', 'recent-sessions', 'forge-pulls', 'forge-issues', 'forge-runs', 'monitor-vitals'],
  git: [...GENERAL_WIDGETS, 'forge-pulls', 'forge-issues', 'forge-runs'],
  mind: [...GENERAL_WIDGETS, 'notes-recent', 'monitor-vitals'],
  money: [
    ...GENERAL_WIDGETS,
    'fin-bank-cards',
    'fin-assets',
    'fin-allocation',
    'fin-accounts',
    'fin-chart',
    'fin-watchlist',
    'fin-markets',
    'fin-transactions',
    'fin-news',
    'monitor-vitals',
  ],
  startup: [...GENERAL_WIDGETS, 'monitor-vitals'],
  vanguard: [...GENERAL_WIDGETS, 'monitor-vitals'],
  media: [...GENERAL_WIDGETS, 'monitor-vitals'],
  gamedev: [...GENERAL_WIDGETS, 'monitor-vitals'],
  browser: [...GENERAL_WIDGETS, 'monitor-vitals'],
  health: [...GENERAL_WIDGETS, 'monitor-vitals'],
  science: [...GENERAL_WIDGETS, 'monitor-vitals'],
};

const APP_DEFAULT_LAYOUTS: Partial<Record<SuiteAppId, SuiteWidgetLayout[]>> = {
  agents: [
    { i: 'agent-roster', x: 0, y: 0, w: 4, h: 7 },
    { i: 'recent-sessions', x: 4, y: 0, w: 4, h: 7 },
    { i: 'quick-nav', x: 8, y: 0, w: 4, h: 7 },
    { i: 'repo-overview', x: 0, y: 7, w: 6, h: 5 },
    { i: 'scratchpad', x: 6, y: 7, w: 6, h: 7 },
  ],
  git: [
    { i: 'forge-pulls', x: 0, y: 0, w: 4, h: 7 },
    { i: 'forge-issues', x: 4, y: 0, w: 4, h: 7 },
    { i: 'forge-runs', x: 8, y: 0, w: 4, h: 7 },
    { i: 'repo-overview', x: 0, y: 7, w: 6, h: 5 },
    { i: 'quick-nav', x: 6, y: 7, w: 6, h: 6 },
  ],
  mind: [
    { i: 'notes-recent', x: 0, y: 0, w: 6, h: 7 },
    { i: 'scratchpad', x: 6, y: 0, w: 6, h: 7 },
    { i: 'quick-nav', x: 0, y: 7, w: 6, h: 6 },
    { i: 'clock', x: 6, y: 7, w: 3, h: 5 },
    { i: 'date', x: 9, y: 7, w: 3, h: 5 },
  ],
  money: [
    { i: 'fin-bank-cards', x: 0, y: 0, w: 4, h: 9 },
    { i: 'fin-assets', x: 4, y: 0, w: 4, h: 9 },
    { i: 'fin-allocation', x: 8, y: 0, w: 4, h: 9 },
    { i: 'fin-chart', x: 0, y: 9, w: 8, h: 22 },
    { i: 'fin-watchlist', x: 8, y: 9, w: 4, h: 10 },
    { i: 'fin-markets', x: 8, y: 19, w: 4, h: 12 },
    { i: 'fin-transactions', x: 0, y: 31, w: 7, h: 11 },
    { i: 'fin-news', x: 7, y: 31, w: 5, h: 11 },
  ],
  vanguard: [
    { i: 'monitor-vitals', x: 0, y: 0, w: 6, h: 5 },
    { i: 'quick-nav', x: 6, y: 0, w: 6, h: 6 },
    { i: 'repo-overview', x: 0, y: 5, w: 6, h: 5 },
    { i: 'scratchpad', x: 6, y: 6, w: 6, h: 6 },
  ],
};

const FALLBACK_DEFAULT_LAYOUT: SuiteWidgetLayout[] = [
  { i: 'quick-nav', x: 0, y: 0, w: 6, h: 6 },
  { i: 'scratchpad', x: 6, y: 0, w: 6, h: 6 },
  { i: 'clock', x: 0, y: 6, w: 3, h: 5 },
  { i: 'date', x: 3, y: 6, w: 3, h: 5 },
  { i: 'repo-overview', x: 6, y: 6, w: 6, h: 5 },
];

export function allowedWidgetsForApp(app: SuiteAppId, extraWidgetIds: readonly SuiteWidgetId[] = []): SuiteWidgetSpec[] {
  const allowed = new Set(APP_ALLOWED_WIDGETS[app] ?? GENERAL_WIDGETS);
  for (const id of extraWidgetIds) allowed.add(id);
  return SUITE_WIDGET_IDS.filter((id) => {
    if (!allowed.has(id)) return false;
    // Finance widgets require an explicit renderer supplied by the host app (e.g. apps/money).
    if (id.startsWith('fin-') && !extraWidgetIds.includes(id)) return false;
    return true;
  }).map((id) => SUITE_WIDGETS[id]);
}

export function defaultLayoutForApp(app: SuiteAppId, extraWidgetIds: readonly SuiteWidgetId[] = []): SuiteWidgetLayout[] {
  const base = APP_DEFAULT_LAYOUTS[app] ?? FALLBACK_DEFAULT_LAYOUT;
  const allowed = new Set(allowedWidgetsForApp(app, extraWidgetIds).map((w) => w.id));
  const filtered = base.filter((item) => allowed.has(item.i));
  return filtered.length > 0 ? filtered : FALLBACK_DEFAULT_LAYOUT;
}
