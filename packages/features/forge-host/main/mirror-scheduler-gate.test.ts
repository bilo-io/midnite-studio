import { describe, expect, it } from 'vitest';

import { MirrorConfigSchema } from './mirror-config';
import { createMirrorScheduler } from './mirror-scheduler';

const repo = (name: string) => ({ host: 'a.com', owner: 'o', repo: name, url: `https://a.com/o/${name}` });

/** Phase 119 Theme J.3/J.5: the storage gate pauses a run, records nothing, and lets it run once cleared. */
function harness(gate: () => Promise<string | null>) {
  const cfg = MirrorConfigSchema.parse({ interval: 'daily', repos: [repo('one'), repo('two')] });
  const log: string[] = [];
  const scheduler = createMirrorScheduler({
    gate,
    load: async () => cfg,
    record: async (r) => void log.push(`record ${r.key}`),
    refresh: async (r) => {
      log.push(`refresh ${r.repo}`);
      return { key: `a.com/o/${r.repo}`, status: 'ok', at: new Date(0).toISOString(), incremental: false, refs: 1 };
    },
    warn: (m) => log.push(`warn ${m}`),
    now: () => 0,
    setTimer: () => 1,
    clearTimer: () => {},
  });
  return { scheduler, log };
}

describe('mirror scheduler storage gate', () => {
  it('pauses the whole run while the gate gives a reason, recording nothing', async () => {
    const h = harness(async () => 'volume offline: /Volumes/Ext (mirrors)');
    expect(await h.scheduler.runNow()).toEqual([]);
    expect(h.log).toEqual(['warn mirrors paused: volume offline: /Volumes/Ext (mirrors)']);
  });

  it('stops the lane when the drive goes mid-run, and keeps what already ran', async () => {
    let calls = 0;
    // run-level check, repo one, repo two (unplugged by then)
    const h = harness(async () => (++calls >= 3 ? 'volume offline: /Volumes/Ext (mirrors)' : null));
    const results = await h.scheduler.runNow();
    expect(results.map((r) => r.key)).toEqual(['a.com/o/one']);
    expect(h.log).toEqual(['refresh one', 'record a.com/o/one']);
  });

  it('pauses when the gate itself fails: not knowing is not a licence to write', async () => {
    const h = harness(async () => {
      throw new Error('settings unreadable');
    });
    expect(await h.scheduler.runNow()).toEqual([]);
    expect(h.log[0]).toMatch(/paused: storage check failed: settings unreadable/);
  });

  it('runs as before with a gate that never objects', async () => {
    const h = harness(async () => null);
    expect((await h.scheduler.runNow()).map((r) => r.key)).toEqual(['a.com/o/one', 'a.com/o/two']);
  });
});
