import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { failure, ok, type ForgeHostSettings, type GitOpResult } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { createForgejoLifecycle, forgejoForgeRow, forgejoRuntimeRow } from './forgejo-lifecycle';
import { forgejoSettingsStore, type ForgejoSettingsStore } from './forgejo-settings';
import type { ForgejoStatus, ForgejoSupervisor } from './forgejo-supervisor';
import type { RuntimeDetection } from './runtime-detect';

const base: ForgejoStatus = {
  state: 'idle',
  runtime: null,
  url: null,
  image: 'img@sha256:x',
  version: '15.0.12',
  port: 3939,
  owned: false,
  message: null,
  updatedAt: 0,
};

const DOCKER: RuntimeDetection = {
  probes: [{ kind: 'docker', installed: true, version: '29.8.2', ok: true, reason: null }],
  selected: 'docker',
};

/** A supervisor whose start outcomes are scripted, one per call (the last repeats). */
function fakeSupervisor(outcomes: ('ok' | 'failed' | 'no-runtime')[] = ['ok']) {
  let status: ForgejoStatus = { ...base };
  let healthy = true;
  const calls: string[] = [];
  const sup: ForgejoSupervisor = {
    status: () => status,
    exposure: () => null,
    async start(opts?: { replace?: boolean }): Promise<GitOpResult> {
      calls.push(opts?.replace === false ? 'start:keep' : 'start');
      const outcome = outcomes.length > 1 ? outcomes.shift()! : outcomes[0]!;
      if (outcome === 'ok') {
        status = { ...status, state: 'running', url: 'http://127.0.0.1:3939/', owned: true, runtime: DOCKER, message: null };
        return ok();
      }
      status = { ...status, state: outcome, url: null, owned: false, message: `${outcome}!` };
      return failure(`${outcome}!`);
    },
    async stop() {
      calls.push('stop');
      status = { ...status, state: 'stopped', url: null, owned: false };
      return ok();
    },
    checkHealth: async () => healthy,
    async release() {
      calls.push('release');
      if (!status.owned) status = { ...status, state: 'stopped', url: null };
    },
    async quit(stopOwned: boolean) {
      calls.push(stopOwned ? 'quit:stop' : 'quit:keep');
      if (status.owned && status.state === 'running') {
        if (!stopOwned) return false;
        status = { ...status, state: 'stopped', url: null, owned: false };
        return true;
      }
      status = { ...status, state: 'stopped', url: null, owned: false };
      return false;
    },
  };
  return {
    sup,
    calls,
    setHealthy: (h: boolean) => void (healthy = h),
    adopt: () => void (status = { ...status, state: 'running', url: 'http://127.0.0.1:3939/', owned: false }),
  };
}

function memorySettings(startMode: ForgeHostSettings['startMode']): ForgejoSettingsStore {
  let current: ForgeHostSettings = { startMode };
  return { load: async () => current, save: async (s) => (current = s) };
}

/** Timers run by hand: `fire()` runs every pending one. */
function manualTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let id = 0;
  return {
    setTimer: (fn: () => void, ms: number) => {
      pending.set(++id, { fn, ms });
      return id;
    },
    clearTimer: (h: unknown) => void pending.delete(h as number),
    delays: () => [...pending.values()].map((t) => t.ms),
    async fire() {
      const all = [...pending.entries()];
      pending.clear();
      for (const [, t] of all) t.fn();
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    },
  };
}

function setup(mode: ForgeHostSettings['startMode'], outcomes?: ('ok' | 'failed' | 'no-runtime')[]) {
  const f = fakeSupervisor(outcomes);
  const timers = manualTimers();
  let clock = 0;
  const lifecycle = createForgejoLifecycle({
    supervisor: f.sup,
    settings: memorySettings(mode),
    exec: async () => ({ ok: true, exitCode: 0, stdout: '', stderr: '' }),
    detect: async () => DOCKER,
    now: () => clock,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    healthEveryMs: 1_000,
  });
  return { ...f, lifecycle, timers, advance: (ms: number) => void (clock += ms) };
}

describe('forge lifecycle', () => {
  it('launch starts unless the mode is manual', async () => {
    for (const mode of ['always', 'while-open'] as const) {
      const { lifecycle, calls } = setup(mode);
      await lifecycle.launch();
      expect(calls).toEqual(['start']);
    }
    const { lifecycle, calls } = setup('manual');
    await lifecycle.launch();
    expect(calls).toEqual([]);
  });

  it('quit stops an owned forge, except in `always`', async () => {
    const a = setup('while-open');
    await a.lifecycle.launch();
    expect(await a.lifecycle.quit()).toBe(true);
    expect(a.calls).toEqual(['start', 'quit:stop']);
    expect(a.sup.status().state).toBe('stopped');

    const b = setup('always');
    await b.lifecycle.launch();
    expect(await b.lifecycle.quit()).toBe(false);
    expect(b.calls).toEqual(['start', 'quit:keep']);
    expect(b.sup.status().state).toBe('running');
  });

  it('quit releases an adopted forge without stopping it', async () => {
    const { lifecycle, calls, adopt } = setup('while-open');
    adopt();
    expect(await lifecycle.quit()).toBe(false);
    expect(calls).toEqual(['quit:stop']);
    expect(lifecycle.url()).toBeNull();
  });

  it('retries a failed start with backoff until the budget is spent', async () => {
    const { lifecycle, calls, timers } = setup('while-open', ['failed']);
    await lifecycle.launch();
    const seen: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      seen.push(...timers.delays());
      await timers.fire();
    }
    expect(seen).toEqual([5_000, 30_000, 120_000]);
    expect(calls.filter((c) => c === 'start')).toHaveLength(4);
    const rows = await lifecycle.rows();
    expect(rows.forge).toEqual({ state: 'error', message: 'failed!', retryAt: null });
  });

  it('shows when the next retry is', async () => {
    const { lifecycle } = setup('while-open', ['failed']);
    await lifecycle.launch();
    expect((await lifecycle.rows()).forge).toMatchObject({ state: 'error', retryAt: new Date(5_000).toISOString() });
  });

  it('never retries a missing runtime', async () => {
    const { lifecycle, timers } = setup('while-open', ['no-runtime']);
    await lifecycle.launch();
    expect(timers.delays()).toEqual([]);
  });

  it('the budget refills after its window, and a dashboard start resets it', async () => {
    const { lifecycle, timers, advance, calls } = setup('while-open', ['failed']);
    await lifecycle.launch();
    await timers.fire();
    await timers.fire();
    await timers.fire();
    expect(timers.delays()).toEqual([]);
    advance(11 * 60_000);
    await lifecycle.start();
    expect(timers.delays()).toEqual([5_000]);
    expect(calls.filter((c) => c === 'start')).toHaveLength(5);
  });

  it('restarts a forge that stops answering twice, once recovered it watches again', async () => {
    const { lifecycle, calls, timers, setHealthy } = setup('while-open', ['ok']);
    await lifecycle.launch();
    setHealthy(false);
    await timers.fire(); // strike 1
    expect(calls).toEqual(['start']);
    await timers.fire(); // strike 2: stop, then a restart is scheduled
    expect(calls).toEqual(['start', 'stop']);
    expect(timers.delays()).toEqual([5_000]);
    setHealthy(true);
    await timers.fire();
    expect(calls).toEqual(['start', 'stop', 'start']);
    expect(timers.delays()).toEqual([1_000]);
  });

  it('an adopted forge that stops answering is released and re-tried without replacing it', async () => {
    const { lifecycle, calls, timers, setHealthy, adopt } = setup('while-open', ['ok']);
    await lifecycle.launch();
    adopt();
    setHealthy(false);
    await timers.fire();
    await timers.fire();
    expect(calls).toEqual(['start', 'release']);
    expect(timers.delays()).toEqual([5_000]);
    await timers.fire();
    expect(calls.at(-1)).toBe('start:keep');
  });

  it('while a health restart is pending the row is an error with its retry time, not "stopped"', async () => {
    const { lifecycle, timers, setHealthy } = setup('while-open', ['ok']);
    await lifecycle.launch();
    setHealthy(false);
    await timers.fire();
    await timers.fire();
    expect((await lifecycle.rows()).forge).toMatchObject({ state: 'error', message: 'the forge stopped answering /api/healthz', retryAt: new Date(5_000).toISOString() });
  });

  it('a second failure while a restart is pending spends no more budget', async () => {
    const { lifecycle, timers } = setup('while-open', ['failed']);
    await lifecycle.launch();
    await lifecycle.launch();
    expect(timers.delays()).toEqual([5_000]);
    await timers.fire();
    expect(timers.delays()).toEqual([30_000]);
  });

  it('a dashboard stop cancels a pending restart and the health watch', async () => {
    const { lifecycle, timers } = setup('while-open', ['failed']);
    await lifecycle.launch();
    await lifecycle.stop();
    expect(timers.delays()).toEqual([]);
  });

  it('rows: runtime from detection, forge mapped from the supervisor', async () => {
    const { lifecycle } = setup('manual');
    expect(await lifecycle.rows()).toEqual({
      runtime: { state: 'detected', kind: 'docker', version: '29.8.2' },
      forge: { state: 'stopped', startMode: 'manual' },
    });
    await lifecycle.start();
    expect((await lifecycle.rows()).forge).toEqual({ state: 'running', url: 'http://127.0.0.1:3939/', port: 3939, version: '15.0.12', owned: true });
    expect(lifecycle.url()).toBe('http://127.0.0.1:3939/');
  });
});

describe('row mapping', () => {
  it('maps every in-between state to starting with a sentence', () => {
    expect(forgejoForgeRow({ ...base, state: 'pulling' }, 'manual', null)).toEqual({ state: 'starting', step: 'Pulling the pinned image' });
    expect(forgejoForgeRow({ ...base, state: 'backing-up' }, 'manual', null).state).toBe('starting');
  });

  it('a missing runtime carries every probe’s reason', () => {
    expect(
      forgejoRuntimeRow({
        probes: [
          { kind: 'apple-container', installed: false, version: null, ok: false, reason: 'Apple container is not installed.' },
          { kind: 'docker', installed: false, version: null, ok: false, reason: 'Docker is not installed.' },
        ],
        selected: null,
      }),
    ).toEqual({ state: 'missing', reason: 'Apple container is not installed. Docker is not installed.' });
  });
});

describe('settings store', () => {
  it('reads defaults when absent, saves at 0600, and keeps unknown modes out', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'forgejo-settings-'));
    try {
      const store = forgejoSettingsStore(join(dir, 'Git', 'settings.json'));
      expect(await store.load()).toEqual({ startMode: 'manual' });
      await store.save({ startMode: 'always' });
      expect(await store.load()).toEqual({ startMode: 'always' });
      expect((await stat(join(dir, 'Git', 'settings.json'))).mode & 0o777).toBe(0o600);
      await expect(store.save({ startMode: 'sometimes' } as never)).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
