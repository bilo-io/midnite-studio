/**
 * Phase 124 Theme A — the module contract. An app is a list of modules; a module is one
 * composable slice (a feature or two plus their views) that a host mounts. Pure data and no
 * imports, so the launcher, links, placement and MCP tool owners can all rewrite their app-id
 * lists against this one source.
 *
 * `creator` is one module mounted in three hosts (agents, media, gamedev). Studio is the superset
 * and lists every module. Startup and Health are untouched by Phase 124 and carry no modules.
 */

export const MODULE_IDS = [
  'agents',
  'coder',
  'creator',
  'media',
  'gamedev',
  'vanguard',
  'vault',
  'cleaner',
  'monitor',
  'mind',
  'capture',
  'money',
  'accountant',
  'science',
  'simulator',
  'health',
  'browser',
  'startup',
  'studio',
] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

/** The apps that host modules once the overlapping apps are merged. */
export const MODULE_HOST_IDS = [
  'studio',
  'agents',
  'media',
  'gamedev',
  'vanguard',
  'mind',
  'money',
  'science',
  'health',
  'browser',
  'startup',
] as const;
export type ModuleHostId = (typeof MODULE_HOST_IDS)[number];

/** Each host's modules, the host's own first. Studio composes every module. */
export const APP_MODULES: Record<ModuleHostId, readonly ModuleId[]> = {
  studio: MODULE_IDS,
  agents: ['agents', 'coder', 'creator'],
  media: ['media', 'creator'],
  gamedev: ['gamedev', 'creator'],
  vanguard: ['vanguard', 'vault', 'cleaner', 'monitor'],
  mind: ['mind', 'capture'],
  money: ['money', 'accountant'],
  science: ['science', 'simulator'],
  browser: ['browser'],
  startup: ['startup', 'accountant'],
  health: ['health'],
};

/** Apps merged into a host by Phase 124. */
export const RETIRED_APP_IDS = [
  'gamer',
  'coder',
  'creator',
  'vault',
  'cleaner',
  'monitor',
  'capture',
  'accountant',
  'simulator',
] as const;
export type RetiredAppId = (typeof RETIRED_APP_IDS)[number];

/** Where a retired app now lives: its host and the module that opens on it. */
export const RETIRED_APP_ALIASES: Record<RetiredAppId, { app: ModuleHostId; module: ModuleId }> = {
  // Renamed, not merged: Gamer became GameDev (the app and its module share the id).
  gamer: { app: 'gamedev', module: 'gamedev' },
  coder: { app: 'agents', module: 'coder' },
  creator: { app: 'agents', module: 'creator' },
  vault: { app: 'vanguard', module: 'vault' },
  cleaner: { app: 'vanguard', module: 'cleaner' },
  monitor: { app: 'vanguard', module: 'monitor' },
  capture: { app: 'mind', module: 'capture' },
  accountant: { app: 'money', module: 'accountant' },
  simulator: { app: 'science', module: 'simulator' },
};
