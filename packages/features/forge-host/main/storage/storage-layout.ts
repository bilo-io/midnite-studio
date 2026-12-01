import { homedir } from 'node:os';
import { join } from 'node:path';

import type { StorageCategory, StorageSettings } from '@midnite/studio-shared';

/**
 * Where Midnite Git keeps its data (Phase 119 Theme J): the one resolver every path comes from.
 *
 * The root defaults to `~/Midnite/Git`, and with no storage setting every path is exactly what it was before
 * this theme: mirrors `<root>/mirrors`, the forge `<root>/forge` (mounted as `/var/lib/gitea`), LFS objects
 * `<forge>/data/lfs` (Forgejo's own `[lfs] PATH` under the mount) and the runner `<forge>/runner`. A category
 * given its own volume in `storage.volumes` uses that folder instead; the rest stay under the root.
 *
 * `settings.json` is not part of the layout: it is the pointer *to* the root, so it stays at
 * `~/Midnite/Git/settings.json` whatever the root is.
 */
export const STORAGE_DEFAULT_ROOT_SEGMENTS = ['Midnite', 'Git'] as const;

export type StorageLayout = {
  root: string;
  mirrors: string;
  forge: string;
  lfs: string;
  runner: string;
};

export function storageDefaultRoot(home: string = homedir()): string {
  return join(home, ...STORAGE_DEFAULT_ROOT_SEGMENTS);
}

export function resolveStorageLayout(options: { home?: string; storage?: StorageSettings } = {}): StorageLayout {
  const root = options.storage?.root ?? storageDefaultRoot(options.home);
  const volumes = options.storage?.volumes ?? {};
  const forge = volumes.forge ?? join(root, 'forge');
  return {
    root,
    mirrors: volumes.mirrors ?? join(root, 'mirrors'),
    forge,
    lfs: volumes.lfs ?? join(forge, 'data', 'lfs'),
    runner: volumes.runner ?? join(forge, 'runner'),
  };
}

/** True when the category sits on a folder of its own rather than its default place under the root. */
export function storageHasOwnVolume(storage: StorageSettings | undefined, category: StorageCategory): boolean {
  return storage?.volumes?.[category] !== undefined;
}

/**
 * The mirrors folder for a `mirrors.json`: its own `root` (the older, explicit override) wins, then the layout.
 * Every caller that turns a mirror into a path goes through this.
 */
export function storageMirrorRoot(configRoot: string | undefined, layout: StorageLayout): string {
  return configRoot ?? layout.mirrors;
}
