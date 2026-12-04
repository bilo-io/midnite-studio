import { hasBrowserTab } from '@midnite/studio-feature-browser/main';
import { createVisitedOriginsStore, type BrowserVisit, type VisitedOrigin, type VisitedOriginsStore } from '@midnite/studio-runtime';

import { currentSettings, onSettingsChange, settingsSynced } from './settings-mirror';

/**
 * Studio's visited-origins record for Guard's sites check (Phase 122 Theme E): the runtime's store, fed by the
 * browser feature's `onPageVisited` and read by the Guard sweep, so neither feature imports the other.
 *
 * Opt-in: Settings ▸ Browser ▸ Privacy ▸ "Remember visited sites for Guard" (`browserVisitedOrigins`), off until the
 * renderer has synced it on. Turning it off — or a first sync that finds it off — deletes what was kept.
 */
let store: VisitedOriginsStore | null = null;
let stopWatching: (() => void) | null = null;

/** The switch, failing closed until the renderer's settings have arrived. */
export function visitedOriginsEnabled(): boolean {
  return settingsSynced() && currentSettings().browserVisitedOrigins === true;
}

export function startVisitedOrigins(options: { userData: string }): void {
  stopWatching?.();
  const visited = createVisitedOriginsStore({ directory: options.userData, enabled: visitedOriginsEnabled });
  store = visited;
  let last: boolean | undefined;
  stopWatching = onSettingsChange(() => {
    if (!settingsSynced()) return;
    const enabled = visitedOriginsEnabled();
    if (enabled === last) return;
    last = enabled;
    if (!enabled) void visited.clear();
  });
}

/** The browser committed a navigation (or saw a login form); a no-op unless the switch is on. */
export function recordBrowserVisit(visit: BrowserVisit): void {
  store?.record(visit);
}

/** Guard's `history` input: origins since `sinceMs`, with the tab only while it is still open. */
export function readVisitedOrigins(sinceMs: number): VisitedOrigin[] {
  return store?.read(sinceMs, hasBrowserTab) ?? [];
}

/** Guard's `forget-origin` action. */
export function forgetVisitedOrigin(origin: string): void {
  store?.forget(origin);
}

/** Settings ▸ Browser's Clear button. */
export async function clearVisitedOrigins(): Promise<{ ok: boolean }> {
  await store?.clear();
  return { ok: true };
}

export async function stopVisitedOrigins(): Promise<void> {
  stopWatching?.();
  stopWatching = null;
  await store?.flush();
}
