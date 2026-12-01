import { describe, expect, it } from 'vitest';

import type { StorageGuardState } from './storage-guard';
import { resolveStorageLayout } from './storage-layout';
import { storageCategoryStatuses, storagePausedReason } from './storage-status';

const GB = 1024 ** 3;

describe('storageCategoryStatuses', () => {
  it('counts the forge without the LFS and runner folders nested in it', async () => {
    const layout = resolveStorageLayout({ home: '/Users/me' });
    const state: StorageGuardState = { layout, minFreeBytes: null, offline: [], low: [] };
    const sizes: Record<string, number> = { [layout.mirrors]: 10, [layout.forge]: 100, [layout.lfs]: 30, [layout.runner]: 5 };
    const rows = await storageCategoryStatuses(state, { sizeOf: async (p) => ({ bytes: sizes[p] ?? 0, truncated: false }), free: async () => 50 * GB });
    expect(rows.map((r) => [r.category, r.bytes, r.ownVolume, r.online])).toEqual([
      ['mirrors', 10, false, true],
      ['forge', 65, false, true],
      ['lfs', 30, false, true],
      ['runner', 5, false, true],
    ]);
    expect(storagePausedReason(state)).toBeNull();
  });

  it('never walks or measures an offline category, and says mirrors are paused', async () => {
    const layout = resolveStorageLayout({ home: '/Users/me', storage: { root: '/Volumes/Ext/Git', volumes: { lfs: '/Volumes/Big/lfs' } } });
    const state: StorageGuardState = {
      layout,
      minFreeBytes: null,
      offline: [
        { category: 'mirrors', path: layout.mirrors },
        { category: 'forge', path: layout.forge },
        { category: 'runner', path: layout.runner },
      ],
      low: [],
    };
    const walked: string[] = [];
    const rows = await storageCategoryStatuses(state, {
      sizeOf: async (p) => (walked.push(p), { bytes: 1, truncated: false }),
      free: async (p) => (walked.push(`free ${p}`), GB),
    });
    expect(walked).toEqual(['/Volumes/Big/lfs', 'free /Volumes/Big/lfs']);
    expect(rows.find((r) => r.category === 'lfs')).toMatchObject({ ownVolume: true, online: true });
    expect(rows.find((r) => r.category === 'mirrors')).toMatchObject({ online: false, bytes: null, freeBytes: null });
    expect(storagePausedReason(state)).toBe('volume offline: /Volumes/Ext (mirrors)');
  });
});
