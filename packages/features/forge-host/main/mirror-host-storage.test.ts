import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MirrorConfigSchema, saveMirrorConfig } from './mirror-config';
import { createMirrorHost } from './mirror-host';
import type { MirrorResult } from './mirror-refresh';

const repo = { host: 'github.com', owner: 'o', repo: 'r', url: 'https://github.com/o/r.git' };
const flush = () => new Promise((res) => setImmediate(res));

/** Phase 119 Theme J.3: a host whose drive is unplugged pauses, watches, and runs what is due once it is back. */
describe('mirror host on an unplugged drive', () => {
  it('pauses, arms one watch, and refreshes when the drive returns', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-host-storage-'));
    const configFile = join(dir, 'mirrors.json');
    await saveMirrorConfig(configFile, MirrorConfigSchema.parse({ root: join(dir, 'm'), interval: 'daily', repos: [repo], picked: true }));
    let reason: string | null = 'volume offline: /Volumes/Ext (mirrors)';
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const refreshed: string[] = [];
    // The replugged run reads the config and storage layout from disk first, so it is awaited, not counted in
    // event-loop turns: real fs I/O on a loaded runner outlasts any fixed number of setImmediate flushes.
    let ranOnce!: () => void;
    const ran = new Promise<void>((res) => (ranOnce = res));
    const host = createMirrorHost({
      configFile,
      resolve: async () => null,
      warn: () => undefined,
      storage: { blocked: async () => reason },
      storageWatchMs: 1234,
      setTimer: (fn, ms) => (timers.push({ fn, ms }), timers.length),
      clearTimer: () => undefined,
      refresh: async (o): Promise<MirrorResult> => {
        refreshed.push(o.repo.repo);
        ranOnce();
        return { key: 'github.com/o/r', status: 'ok', at: new Date().toISOString(), incremental: false, refs: 1 };
      },
    });

    await host.start();
    expect(refreshed).toEqual([]);
    const watches = timers.filter((t) => t.ms === 1234);
    expect(watches).toHaveLength(1);

    // Still offline: the watch re-arms and nothing runs.
    watches[0]!.fn();
    await flush();
    expect(refreshed).toEqual([]);
    expect(timers.filter((t) => t.ms === 1234)).toHaveLength(2);

    // Replugged: the next look reschedules, and the due repo refreshes.
    reason = null;
    timers.filter((t) => t.ms === 1234)[1]!.fn();
    await ran;
    expect(refreshed).toEqual(['r']);
    host.stop();
  });

  it('arms no watch when nothing blocks (every default install)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-host-storage-'));
    const configFile = join(dir, 'mirrors.json');
    await saveMirrorConfig(configFile, MirrorConfigSchema.parse({ root: join(dir, 'm'), interval: 'manual', repos: [repo], picked: true }));
    const timers: number[] = [];
    const host = createMirrorHost({
      configFile,
      resolve: async () => null,
      storage: { blocked: async () => null },
      storageWatchMs: 1234,
      setTimer: (_fn, ms) => (timers.push(ms), timers.length),
      clearTimer: () => undefined,
      refresh: async (): Promise<MirrorResult> => ({ key: 'github.com/o/r', status: 'ok', at: new Date().toISOString(), incremental: false, refs: 1 }),
    });
    await host.start();
    await host.runNow();
    expect(timers).not.toContain(1234);
    host.stop();
  });
});
