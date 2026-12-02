import { describe, expect, it, vi } from 'vitest';

import type { AgentRunVerdict, LoopDriverArm, LoopDriverIterationEvent, LoopRunRecord } from '@midnite/studio-shared';

import { createLoopDriver, type LoopDriverHost } from './loop-driver';

/**
 * Phase 94 Theme C: the driver with an injected clock and ledger. The host
 * stands in for the arming window: `send` records each iteration it is asked
 * for, and the test plays the renderer by appending the run it would record.
 */

const local = (d: number, h: number, mi = 0): number => new Date(2026, 11, d, h, mi).getTime(); // Dec 2026; the 2nd is a Wednesday

function harness(start: number, over: Partial<LoopDriverArm> = {}) {
  let now = start;
  const runs: LoopRunRecord[] = [];
  const sent: LoopDriverIterationEvent[] = [];
  let alive = true;
  const intervals: { fn: () => void; ms: number }[] = [];
  const driver = createLoopDriver({
    now: () => now,
    setInterval: (fn, ms) => {
      intervals.push({ fn, ms });
      return intervals.length;
    },
    clearInterval: vi.fn(),
    listRuns: async () => [...runs],
    homeDir: '/Users/alice',
    dispatchTimeoutMs: 120_000,
  });
  const host: LoopDriverHost = { alive: () => alive, send: (event) => sent.push(event) };
  const req: LoopDriverArm = {
    loopId: 'automate',
    repoId: 'repo-1',
    cwd: '/repo',
    title: 'Automate',
    composedPrompt: '/loop /midnite-build',
    checkedModifierIds: [],
    agentId: 'claude',
    command: 'claude',
    extraArgs: [],
    verifySuiteId: 'app::test',
    schedule: null,
    maxIterations: 0,
    stopOn: 'never',
    ...over,
  };
  let seq = 0;
  /** The renderer recording the iteration it just started, and the pty ending with a verdict. */
  const record = (verdict?: AgentRunVerdict, status: LoopRunRecord['status'] = 'exited') => {
    seq += 1;
    runs.push({
      id: `r${seq}`,
      loopId: req.loopId,
      sessionId: `s${seq}`,
      startedAt: now,
      composedPrompt: sent.at(-1)?.prompt ?? req.composedPrompt,
      checkedModifierIds: [],
      status,
      repoId: req.repoId,
      verifySuiteId: 'app::test',
      ...(status === 'running' ? {} : { endedAt: now }),
      ...(verdict ? { verdict } : {}),
    });
  };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    driver,
    req,
    runs,
    sent,
    record,
    intervals,
    flush,
    arm: async () => {
      driver.arm(req, host);
      await flush();
    },
    advance: async (ms: number) => {
      now += ms;
      await driver.tick(req.loopId);
    },
    kill: () => {
      alive = false;
    },
    state: () => driver.states().find((s) => s.loopId === req.loopId),
  };
}

const verdict = (outcome: AgentRunVerdict['outcome'], over: Partial<AgentRunVerdict> = {}): AgentRunVerdict => ({
  checkedAt: 1,
  suiteId: 'app::test',
  outcome,
  passed: 1,
  failed: outcome === 'fail' ? 1 : 0,
  skipped: 0,
  durationMs: 1,
  failures: outcome === 'fail' ? [{ name: 'adds', file: 'a.test.ts', message: 'boom at /Users/alice/x' }] : [],
  ...over,
});

describe('the loop driver', () => {
  it('starts the first iteration on arm and owns one interval for the loop', async () => {
    const h = harness(local(2, 10));
    await h.arm();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ loopId: 'automate', prompt: '/loop /midnite-build', verifySuiteId: 'app::test' });
    expect(h.intervals).toHaveLength(1);
    expect(h.state()).toMatchObject({ status: 'armed', iterations: 1 });
  });

  it('already running → waits, and starts a fresh session once the iteration and its Check are done', async () => {
    const h = harness(local(2, 10));
    await h.arm();
    h.record(undefined, 'running');
    await h.advance(30_000);
    expect(h.sent).toHaveLength(1);
    expect(h.state()?.reason).toBe('running');
    // Ended, Check still running.
    h.runs[0] = { ...h.runs[0]!, status: 'exited', endedAt: h.runs[0]!.startedAt + 30_000 };
    await h.advance(30_000);
    expect(h.sent).toHaveLength(1);
    expect(h.state()?.reason).toBe('checking');
    h.runs[0] = { ...h.runs[0]!, verdict: verdict('pass') };
    await h.advance(30_000);
    expect(h.sent).toHaveLength(2);
  });

  it('re-prompts with the redacted failure block after a failed Check', async () => {
    const h = harness(local(2, 10));
    await h.arm();
    h.record(verdict('fail'));
    await h.advance(30_000);
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1]!.prompt).toContain('/loop /midnite-build\n\n');
    expect(h.sent[1]!.prompt).toContain('- adds (a.test.ts)');
    expect(h.sent[1]!.prompt).toContain('boom at ~/x');
    expect(h.sent[1]!.prompt).not.toContain('/Users/alice');
  });

  it('until-green stops on the first pass', async () => {
    const h = harness(local(2, 10), { stopOn: 'pass' });
    await h.arm();
    h.record(verdict('fail'));
    await h.advance(30_000);
    h.record(verdict('pass'));
    await h.advance(30_000);
    expect(h.sent).toHaveLength(2);
    expect(h.state()).toMatchObject({ status: 'stopped', reason: 'passed' });
  });

  it('stops after the failure streak', async () => {
    const h = harness(local(2, 10));
    await h.arm();
    for (let i = 0; i < 3; i += 1) {
      h.record(verdict('fail'));
      await h.advance(30_000);
    }
    expect(h.sent).toHaveLength(3);
    expect(h.state()).toMatchObject({ status: 'stopped', reason: 'failure-streak' });
  });

  it('stops at max iterations', async () => {
    const h = harness(local(2, 10), { maxIterations: 2 });
    await h.arm();
    h.record(verdict('pass'));
    await h.advance(30_000);
    h.record(verdict('pass'));
    await h.advance(30_000);
    expect(h.sent).toHaveLength(2);
    expect(h.state()).toMatchObject({ status: 'stopped', reason: 'max-iterations' });
  });

  it('waits outside the window and starts when it opens', async () => {
    const schedule = { enabled: true, from: '09:00', to: '17:00', frequency: 'continuous' as const, days: undefined };
    const h = harness(local(2, 8, 59), { schedule });
    await h.arm();
    expect(h.sent).toHaveLength(0);
    expect(h.state()?.reason).toBe('outside-window');
    await h.advance(60_000);
    expect(h.sent).toHaveLength(1);
  });

  it('rolls over a weekday: Friday-only waits all Saturday and starts on Friday again', async () => {
    const schedule = { enabled: true, from: '09:00', to: '09:00', frequency: 'continuous' as const, days: ['fri' as const] };
    const h = harness(local(5, 10), { schedule }); // Saturday
    await h.arm();
    expect(h.sent).toHaveLength(0);
    await h.advance(local(6, 10) - local(5, 10)); // Sunday
    expect(h.sent).toHaveLength(0);
    await h.advance(local(11, 0, 1) - local(6, 10)); // the next Friday, just past midnight
    expect(h.sent).toHaveLength(1);
  });

  it('respects the cadence between iteration starts', async () => {
    const schedule = { enabled: true, from: '00:00', to: '00:00', frequency: 'hourly' as const, days: undefined };
    const h = harness(local(2, 10), { schedule });
    await h.arm();
    h.record(verdict('pass'));
    await h.advance(30 * 60_000);
    expect(h.sent).toHaveLength(1);
    expect(h.state()?.reason).toBe('cadence');
    await h.advance(30 * 60_000);
    expect(h.sent).toHaveLength(2);
  });

  it('refuses to start with no session host, and records the loop abandoned', async () => {
    const h = harness(local(2, 10));
    h.kill();
    await h.arm();
    expect(h.sent).toHaveLength(0);
    expect(h.state()).toMatchObject({ status: 'abandoned', reason: 'no-session-host' });
  });

  it('abandons a loop whose host never records the iteration it was asked for', async () => {
    const h = harness(local(2, 10));
    await h.arm();
    await h.advance(60_000);
    expect(h.state()?.status).toBe('armed');
    await h.advance(60_000);
    expect(h.state()).toMatchObject({ status: 'abandoned', reason: 'host-did-not-start' });
    expect(h.sent).toHaveLength(1);
  });

  it('disarm stops the interval and keeps the state listed until re-armed', async () => {
    const h = harness(local(2, 10));
    await h.arm();
    h.driver.disarm('automate');
    expect(h.state()).toMatchObject({ status: 'disarmed' });
    h.record(verdict('pass'));
    await h.advance(30_000);
    expect(h.sent).toHaveLength(1);
  });
});
