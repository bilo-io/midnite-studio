import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MIRROR_LEASE_STALE_MS,
  adoptLegacyMirrorConfig,
  createSharedMirrorHost,
  liveMirrorLease,
  readMirrorLease,
  releaseMirrorLease,
  renewMirrorLease,
  sharedMirrorFiles,
  tryAcquireMirrorLease,
} from './mirror-lease';

let dir: string;
let lockFile: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mirror-lease-'));
  lockFile = join(dir, 'git', 'mirrors.lock');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const T0 = Date.parse('2026-12-01T10:00:00Z');
const alive = (pids: number[]) => (pid: number) => pids.includes(pid);

describe('the mirror lease', () => {
  it('names one shared config and lock under the runtime directory', () => {
    expect(sharedMirrorFiles('/rt')).toEqual({ configFile: '/rt/git/mirrors.json', lockFile: '/rt/git/mirrors.lock' });
  });

  it('goes to the first app; the second, while the first lives, stays a follower', async () => {
    const isAlive = alive([1, 2]);
    expect(await tryAcquireMirrorLease({ lockFile, owner: 'studio', pid: 1, now: () => T0, isAlive })).toBe(true);
    expect(await tryAcquireMirrorLease({ lockFile, owner: 'git', pid: 2, now: () => T0 + 1000, isAlive })).toBe(false);
    expect(await readMirrorLease(lockFile)).toMatchObject({ owner: 'studio', pid: 1 });
    // The holder re-acquiring is a renew.
    expect(await tryAcquireMirrorLease({ lockFile, owner: 'studio', pid: 1, now: () => T0 + 2000, isAlive })).toBe(true);
  });

  it('is broken when the holder is dead or has not renewed within the stale window', async () => {
    await tryAcquireMirrorLease({ lockFile, owner: 'studio', pid: 1, now: () => T0, isAlive: alive([1]) });
    expect(await tryAcquireMirrorLease({ lockFile, owner: 'git', pid: 2, now: () => T0, isAlive: alive([2]) })).toBe(true);
    // pid 2 is alive but silent past the window: a third app takes it.
    const later = T0 + MIRROR_LEASE_STALE_MS + 1;
    expect(await liveMirrorLease({ lockFile, now: () => later, isAlive: alive([2, 3]) })).toBeNull();
    expect(await tryAcquireMirrorLease({ lockFile, owner: 'studio', pid: 3, now: () => later, isAlive: alive([2, 3]) })).toBe(true);
  });

  it('treats an unreadable lock as stale', async () => {
    await tryAcquireMirrorLease({ lockFile, owner: 'studio', pid: 1, now: () => T0, isAlive: alive([1]) });
    await writeFile(lockFile, 'not json');
    expect(await tryAcquireMirrorLease({ lockFile, owner: 'git', pid: 2, now: () => T0, isAlive: alive([1, 2]) })).toBe(true);
  });

  it('renews and releases only its own lease', async () => {
    const isAlive = alive([1, 2]);
    await tryAcquireMirrorLease({ lockFile, owner: 'studio', pid: 1, now: () => T0, isAlive });
    expect(await renewMirrorLease({ lockFile, owner: 'git', pid: 2 })).toBe(false);
    await releaseMirrorLease({ lockFile, owner: 'git', pid: 2 });
    expect(await readMirrorLease(lockFile)).not.toBeNull();
    expect(await renewMirrorLease({ lockFile, owner: 'studio', pid: 1, now: () => T0 + 5000 })).toBe(true);
    expect((await readMirrorLease(lockFile))?.at).toBe(new Date(T0 + 5000).toISOString());
    await releaseMirrorLease({ lockFile, owner: 'studio', pid: 1 });
    expect(await readMirrorLease(lockFile)).toBeNull();
  });
});

describe('adoptLegacyMirrorConfig', () => {
  it('copies the old per-app file once and never over a shared one', async () => {
    const legacy = join(dir, 'old.json');
    const shared = join(dir, 'git', 'mirrors.json');
    expect(await adoptLegacyMirrorConfig(shared, legacy)).toBe(false);
    await writeFile(legacy, '{"repos":[]}');
    expect(await adoptLegacyMirrorConfig(shared, legacy)).toBe(true);
    await writeFile(legacy, '{"changed":true}');
    expect(await adoptLegacyMirrorConfig(shared, legacy)).toBe(false);
    expect(await readFile(shared, 'utf8')).toBe('{"repos":[]}');
  });
});

describe('createSharedMirrorHost', () => {
  const fakeHost = () => ({ start: vi.fn(async () => undefined), stop: vi.fn(), reschedule: vi.fn(async () => undefined), runNow: vi.fn(async () => []) });
  const noTimer = { setInterval: () => null, clearInterval: () => undefined };

  it('runs exactly one scheduler between two apps, and hands over when the holder stops', async () => {
    const a = fakeHost();
    const b = fakeHost();
    const isAlive = alive([1, 2]);
    const configFile = join(dir, 'git', 'mirrors.json');
    const hostA = createSharedMirrorHost({ host: a, lockFile, configFile, owner: 'studio', pid: 1, isAlive, ...noTimer });
    const hostB = createSharedMirrorHost({ host: b, lockFile, configFile, owner: 'git', pid: 2, isAlive, ...noTimer });
    await hostA.start();
    await hostB.start();
    expect(a.start).toHaveBeenCalledTimes(1);
    expect(b.start).not.toHaveBeenCalled();
    expect(hostA.holding()).toBe(true);
    expect(hostB.holding()).toBe(false);
    // The follower's reschedule and runNow do nothing: the holder owns the runs.
    await hostB.reschedule();
    expect(await hostB.runNow()).toEqual([]);
    expect(b.reschedule).not.toHaveBeenCalled();

    hostA.stop();
    expect(a.stop).toHaveBeenCalled();
    await vi.waitFor(async () => expect(await readMirrorLease(lockFile)).toBeNull());
    await hostB.poll();
    expect(b.start).toHaveBeenCalledTimes(1);
    expect(hostB.holding()).toBe(true);
    hostB.stop();
  });

  it('reschedules when the config changes under the holder, and stops when the lease is taken', async () => {
    const a = fakeHost();
    let m = 1;
    const configFile = join(dir, 'git', 'mirrors.json');
    const host = createSharedMirrorHost({ host: a, lockFile, configFile, owner: 'studio', pid: 1, isAlive: alive([1, 9]), mtime: async () => m, ...noTimer });
    await host.start();
    await host.poll();
    expect(a.reschedule).not.toHaveBeenCalled();
    m = 2;
    await host.poll();
    expect(a.reschedule).toHaveBeenCalledTimes(1);
    await writeFile(lockFile, JSON.stringify({ owner: 'git', pid: 9, at: new Date().toISOString() }));
    await host.poll();
    expect(a.stop).toHaveBeenCalled();
    expect(host.holding()).toBe(false);
    host.stop();
  });
});
