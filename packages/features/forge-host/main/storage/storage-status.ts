import { join, relative } from 'node:path';

import type { StorageCategory, StorageCategoryStatus } from '@midnite/studio-shared';

import { realStorageFree, storageLowMessage, storageMovingMessage, type StorageFree, type StorageGuardState } from './storage-guard';
import { storageOfflineMessage } from './storage-volume';

type Size = { bytes: number; truncated: boolean } | null;

const isInside = (child: string, parent: string): boolean => {
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith('/');
};

/**
 * The dashboard's storage rows (Phase 119 Theme J.3/J.5): one per category with where it lives, whether its
 * volume is mounted, what is free there and what it holds. LFS and the runner sit inside the forge folder by
 * default, so the forge row counts the forge's own data only (their bytes are subtracted, never counted twice).
 * An offline category is never walked or measured: there is nothing to read, and nothing is created.
 */
export async function storageCategoryStatuses(
  state: StorageGuardState,
  deps: { sizeOf: (path: string) => Promise<Size>; free?: StorageFree; growth?: (category: StorageCategory, bytes: number | null) => Promise<number | null> },
): Promise<StorageCategoryStatus[]> {
  const free = deps.free ?? realStorageFree;
  const { layout } = state;
  const offline = new Set(state.offline.map((o) => o.category));
  const low = new Set(state.low.map((l) => l.category));
  const folders: Array<[StorageCategory, string]> = [
    ['mirrors', layout.mirrors],
    ['forge', layout.forge],
    ['lfs', layout.lfs],
    ['runner', layout.runner],
  ];
  const sizes = new Map<StorageCategory, Size>();
  for (const [category, path] of folders) sizes.set(category, offline.has(category) ? null : await deps.sizeOf(path));
  const forge = sizes.get('forge');
  if (forge) {
    let bytes = forge.bytes;
    for (const nested of ['lfs', 'runner'] as const) {
      const size = sizes.get(nested);
      if (size && isInside(nested === 'lfs' ? layout.lfs : layout.runner, layout.forge)) bytes -= size.bytes;
    }
    sizes.set('forge', { bytes: Math.max(0, bytes), truncated: forge.truncated });
  }
  const rows: StorageCategoryStatus[] = [];
  for (const [category, path] of folders) {
    const size = sizes.get(category) ?? null;
    const isOnline = !offline.has(category);
    rows.push({
      category,
      path,
      ownVolume: path !== defaultPlace(category, layout),
      online: isOnline,
      freeBytes: isOnline ? await free(path) : null,
      bytes: size?.bytes ?? null,
      truncated: size?.truncated ?? false,
      growthBytes: deps.growth ? await deps.growth(category, size?.bytes ?? null) : null,
      low: low.has(category),
    });
  }
  return rows;
}

function defaultPlace(category: StorageCategory, layout: StorageGuardState['layout']): string {
  switch (category) {
    case 'mirrors':
      return join(layout.root, 'mirrors');
    case 'forge':
      return join(layout.root, 'forge');
    case 'lfs':
      return join(layout.forge, 'data', 'lfs');
    case 'runner':
      return join(layout.forge, 'runner');
  }
}

/** Why mirrors are paused right now, for the dashboard: the mirrors volume offline, or space low. */
export function storagePausedReason(state: StorageGuardState): string | null {
  if (state.moving) return storageMovingMessage(state.moving);
  return storageOfflineMessage(state.offline.filter((o) => o.category === 'mirrors')) ?? storageLowMessage(state, ['mirrors']);
}

