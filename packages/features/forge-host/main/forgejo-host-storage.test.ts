import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { fakeExec } from './container/fake-exec.test-helper';
import { fakeVault } from './container/fake-vault.test-helper';
import { defaultForgejoSettingsFile } from './container/forgejo-settings';
import { createForgejoHost } from './forgejo-host';

let home = '';
afterEach(async () => {
  if (home) await rm(home, { recursive: true, force: true });
});

/** Phase 119 Theme J: the root moves only through a verified move; an import is refused while storage is blocked. */
describe('forgejo host storage', () => {
  it('a plain settings save keeps the root and volumes on file and takes only the threshold', async () => {
    home = await mkdtemp(join(tmpdir(), 'forgejo-host-storage-'));
    await mkdir(join(home, 'Midnite', 'Git'), { recursive: true });
    const file = defaultForgejoSettingsFile(home);
    await writeFile(file, JSON.stringify({ startMode: 'manual', storage: { root: '/Volumes/Ext/Git' } }));
    const host = createForgejoHost({ exec: fakeExec({}).exec, vault: fakeVault(), configFile: join(home, 'mirrors.json'), home });
    await host.port.saveSettings({ startMode: 'always', storage: { root: '/Volumes/Other', volumes: { lfs: '/Volumes/X' }, minFreeBytes: 1024 } });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ startMode: 'always', storage: { root: '/Volumes/Ext/Git', minFreeBytes: 1024 } });
  });

  it('a default install saves exactly what it did before: no storage key', async () => {
    home = await mkdtemp(join(tmpdir(), 'forgejo-host-storage-'));
    const host = createForgejoHost({ exec: fakeExec({}).exec, vault: fakeVault(), configFile: join(home, 'mirrors.json'), home });
    await host.port.saveSettings({ startMode: 'while-open', drill: 'weekly' });
    expect(JSON.parse(await readFile(defaultForgejoSettingsFile(home), 'utf8'))).toEqual({ startMode: 'while-open', drill: 'weekly' });
  });

  it('refuses an import while the forge volume is offline, and says so', async () => {
    home = await mkdtemp(join(tmpdir(), 'forgejo-host-storage-'));
    const host = createForgejoHost({
      exec: fakeExec({}).exec,
      vault: fakeVault(),
      configFile: join(home, 'mirrors.json'),
      home,
      storage: { state: async () => { throw new Error('unused'); }, blocked: async () => 'volume offline: /Volumes/Ext (forge)' },
    });
    await expect(host.port.importMirrors()).rejects.toThrow('Import refused: volume offline: /Volumes/Ext (forge).');
  });
});
