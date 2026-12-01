import { describe, expect, it } from 'vitest';

import { fakeExec, out } from '../container/fake-exec.test-helper';
import {
  inspectStorageVolume,
  parseStorageDf,
  storageOfflineFolders,
  storageOfflineMessage,
  storageVolumeOf,
  storageVolumeOnline,
  type StorageStat,
} from './storage-volume';

/** A filesystem of known folders and their device numbers; `/` is device 1. */
const disks = (entries: Record<string, number>): StorageStat => async (path) => {
  const all: Record<string, number> = { '/': 1, '/Volumes': 1, '/Users': 1, '/Users/me': 1, ...entries };
  return path in all ? { dev: all[path]! } : null;
};

const DF = (source: string, mount: string, freeKb = 1_000_000) =>
  out(`Filesystem 1024-blocks Used Available Capacity Mounted on\n${source} 2000000 1000000 ${freeKb} 50% ${mount}\n`);

const DISKUTIL = (fs: string, removable = 'Removable', location = 'External') =>
  out(`   Device Identifier:         disk4s1\n   File System Personality:   ${fs}\n   Removable Media:           ${removable}\n   Device Location:           ${location}\n   Protocol:                  USB\n`);

describe('storageVolumeOnline', () => {
  it('treats a folder on the startup disk as always online', async () => {
    expect(storageVolumeOf('/Users/me/Midnite/Git')).toBeNull();
    expect(await storageVolumeOnline('/Users/me/Midnite/Git', disks({}))).toBe(true);
  });

  it('is online only while the volume is a mount of its own', async () => {
    expect(storageVolumeOf('/Volumes/Ext Drive/Git/mirrors')).toBe('/Volumes/Ext Drive');
    expect(await storageVolumeOnline('/Volumes/Ext Drive/Git', disks({ '/Volumes/Ext Drive': 7 }))).toBe(true);
    expect(await storageVolumeOnline('/Volumes/Ext Drive/Git', disks({}))).toBe(false);
    // A leftover folder on the internal disk after an unclean eject is not the drive.
    expect(await storageVolumeOnline('/Volumes/Ext Drive/Git', disks({ '/Volumes/Ext Drive': 1 }))).toBe(false);
  });

  it('treats the startup disk\'s own /Volumes link as online', async () => {
    const stat = async (path: string) => (path === '/' ? { dev: 1 } : path === '/Volumes/Macintosh HD' ? { dev: 1, symlink: true } : null);
    expect(await storageVolumeOnline('/Volumes/Macintosh HD/Users/me/Git', stat)).toBe(true);
  });

  it('names the offline volumes and their categories', async () => {
    const offline = await storageOfflineFolders(
      { mirrors: '/Volumes/Ext/Git/mirrors', forge: '/Volumes/Ext/Git/forge', lfs: '/Volumes/Big/lfs', runner: '/Users/me/r' },
      disks({ '/Volumes/Big': 9 }),
    );
    expect(offline.map((o) => o.category)).toEqual(['mirrors', 'forge']);
    expect(storageOfflineMessage(offline)).toBe('volume offline: /Volumes/Ext (mirrors, forge)');
    expect(storageOfflineMessage([])).toBeNull();
  });
});

describe('parseStorageDf', () => {
  it('keeps a mount point with spaces', () => {
    expect(parseStorageDf((DF('/dev/disk4s1', '/Volumes/My Drive') as { stdout: string }).stdout)).toEqual({
      source: '/dev/disk4s1',
      totalBytes: 2_000_000 * 1024,
      freeBytes: 1_000_000 * 1024,
      mountPoint: '/Volumes/My Drive',
    });
    expect(parseStorageDf('garbage')).toBeNull();
  });
});

describe('inspectStorageVolume', () => {
  it('reads an external APFS drive: space, filesystem, removable, no refusal', async () => {
    const { exec, calls } = fakeExec({ 'df -kP /Volumes/Ext': DF('/dev/disk4s1', '/Volumes/Ext'), 'diskutil info /Volumes/Ext': DISKUTIL('APFS') });
    const info = await inspectStorageVolume('/Volumes/Ext/Git', { exec, stat: disks({ '/Volumes/Ext': 4 }) });
    expect(info).toMatchObject({
      checkedPath: '/Volumes/Ext',
      mountPoint: '/Volumes/Ext',
      online: true,
      fileSystem: 'APFS',
      freeBytes: 1_000_000 * 1024,
      removable: true,
      internal: false,
      network: false,
      posixPermissions: true,
    });
    expect(info.refused).toBeUndefined();
    expect(info.warnings.join(' ')).toMatch(/external drive/);
    expect(calls.map((c) => c.command)).toEqual(['df', 'diskutil']);
  });

  it('warns on exFAT: no POSIX permissions', async () => {
    const { exec } = fakeExec({ 'df -kP /Volumes/Stick': DF('/dev/disk5s1', '/Volumes/Stick'), 'diskutil info /Volumes/Stick': DISKUTIL('ExFAT') });
    const info = await inspectStorageVolume('/Volumes/Stick', { exec, stat: disks({ '/Volumes/Stick': 5 }) });
    expect(info.posixPermissions).toBe(false);
    expect(info.warnings.join(' ')).toMatch(/no POSIX permissions/);
  });

  it('treats MS-DOS FAT32 the same way', async () => {
    const { exec } = fakeExec({ 'df -kP /Volumes/Old': DF('/dev/disk6s1', '/Volumes/Old'), 'diskutil info /Volumes/Old': DISKUTIL('MS-DOS FAT32') });
    expect((await inspectStorageVolume('/Volumes/Old', { exec, stat: disks({ '/Volumes/Old': 6 }) })).posixPermissions).toBe(false);
  });

  it('refuses a network share for the forge, but only warns for mirrors', async () => {
    const rules = { 'df -kP /Volumes/nas': DF('//me@nas.local/share', '/Volumes/nas') };
    const stat = disks({ '/Volumes/nas': 8 });
    const forge = await inspectStorageVolume('/Volumes/nas', { exec: fakeExec(rules).exec, stat, category: 'forge' });
    expect(forge.network).toBe(true);
    expect(forge.refused).toMatch(/network share/);
    const mirrors = await inspectStorageVolume('/Volumes/nas', { exec: fakeExec(rules).exec, stat, category: 'mirrors' });
    expect(mirrors.refused).toBeUndefined();
    expect(mirrors.warnings).toContain('This is a network share.');
  });

  it('checks the nearest existing parent of a folder not created yet', async () => {
    const { exec, calls } = fakeExec({ 'df -kP /Users/me': DF('/dev/disk3s5', '/System/Volumes/Data'), 'diskutil info /System/Volumes/Data': DISKUTIL('APFS', 'Fixed', 'Internal') });
    const info = await inspectStorageVolume('/Users/me/Midnite/Git', { exec, stat: disks({}) });
    expect(info.checkedPath).toBe('/Users/me');
    expect(info).toMatchObject({ removable: false, internal: true, posixPermissions: true });
    expect(info.warnings).toEqual([]);
    expect(calls[0]?.args).toEqual(['-kP', '/Users/me']);
  });

  it('reports an unplugged drive without running anything', async () => {
    const { exec, calls } = fakeExec({});
    const info = await inspectStorageVolume('/Volumes/Gone/Git', { exec, stat: disks({}) });
    expect(info.online).toBe(false);
    expect(calls).toEqual([]);
  });

  it('never throws when df and diskutil are missing', async () => {
    const info = await inspectStorageVolume('/Users/me', { exec: fakeExec({}).exec, stat: disks({}) });
    expect(info.freeBytes).toBeNull();
    expect(info.warnings).toContain('Free space could not be read.');
  });
});
