import { useSyncExternalStore } from 'react';

/**
 * Which product the landing page is about: the launcher and its apps, or
 * Studio, the one window that holds them all. The nav's pill flips it; the
 * hero, its videos and the sections below follow.
 *
 * A tiny external store rather than React context: the nav and the landing
 * page are siblings under `App`, and the choice outlives a navigation to the
 * apps page and back, so it is kept in `localStorage` too. A stored value that
 * is not a mode reads as the default.
 */
export type SiteMode = 'apps' | 'studio';

export const SITE_MODES: readonly SiteMode[] = ['apps', 'studio'];

export const DEFAULT_SITE_MODE: SiteMode = 'apps';

const STORAGE_KEY = 'ws-site-mode';

const isMode = (value: unknown): value is SiteMode => value === 'apps' || value === 'studio';

const readStored = (): SiteMode => {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isMode(stored) ? stored : DEFAULT_SITE_MODE;
  } catch {
    return DEFAULT_SITE_MODE; // storage refused (private mode, a sandboxed frame)
  }
};

let current: SiteMode | null = null;
const listeners = new Set<() => void>();

export const getSiteMode = (): SiteMode => (current ??= readStored());

export const setSiteMode = (mode: SiteMode): void => {
  if (getSiteMode() === mode) return;
  current = mode;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* the choice still holds for this page view */
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useSiteMode = (): SiteMode =>
  useSyncExternalStore(subscribe, getSiteMode, () => DEFAULT_SITE_MODE);

/** Tests only: forget the in-memory choice so the next read goes back to storage. */
export const resetSiteModeForTests = (): void => {
  current = null;
  listeners.forEach((listener) => listener());
};
