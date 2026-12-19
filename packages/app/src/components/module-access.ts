import {
  resolveAccess,
  type AccessEntitlements,
  type AccessResult,
  type MediaTab,
  type ModuleId,
  type RemoteConfig,
} from '@midnite/studio-shared';

import type { ViewId } from '../store/ui-store';
import type { RailNavItem } from './nav-groups';

/**
 * Maps a Studio view (and optional Media tab) to the module that owns it, or
 * `null` for frame-owned views that are never module-gated.
 */
const VIEW_MODULE: Partial<Record<ViewId, ModuleId>> = {
  // Workspace
  sessions: 'coder',
  optimizer: 'cleaner',
  monitor: 'monitor',
  vanguard: 'vanguard',
  vault: 'vault',
  // Mind
  notes: 'mind',
  capture: 'capture',
  // Agents
  agents: 'agents',
  councils: 'agents',
  workflows: 'agents',
  prompts: 'agents',
  chats: 'agents',
  models: 'agents',
  // Coder
  tasks: 'coder',
  actions: 'coder',
  reviews: 'coder',
  tests: 'coder',
  database: 'coder',
  apiClient: 'coder',
  // Money & Startup
  books: 'money',
  startup: 'startup',
  // GameDev
  assets: 'gamedev',
  environments: 'gamedev',
  'game-engine': 'gamedev',
  // Science, Health, Browser
  science: 'science',
  health: 'health',
  browser: 'browser',
};

export function moduleForView(view: ViewId, mediaTab?: MediaTab): ModuleId | null {
  if (view === 'media') {
    return mediaTab === 'library' ? 'media' : 'creator';
  }
  return VIEW_MODULE[view] ?? null;
}

export function accessForRailItem(
  item: Pick<RailNavItem, 'view' | 'mediaTab'>,
  config: Pick<RemoteConfig, 'flags'>,
  entitlements: AccessEntitlements,
): AccessResult {
  const mod = moduleForView(item.view, item.mediaTab);
  if (mod === null) return { state: 'open' };
  return resolveAccess(`module:${mod}`, config, entitlements);
}
