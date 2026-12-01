import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { defaultForgejoSettingsFile } from '../container/forgejo-settings';
import { createStorageGuard } from './storage-guard';
import type { StorageStat } from './storage-volume';

const GB = 1024 ** 3;
let home = '';
afterEach(async () => {
  if (home) await rm(home, { recursive: true, force: true });
});

async function withSettings(settings: object | null): Promise<string> {
  home = await mkdtemp(join(tmpdir(), 'storage-guard-'));
  if (settings) {
    await mkdir(join(home, 'Midnite', 'Git'), { recursive: true });
    await writeFile(defaultForgejoSettingsFile(home), JSON.stringify({ startMode: 'manual', ...settings }));
  }
  return home;
}

const mounted = (volumes: Record<string, number>): StorageStat => async (path) =>
  path === '/' ? { dev: 1 } : path in volumes ? { dev: volumes[path]! } : null;

describe('createStorageGuard', () => {
  it('never blocks with no storage setting, and never asks for free space', async () => {
    let asked = 0;
    const guard = createStorageGuard({ home: await withSettings(null), free: async () => (asked++, 0) });
    expect(await guard.blocked(['mirrors', 'forge', 'lfs', 'runner'])).toBeNull();
    expect(asked).toBe(0);
  });

  it('blocks the categories on an unplugged volume, and only those', async () => {
    const guard = createStorageGuard({
      home: await withSettings({ storage: { root: '/Volumes/Ext/Git', volumes: { lfs: '/Volumes/Big/lfs' } } }),
      stat: mounted({ '/Volumes/Big': 5 }),
    });
    expect(await guard.blocked(['mirrors'])).toBe('volume offline: /Volumes/Ext (mirrors)');
    expect(await guard.blocked(['lfs'])).toBeNull();
    const state = await guard.state();
    expect(state.offline.map((o) => o.category)).toEqual(['mirrors', 'forge', 'runner']);
  });

  it('blocks below the free-space threshold and says how much is free', async () => {
    const guard = createStorageGuard({
      home: await withSettings({ storage: { root: '/Volumes/Ext/Git', minFreeBytes: 10 * GB } }),
      stat: mounted({ '/Volumes/Ext': 4 }),
      free: async () => 2 * GB,
    });
    expect(await guard.blocked(['mirrors'])).toBe(
      'space low: 2.0 GB free on /Volumes/Ext (mirrors), below the 10.0 GB threshold',
    );
  });

  it('lets offline win over low space', async () => {
    const guard = createStorageGuard({
      home: await withSettings({ storage: { root: '/Volumes/Ext/Git', minFreeBytes: 10 * GB } }),
      stat: mounted({}),
      free: async () => 0,
    });
    expect(await guard.blocked(['forge'])).toMatch(/^volume offline/);
  });
});
