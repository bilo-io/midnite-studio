import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LoopRunRecord } from '@midnite/studio-shared';

import {
  configureLoopRuns,
  listLoopRuns,
  noteSessionExit,
  setGuardSummaryProvider,
  setLoopRunVerdict,
  setLoopRunVerifier,
  startLoopRun,
  stopLoopRun,
} from './loop-runs';
import { MAX_STORED_LOOP_RUNS, type LoopRunsStore } from '@midnite/studio-runtime';

/** A store over an array, so a test can seed what "the last launch left". */
function fakeStore(seed: LoopRunRecord[] = []): LoopRunsStore & { saved: LoopRunRecord[][] } {
  const saved: LoopRunRecord[][] = [];
  return {
    saved,
    load: async () => seed,
    save: async (runs) => {
      saved.push([...runs]);
    },
  };
}

const configure = (store: LoopRunsStore) => configureLoopRuns(store, () => null);

const record = (over: Partial<LoopRunRecord> = {}): LoopRunRecord => ({
  id: 'r1',
  loopId: 'automate',
  sessionId: 's1',
  startedAt: 1,
  composedPrompt: '/loop /midnite-create',
  checkedModifierIds: [],
  status: 'running',
  ...over,
});

beforeEach(() => {
  vi.restoreAllMocks();
  setLoopRunVerifier(null);
});

describe('startLoopRun', () => {
  it('mints the record in main — the renderer supplies neither id nor clock', async () => {
    configure(fakeStore());
    const run = await startLoopRun({
      loopId: 'medic',
      sessionId: 's-medic',
      composedPrompt: '/loop /pr-review',
      checkedModifierIds: ['auto-approve'],
    });

    expect(run.id).toBeTruthy();
    expect(run.status).toBe('running');
    expect(run.startedAt).toBeGreaterThan(0);
    expect(await listLoopRuns()).toEqual([run]);
  });

  it('records findingsSummary when provided on start (Phase 122 Theme A)', async () => {
    configure(fakeStore());
    const summary = { critical: 1, high: 2, medium: 0, low: 0, info: 0, total: 3 };
    const run = await startLoopRun({
      loopId: 'guard',
      sessionId: 's-guard',
      composedPrompt: '/loop /midnite-address-issue',
      checkedModifierIds: ['fix-findings'],
      findingsSummary: summary,
    });

    expect(run.findingsSummary).toEqual(summary);
    expect((await listLoopRuns())[0]?.findingsSummary).toEqual(summary);
  });

  it('fills a Guard run\'s findingsSummary from the latest sweep, and only for Guard', async () => {
    configure(fakeStore());
    const summary = { critical: 0, high: 1, medium: 0, low: 0, info: 0, total: 1 };
    setGuardSummaryProvider(async () => summary);
    try {
      const base = { sessionId: 's', composedPrompt: '/loop x', checkedModifierIds: [] };
      expect((await startLoopRun({ ...base, loopId: 'guard' })).findingsSummary).toEqual(summary);
      expect((await startLoopRun({ ...base, loopId: 'medic', sessionId: 's2' })).findingsSummary).toBeUndefined();
    } finally {
      setGuardSummaryProvider(null);
    }
  });
});

describe('the in-memory ledger is capped, not just the disk copy (Phase 45 Theme D)', () => {
  it('never holds more than MAX_STORED_LOOP_RUNS records, even mid-session with no reload', async () => {
    configure(fakeStore());

    for (let i = 0; i < MAX_STORED_LOOP_RUNS + 10; i += 1) {
      await startLoopRun({
        loopId: 'automate',
        sessionId: `s-${i}`,
        composedPrompt: '/loop /midnite-create',
        checkedModifierIds: [],
      });
    }

    const runs = await listLoopRuns();
    expect(runs).toHaveLength(MAX_STORED_LOOP_RUNS);
    // Oldest dropped, not newest — the most recent run is always the last one started.
    expect(runs.at(-1)?.sessionId).toBe(`s-${MAX_STORED_LOOP_RUNS + 9}`);
  });
});

describe('ensureLoaded', () => {
  it('finalises a run left `running` by the last launch — its pty died with the app', async () => {
    const store = fakeStore([record({ id: 'stale' })]);
    configure(store);

    const [run] = await listLoopRuns();
    expect(run?.status).toBe('stopped');
    // And the correction is written back, not just presented.
    expect(store.saved.at(-1)?.[0]?.status).toBe('stopped');
  });

  it('leaves an already-finalised run exactly as it found it', async () => {
    const finished = record({ status: 'exited', endedAt: 9, exitCode: 0 });
    const store = fakeStore([finished]);
    configure(store);

    expect(await listLoopRuns()).toEqual([finished]);
    // Nothing to correct, so nothing is rewritten.
    expect(store.saved).toHaveLength(0);
  });
});

describe('noteSessionExit', () => {
  it('finalises the run that session was hosting, carrying the exit code', async () => {
    configure(fakeStore());
    const run = await startLoopRun({
      loopId: 'watchdog',
      sessionId: 's-watchdog',
      composedPrompt: '/loop /midnite-address-issue',
      checkedModifierIds: [],
    });

    noteSessionExit('s-watchdog', 3);
    await vi.waitFor(async () => {
      const [stored] = await listLoopRuns();
      expect(stored?.status).toBe('exited');
    });

    const [stored] = await listLoopRuns();
    expect(stored?.id).toBe(run.id);
    expect(stored?.exitCode).toBe(3);
    expect(stored?.endedAt).toBeGreaterThanOrEqual(stored?.startedAt ?? 0);
  });

  it('is a no-op for an ordinary terminal — it fires for EVERY pty exit', async () => {
    configure(fakeStore());
    await startLoopRun({
      loopId: 'automate',
      sessionId: 's-loop',
      composedPrompt: '/loop /midnite-create',
      checkedModifierIds: [],
    });

    noteSessionExit('s-some-shell', 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await listLoopRuns())[0]?.status).toBe('running');
  });
});

describe('a Stop racing the pty exit it causes', () => {
  it('finalises once, as stopped — the second arrival finds nothing running', async () => {
    configure(fakeStore());
    await startLoopRun({
      loopId: 'innovate',
      sessionId: 's-innovate',
      composedPrompt: '/loop /midnite-ideate',
      checkedModifierIds: [],
    });

    // Both in flight before either settles: the mutation lock is what keeps
    // the second from clobbering the first's write.
    const stopping = stopLoopRun('s-innovate');
    noteSessionExit('s-innovate', 0);
    await stopping;
    await new Promise((resolve) => setTimeout(resolve, 0));

    const runs = await listLoopRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0]?.status).toBe('stopped');
    expect(runs[0]?.exitCode).toBeUndefined();
  });

  it('stopping a session with no running record is silent', async () => {
    configure(fakeStore());
    await expect(stopLoopRun('s-nothing')).resolves.toBeUndefined();
  });
});

describe('a verifiable run\'s Check (Phase 94 Theme B)', () => {
  const verdict = {
    checkedAt: 9,
    suiteId: 'app::test',
    outcome: 'pass' as const,
    passed: 3,
    failed: 0,
    skipped: 0,
    durationMs: 5,
    failures: [],
  };

  it('runs the Check once the iteration is stopped, and writes the verdict onto the run', async () => {
    configure(fakeStore());
    const verify = vi.fn(async (req: { runId: string; repoId: string; suiteId: string }) => {
      await setLoopRunVerdict(req.runId, verdict);
    });
    setLoopRunVerifier(verify);
    const run = await startLoopRun({
      loopId: 'automate',
      sessionId: 's-build',
      composedPrompt: '/loop /midnite-build',
      checkedModifierIds: [],
      repoId: 'repo-1',
      verifySuiteId: 'app::test',
    });
    expect(run).toMatchObject({ repoId: 'repo-1', verifySuiteId: 'app::test' });
    expect(verify).not.toHaveBeenCalled();

    await stopLoopRun('s-build');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(verify).toHaveBeenCalledWith({ runId: run.id, repoId: 'repo-1', suiteId: 'app::test' });
    expect((await listLoopRuns())[0]?.verdict).toEqual(verdict);
  });

  it('runs the Check on a natural exit too', async () => {
    configure(fakeStore());
    const verify = vi.fn(async () => undefined);
    setLoopRunVerifier(verify);
    await startLoopRun({
      loopId: 'medic',
      sessionId: 's-medic',
      composedPrompt: '/loop /midnite-address-issue',
      checkedModifierIds: [],
      repoId: 'repo-1',
      verifySuiteId: 'app::test',
    });
    noteSessionExit('s-medic', 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('runs no Check for a run started without a suite — every loop before the theme', async () => {
    configure(fakeStore());
    const verify = vi.fn(async () => undefined);
    setLoopRunVerifier(verify);
    const run = await startLoopRun({
      loopId: 'automate',
      sessionId: 's-plain',
      composedPrompt: '/loop /midnite-build',
      checkedModifierIds: [],
      repoId: 'repo-1',
    });
    await stopLoopRun('s-plain');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(verify).not.toHaveBeenCalled();
    expect(run.verifySuiteId).toBeUndefined();
    expect((await listLoopRuns())[0]?.verdict).toBeUndefined();
  });

  it('drops a suite that arrives with no repository to resolve it against', async () => {
    configure(fakeStore());
    const run = await startLoopRun({
      loopId: 'automate',
      sessionId: 's-orphan',
      composedPrompt: '/loop /midnite-build',
      checkedModifierIds: [],
      verifySuiteId: 'app::test',
    });
    expect(run.verifySuiteId).toBeUndefined();
  });

  it('ignores a verdict for a run that has aged out of the ledger', async () => {
    const store = fakeStore();
    configure(store);
    await setLoopRunVerdict('gone', verdict);
    expect(store.saved).toHaveLength(0);
  });
});
