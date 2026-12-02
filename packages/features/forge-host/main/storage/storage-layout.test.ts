import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { defaultForgeRoot } from '../container/forgejo-config';
import { defaultForgejoSettingsFile } from '../container/forgejo-settings';
import { defaultMirrorRoot } from '../mirror-layout';
import { defaultRunnerRoot } from '../runner/runner-config';
import { resolveStorageLayout, storageDefaultRoot, storageHasOwnVolume, storageMirrorRoot } from './storage-layout';
import { loadStorageLayout } from './storage-settings';

const HOME = '/Users/someone';

describe('resolveStorageLayout', () => {
  it('with no setting gives exactly the paths every install used before', () => {
    const layout = resolveStorageLayout({ home: HOME });
    expect(layout).toEqual({
      root: '/Users/someone/Midnite/Git',
      mirrors: '/Users/someone/Midnite/Git/mirrors',
      forge: '/Users/someone/Midnite/Git/forge',
      lfs: '/Users/someone/Midnite/Git/forge/data/lfs',
      runner: '/Users/someone/Midnite/Git/forge/runner',
    });
    expect(layout.mirrors).toBe(defaultMirrorRoot(HOME));
    expect(layout.forge).toBe(defaultForgeRoot(HOME));
    expect(layout.runner).toBe(defaultRunnerRoot(defaultForgeRoot(HOME)));
    expect(storageDefaultRoot(HOME)).toBe(join(HOME, 'Midnite', 'Git'));
    expect(resolveStorageLayout({ home: HOME, storage: {} })).toEqual(layout);
  });

  it('moves every category with the root', () => {
    expect(resolveStorageLayout({ home: HOME, storage: { root: '/Volumes/Ext/Git' } })).toEqual({
      root: '/Volumes/Ext/Git',
      mirrors: '/Volumes/Ext/Git/mirrors',
      forge: '/Volumes/Ext/Git/forge',
      lfs: '/Volumes/Ext/Git/forge/data/lfs',
      runner: '/Volumes/Ext/Git/forge/runner',
    });
  });

  it('puts a category with its own volume there, the rest under the root', () => {
    const storage = { volumes: { lfs: '/Volumes/Big/lfs', forge: '/Volumes/SSD/forge' } };
    const layout = resolveStorageLayout({ home: HOME, storage });
    expect(layout.lfs).toBe('/Volumes/Big/lfs');
    expect(layout.forge).toBe('/Volumes/SSD/forge');
    expect(layout.runner).toBe('/Volumes/SSD/forge/runner');
    expect(layout.mirrors).toBe('/Users/someone/Midnite/Git/mirrors');
    expect(storageHasOwnVolume(storage, 'lfs')).toBe(true);
    expect(storageHasOwnVolume(storage, 'mirrors')).toBe(false);
  });

  it("lets mirrors.json's own root win over the layout", () => {
    const layout = resolveStorageLayout({ home: HOME, storage: { root: '/Volumes/Ext/Git' } });
    expect(storageMirrorRoot('/elsewhere', layout)).toBe('/elsewhere');
    expect(storageMirrorRoot(undefined, layout)).toBe('/Volumes/Ext/Git/mirrors');
  });
});

describe('loadStorageLayout', () => {
  let home: string;
  afterEach(async () => {
    if (home) await rm(home, { recursive: true, force: true });
  });

  it('reads the defaults when settings.json is missing or malformed', async () => {
    home = await mkdtemp(join(tmpdir(), 'storage-layout-'));
    expect(await loadStorageLayout({ home })).toEqual(resolveStorageLayout({ home }));
    await mkdir(join(home, 'Midnite', 'Git'), { recursive: true });
    await writeFile(defaultForgejoSettingsFile(home), '{not json');
    expect(await loadStorageLayout({ home })).toEqual(resolveStorageLayout({ home }));
  });

  it('follows the root saved in settings.json', async () => {
    home = await mkdtemp(join(tmpdir(), 'storage-layout-'));
    await mkdir(join(home, 'Midnite', 'Git'), { recursive: true });
    await writeFile(defaultForgejoSettingsFile(home), JSON.stringify({ startMode: 'manual', storage: { root: '/Volumes/Ext/Git' } }));
    expect((await loadStorageLayout({ home })).mirrors).toBe('/Volumes/Ext/Git/mirrors');
  });

  it('ignores a relative root (the schema refuses it) and keeps the defaults', async () => {
    home = await mkdtemp(join(tmpdir(), 'storage-layout-'));
    await mkdir(join(home, 'Midnite', 'Git'), { recursive: true });
    await writeFile(defaultForgejoSettingsFile(home), JSON.stringify({ startMode: 'manual', storage: { root: 'relative/x' } }));
    expect((await loadStorageLayout({ home })).root).toBe(storageDefaultRoot(home));
  });
});
