// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { Forge } from '@midnite/studio-shared';

import {
  FORGE_LOCAL_POLL_MS,
  FORGE_POLL_MS,
  ForgePoller,
  type ForgePollerDeps,
  type PollOutcome,
  computeForgePollGateOpen,
  hashProjection,
  looksRateLimited,
  nextForgePollBackoffMs,
} from './forge-poller';

const FORGE: Forge = { kind: 'github', host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio' };

function makeDeps(overrides: Partial<ForgePollerDeps> = {}) {
  const intervals = new Map<string, () => void>();
  let now = 0;
  let seq = 0;

  const changed: Array<{ repoId: string; kind: string }> = [];
  const status: Array<{ repoId: string; backoffUntil: number | null; error: string | null }> = [];

  const deps: ForgePollerDeps = {
    now: () => now,
    setInterval: (fn) => {
      const handle = `t${seq++}`;
      intervals.set(handle, fn);
      return handle;
    },
    clearInterval: (handle) => {
      intervals.delete(handle as string);
    },
    anyWindowVisible: () => true,
    idleState: () => 'active',
    resolveForge: async () => FORGE,
    poll: async (): Promise<PollOutcome> => ({ ok: true, hash: 'same' }),
    broadcastChanged: (repoId, kind) => changed.push({ repoId, kind }),
    broadcastSyncStatus: (event) => status.push(event),
    log: Object.assign(vi.fn(), { info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
    ...overrides,
  };

  return {
    deps,
    intervals,
    changed,
    status,
    advance: (ms: number) => {
      now += ms;
    },
    fireAll: () => {
      for (const fn of [...intervals.values()]) fn();
    },
  };
}

describe('nextForgePollBackoffMs', () => {
  it('starts at the base and doubles, capped at the ceiling', () => {
    expect(nextForgePollBackoffMs(0)).toBe(30_000);
    expect(nextForgePollBackoffMs(30_000)).toBe(60_000);
    expect(nextForgePollBackoffMs(10 * 60_000)).toBe(10 * 60_000);
  });
});

describe('looksRateLimited', () => {
  it('matches a 403/rate-limit message and nothing else', () => {
    expect(looksRateLimited('API rate limit exceeded for user ID 123.')).toBe(true);
    expect(looksRateLimited('HTTP 403: Forbidden')).toBe(true);
    expect(looksRateLimited('Could not resolve host')).toBe(false);
  });
});

describe('hashProjection', () => {
  it('is stable for identical input and differs when content differs', () => {
    const a = hashProjection([{ id: '1', status: 'completed' }]);
    const b = hashProjection([{ id: '1', status: 'completed' }]);
    const c = hashProjection([{ id: '1', status: 'in_progress' }]);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('computeForgePollGateOpen', () => {
  it('is open only when some window is visible and the machine is not idle/locked — no enable flag of its own', () => {
    const base = { anyWindowVisible: true, idleState: 'active' as const };
    expect(computeForgePollGateOpen(base)).toBe(true);
    expect(computeForgePollGateOpen({ ...base, anyWindowVisible: false })).toBe(false);
    expect(computeForgePollGateOpen({ ...base, idleState: 'idle' })).toBe(false);
    expect(computeForgePollGateOpen({ ...base, idleState: 'locked' })).toBe(false);
    expect(computeForgePollGateOpen({ ...base, idleState: 'unknown' })).toBe(true);
  });
});

describe('ForgePoller', () => {
  it('no visible window means a tick never polls, even with an active subscriber', async () => {
    const poll = vi.fn<() => Promise<PollOutcome>>(async () => ({ ok: true, hash: 'x' }));
    const { deps, fireAll } = makeDeps({ poll, anyWindowVisible: () => false });
    const poller = new ForgePoller(deps);

    poller.subscribe('repo-a', 'runs', 1);
    await Promise.resolve();
    fireAll();
    await Promise.resolve();

    expect(poll).not.toHaveBeenCalled();
  });


  it('starts polling on the first subscriber and stops on the last unsubscribe', () => {
    const { deps, intervals } = makeDeps();
    const poller = new ForgePoller(deps);

    poller.subscribe('repo-a', 'runs', 1);
    expect(intervals.size).toBe(1);
    expect(poller.activeKeyCountForTests()).toBe(1);

    // A second subscriber to the SAME key does not start a second timer.
    poller.subscribe('repo-a', 'runs', 2);
    expect(intervals.size).toBe(1);

    poller.unsubscribe('repo-a', 'runs', 1);
    expect(intervals.size).toBe(1); // window 2 still subscribed

    poller.unsubscribe('repo-a', 'runs', 2);
    expect(intervals.size).toBe(0);
    expect(poller.activeKeyCountForTests()).toBe(0);
  });

  it('a window closing drops every key it was subscribed to', () => {
    const { deps, intervals } = makeDeps();
    const poller = new ForgePoller(deps);

    poller.subscribe('repo-a', 'runs', 1);
    poller.subscribe('repo-a', 'pulls', 1);
    poller.subscribe('repo-b', 'issues', 1);
    expect(intervals.size).toBe(3);

    poller.dropWindow(1);
    expect(intervals.size).toBe(0);
  });

  it('an unchanged hash emits nothing; a changed hash pings once', async () => {
    let hash = 'v1';
    const poll = vi.fn<() => Promise<PollOutcome>>(async () => ({ ok: true, hash }));
    const { deps, fireAll, changed } = makeDeps({ poll });
    const poller = new ForgePoller(deps);

    poller.subscribe('repo-a', 'runs', 1); // immediate poll on first subscriber
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).toHaveLength(0); // first poll only seeds lastHash

    fireAll();
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).toHaveLength(0); // same hash, no ping

    hash = 'v2';
    fireAll();
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).toEqual([{ repoId: 'repo-a', kind: 'runs' }]);
  });

  it('onChanged (Theme H) notifies a non-window listener alongside broadcastChanged, exactly once per real change', async () => {
    let hash = 'v1';
    const poll = vi.fn<() => Promise<PollOutcome>>(async () => ({ ok: true, hash }));
    const { deps, fireAll } = makeDeps({ poll });
    const poller = new ForgePoller(deps);
    const seen: Array<{ repoId: string; kind: string }> = [];
    const unsubscribe = poller.onChanged((repoId, kind) => seen.push({ repoId, kind }));

    poller.subscribe('repo-a', 'pulls', -1); // a reserved sentinel id, never a real window id
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toHaveLength(0); // the seeding poll is not a change

    fireAll();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toHaveLength(0); // same hash, still nothing

    hash = 'v2';
    fireAll();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toEqual([{ repoId: 'repo-a', kind: 'pulls' }]);

    unsubscribe();
    hash = 'v3';
    fireAll();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toHaveLength(1); // unsubscribed — no further notifications
  });

  it('a rate-limit response backs off and reports backoffUntil', async () => {
    const poll = vi.fn<() => Promise<PollOutcome>>(async () => ({
      ok: false,
      message: 'API rate limit exceeded',
      rateLimited: true,
    }));
    const { deps, status } = makeDeps({ poll });
    const poller = new ForgePoller(deps);

    poller.subscribe('repo-a', 'issues', 1);
    await Promise.resolve();
    await Promise.resolve();

    expect(status.at(-1)).toMatchObject({ repoId: 'repo-a', error: 'API rate limit exceeded' });
    expect(status.at(-1)?.backoffUntil).toBeGreaterThan(0);
  });

  it('no GitHub remote is a no-op, not a failure', async () => {
    const poll = vi.fn<() => Promise<PollOutcome>>(async () => ({ ok: true, hash: 'x' }));
    const { deps, status } = makeDeps({ poll, resolveForge: async () => null });
    const poller = new ForgePoller(deps);

    poller.subscribe('repo-a', 'projects', 1);
    await Promise.resolve();
    await Promise.resolve();

    expect(poll).not.toHaveBeenCalled();
    expect(status).toHaveLength(0);
  });

  it('polls a repo with a local forge fast, and its GitHub forge at most once a minute (Phase 119 F)', async () => {
    const LOCAL: Forge = { kind: 'forgejo', host: '127.0.0.1:3000', owner: 'bilo-io', repo: 'midnite-studio' };
    const hashes: Record<string, string> = { 'github.com': 'g1', '127.0.0.1:3000': 'l1' };
    const poll = vi.fn<(forge: Forge) => Promise<PollOutcome>>(async (forge) => ({ ok: true, hash: hashes[forge.host]! }));
    const intervalsMs: number[] = [];
    const base = makeDeps({ poll, resolveForges: async () => [FORGE, LOCAL] });
    const deps = { ...base.deps, setInterval: (fn: () => void, ms: number) => (intervalsMs.push(ms), base.deps.setInterval(fn, ms)) };
    const poller = new ForgePoller(deps);
    const flush = async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    };

    poller.subscribe('repo-a', 'runs', 1);
    await flush();
    expect(intervalsMs).toEqual([FORGE_POLL_MS, FORGE_LOCAL_POLL_MS]); // re-armed once a local forge is seen
    expect(base.intervals.size).toBe(1);
    expect(poll.mock.calls.map((c) => c[0].host)).toEqual(['github.com', '127.0.0.1:3000']);

    // 15 s later: only the local forge is polled; its change pings once.
    base.advance(FORGE_LOCAL_POLL_MS);
    hashes['127.0.0.1:3000'] = 'l2';
    base.fireAll();
    await flush();
    expect(poll.mock.calls.map((c) => c[0].host).slice(2)).toEqual(['127.0.0.1:3000']);
    expect(base.changed).toEqual([{ repoId: 'repo-a', kind: 'runs' }]);

    // A minute on: GitHub is due again, and its change pings too.
    base.advance(FORGE_POLL_MS);
    hashes['github.com'] = 'g2';
    base.fireAll();
    await flush();
    expect(poll.mock.calls.map((c) => c[0].host).slice(3)).toEqual(['github.com', '127.0.0.1:3000']);
    expect(base.changed).toHaveLength(2);
  });

  it('a failing forge neither hides the other forge\'s change nor stalls it (Phase 119 F)', async () => {
    const LOCAL: Forge = { kind: 'forgejo', host: '127.0.0.1:3000', owner: 'bilo-io', repo: 'midnite-studio' };
    let local = 'l1';
    let githubFails = false;
    const poll = vi.fn<(forge: Forge) => Promise<PollOutcome>>(async (forge) =>
      forge.host === 'github.com' ? (githubFails ? { ok: false, message: 'API rate limit exceeded', rateLimited: true } : { ok: true, hash: 'g' }) : { ok: true, hash: local },
    );
    const base = makeDeps({ poll, resolveForges: async () => [FORGE, LOCAL] });
    const poller = new ForgePoller(base.deps);
    const flush = async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    };
    poller.subscribe('repo-a', 'runs', 1);
    await flush();

    // A minute on, GitHub is due and rate-limited while the local forge changed: the change still pings.
    base.advance(FORGE_POLL_MS);
    githubFails = true;
    local = 'l2';
    base.fireAll();
    await flush();
    expect(base.changed).toEqual([{ repoId: 'repo-a', kind: 'runs' }]);
    expect(base.status.at(-1)).toMatchObject({ error: 'API rate limit exceeded' });

    // 15 s later the local forge is polled again; GitHub sits out its own backoff.
    const before = poll.mock.calls.length;
    base.advance(FORGE_LOCAL_POLL_MS);
    local = 'l3';
    base.fireAll();
    await flush();
    expect(poll.mock.calls.slice(before).map((c) => c[0].host)).toEqual(['127.0.0.1:3000']);
    expect(base.changed).toHaveLength(2);
  });
});

