import { statfs } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { StorageCategory } from '@midnite/studio-shared';

import { defaultForgejoSettingsFile, forgejoSettingsStore } from '../container/forgejo-settings';
import { resolveStorageLayout, type StorageLayout } from './storage-layout';
import { storageOfflineFolders, storageOfflineMessage, storageVolumeOf, type StorageStat } from './storage-volume';

/**
 * Drive offline is a state, not a fallback (Phase 119 Theme J.3), and a nearly full drive pauses rather than
 * fails half-way (J.5). Every writer asks the guard before it writes: the mirror scheduler before each repo, the
 * forge and runner before a start, the forge import (and with it every LFS upload) before it pushes, the drill
 * before it runs. A reason back means: write nothing, anywhere, and say this.
 *
 * Free space comes from `statfs` on the folder (or its nearest existing parent), no subprocess.
 */

export type StorageFree = (path: string) => Promise<number | null>;

export const realStorageFree: StorageFree = async (path) => {
  let at = path;
  for (;;) {
    try {
      const s = await statfs(at);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      const up = dirname(at);
      if (up === at) return null;
      at = up;
    }
  }
};

export type StorageGuardDeps = {
  home?: string;
  settingsFile?: string;
  /** Test seams. */
  stat?: StorageStat;
  free?: StorageFree;
};

export type StorageGuardState = {
  layout: StorageLayout;
  minFreeBytes: number | null;
  offline: Array<{ category: StorageCategory; path: string }>;
  /** Categories below `minFreeBytes`, with what is free. */
  low: Array<{ category: StorageCategory; path: string; freeBytes: number }>;
  /** A move between drives is running (J.4): everything pauses until it ends. */
  moving?: { to: string; startedAt: string; pid: number };
};

export const storageMovingMessage = (moving: { to: string }): string => `storage move in progress to ${moving.to}`;

const gib = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

export function storageLowMessage(state: Pick<StorageGuardState, 'low' | 'minFreeBytes'>, categories?: readonly StorageCategory[]): string | null {
  const low = state.low.filter((l) => !categories || categories.includes(l.category));
  if (low.length === 0 || state.minFreeBytes === null) return null;
  const first = low[0]!;
  return `space low: ${gib(first.freeBytes)} free on ${storageVolumeOf(first.path) ?? 'the startup disk'} (${low
    .map((l) => l.category)
    .join(', ')}), below the ${gib(state.minFreeBytes)} threshold`;
}

export function createStorageGuard(deps: StorageGuardDeps = {}) {
  const free = deps.free ?? realStorageFree;
  const settings = forgejoSettingsStore(deps.settingsFile ?? defaultForgejoSettingsFile(deps.home));

  async function state(): Promise<StorageGuardState> {
    const storage = (await settings.load()).storage;
    const layout = resolveStorageLayout({ home: deps.home, storage });
    const folders: Record<StorageCategory, string> = { mirrors: layout.mirrors, forge: layout.forge, lfs: layout.lfs, runner: layout.runner };
    const offline = await storageOfflineFolders(folders, deps.stat);
    const minFreeBytes = storage?.minFreeBytes ?? null;
    const low: StorageGuardState['low'] = [];
    if (minFreeBytes !== null) {
      const offlineSet = new Set(offline.map((o) => o.category));
      for (const [category, path] of Object.entries(folders) as Array<[StorageCategory, string]>) {
        if (offlineSet.has(category)) continue;
        const bytes = await free(path);
        if (bytes !== null && bytes < minFreeBytes) low.push({ category, path, freeBytes: bytes });
      }
    }
    return { layout, minFreeBytes, offline, low, ...(storage?.moving ? { moving: storage.moving } : {}) };
  }

  /** Why writing to these categories must not happen now; null: go ahead. Offline wins over low space. */
  async function blocked(categories: readonly StorageCategory[]): Promise<string | null> {
    const now = await state();
    if (now.moving) return storageMovingMessage(now.moving);
    const offline = storageOfflineMessage(now.offline.filter((o) => categories.includes(o.category)));
    return offline ?? storageLowMessage(now, categories);
  }

  return { state, blocked };
}

export type StorageGuard = ReturnType<typeof createStorageGuard>;
