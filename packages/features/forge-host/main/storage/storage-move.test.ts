import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { fakeExec, out } from '../container/fake-exec.test-helper';
import { defaultForgejoSettingsFile } from '../container/forgejo-settings';
import { createStorageGuard } from './storage-guard';
import { createStorageMover, STORAGE_MOVE_MANIFEST } from './storage-move';
import type { StorageStat } from './storage-volume';

let base = '';
afterEach(async () => {
  if (base) await rm(base, { recursive: true, force: true });
});

const GB = 1024 ** 3;
/** Every path is on one disk here; the target's `df` says there is room. */
const sameDisk: StorageStat = async () => ({ dev: 1 });
const execWithRoom = (freeKb = 100 * 1024 * 1024) =>
  fakeExec({
    'df -kP': out(`Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s5 500000000 1 ${freeKb} 1% /System/Volumes/Data\n`),
    'diskutil info': out('   File System Personality:   APFS\n   Removable Media:           Fixed\n   Device Location:           Internal\n'),
  }).exec;

async function seed() {
  base = await mkdtemp(join(tmpdir(), 'storage-move-'));
  const home = join(base, 'home');
  const root = join(home, 'Midnite', 'Git');
  await mkdir(join(root, 'mirrors', 'github.com', 'o', 'r.git', 'objects'), { recursive: true });
  await writeFile(join(root, 'mirrors', 'github.com', 'o', 'r.git', 'HEAD'), 'ref: refs/heads/main\n');
  await writeFile(join(root, 'mirrors', 'github.com', 'o', 'r.git', 'objects', 'pack'), 'x'.repeat(1000));
  await mkdir(join(root, 'forge', 'db'), { recursive: true });
  await writeFile(join(root, 'forge', 'db', 'forgejo.db'), 'db');
  await chmod(join(root, 'forge', 'db', 'forgejo.db'), 0o600);
  await writeFile(defaultForgejoSettingsFile(home), JSON.stringify({ startMode: 'manual' }));
  const configFile = join(base, 'runtime', 'mirrors.json');
  return { home, root, configFile, settingsFile: defaultForgejoSettingsFile(home) };
}

describe('storage move (Phase 119 Theme J.4)', () => {
  it('plans the blast radius without settings.json and refuses a non-empty target', async () => {
    const s = await seed();
    const mover = createStorageMover({ home: s.home, configFile: s.configFile, exec: execWithRoom(), stat: sameDisk });
    const to = join(base, 'ext', 'Git');
    const plan = await mover.plan(to);
    expect(plan).toMatchObject({ from: s.root, to, files: 3, bytes: 'ref: refs/heads/main\n'.length + 1000 + 2, moves: ['mirrors', 'forge', 'lfs', 'runner'], stays: [] });
    expect(plan.refused).toBeUndefined();
    await mkdir(to, { recursive: true });
    await writeFile(join(to, 'other'), 'x');
    expect((await mover.plan(to)).refused).toMatch(/not empty/);
    expect((await mover.plan(join(s.root, 'inside'))).refused).toMatch(/inside/);
  });

  it('refuses a target without room', async () => {
    const s = await seed();
    const mover = createStorageMover({ home: s.home, configFile: s.configFile, exec: execWithRoom(1), stat: sameDisk });
    expect((await mover.plan(join(base, 'small'))).refused).toMatch(/needs/);
  });

  it('copies with checksums, fscks the mirrors, switches the root and keeps the old copy', async () => {
    const s = await seed();
    const fscked: string[] = [];
    const events: string[] = [];
    let forgeRunning = true;
    const mover = createStorageMover({
      home: s.home,
      configFile: s.configFile,
      exec: execWithRoom(),
      stat: sameDisk,
      fsck: async (bare) => (fscked.push(bare), { ok: true }),
      forge: {
        running: async () => forgeRunning,
        stop: async () => {
          forgeRunning = false;
          events.push('stop');
        },
        start: async () => {
          forgeRunning = true;
          events.push('start');
        },
      },
      mirrorsIdle: async () => void events.push('idle'),
    });
    const to = join(base, 'ext', 'Git');
    const result = await mover.move(to);
    expect(result).toMatchObject({ from: s.root, to, files: 3, fsckChecked: 1, oldCopy: s.root });
    expect(fscked).toEqual([join(to, 'mirrors', 'github.com', 'o', 'r.git')]);
    expect(events).toEqual(['stop', 'idle', 'start']);
    expect(await readFile(join(to, 'forge', 'db', 'forgejo.db'), 'utf8')).toBe('db');
    expect((await stat(join(to, 'forge', 'db', 'forgejo.db'))).mode & 0o777).toBe(0o600);
    expect(await readFile(join(s.root, 'forge', 'db', 'forgejo.db'), 'utf8')).toBe('db'); // the old copy stays
    const manifest = JSON.parse(await readFile(join(to, STORAGE_MOVE_MANIFEST), 'utf8'));
    expect(manifest.files).toHaveLength(3);
    const settings = JSON.parse(await readFile(s.settingsFile, 'utf8'));
    expect(settings).toEqual({ startMode: 'manual', storage: { root: to } });
  });

  it('pauses every writer while it runs (the marker), and clears it after', async () => {
    const s = await seed();
    const guard = createStorageGuard({ home: s.home, stat: sameDisk });
    let seenDuring: string | null = null;
    const mover = createStorageMover({
      home: s.home,
      configFile: s.configFile,
      exec: execWithRoom(),
      stat: sameDisk,
      fsck: async () => ({ ok: true }),
      mirrorsIdle: async () => {
        seenDuring = await guard.blocked(['mirrors']);
      },
    });
    const to = join(base, 'ext', 'Git');
    await mover.move(to);
    expect(seenDuring).toBe(`storage move in progress to ${to}`);
    expect(await guard.blocked(['mirrors'])).toBeNull();
  });

  it('a failed verify leaves the root where it was, removes the partial copy, restarts the forge', async () => {
    const s = await seed();
    const events: string[] = [];
    const mover = createStorageMover({
      home: s.home,
      configFile: s.configFile,
      exec: execWithRoom(),
      stat: sameDisk,
      fsck: async () => ({ ok: false, message: 'missing blob' }),
      forge: { running: async () => true, stop: async () => void events.push('stop'), start: async () => void events.push('start') },
    });
    const to = join(base, 'ext', 'Git');
    await expect(mover.move(to)).rejects.toThrow(/did not verify: .*missing blob/);
    expect(events).toEqual(['stop', 'start']);
    await expect(stat(to)).rejects.toThrow();
    expect(JSON.parse(await readFile(s.settingsFile, 'utf8'))).toEqual({ startMode: 'manual' });
  });

  it('clears a crashed move only when its process is gone', async () => {
    const s = await seed();
    await writeFile(s.settingsFile, JSON.stringify({ startMode: 'manual', storage: { moving: { to: '/Volumes/X', startedAt: 'then', pid: 4242 } } }));
    const live = createStorageMover({ home: s.home, configFile: s.configFile, exec: execWithRoom(), alive: () => true });
    await expect(live.clear()).rejects.toThrow(/still running/);
    const dead = createStorageMover({ home: s.home, configFile: s.configFile, exec: execWithRoom(), alive: () => false });
    await dead.clear();
    expect(JSON.parse(await readFile(s.settingsFile, 'utf8'))).toEqual({ startMode: 'manual' });
  });
});
