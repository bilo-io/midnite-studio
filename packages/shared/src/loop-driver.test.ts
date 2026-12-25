import { describe, expect, it } from 'vitest';

import type { AgentRunVerdict } from './domain/agent-run';
import {
  composeIterationPrompt,
  isWithinLoopSchedule,
  LOOP_CHECK_GRACE_MS,
  LOOP_FAILURE_BLOCK_CAP,
  loopFailureFragment,
  nextAction,
  nextActionWithReason,
  stripTerminalControls,
  type LoopDriverConfig,
} from './loop-driver';
import { shellQuote } from './agent-invocation';
import type { LoopRunRecord, LoopSchedule } from './loops';

/** Phase 94 Theme C: the driver's decisions, pure — no Electron, no clock beyond `now`. */

const ARMED = Date.UTC(2026, 11, 2, 9, 0); // a Wednesday
const loop = (over: Partial<LoopDriverConfig> = {}): LoopDriverConfig => ({
  loopId: 'automate',
  armedAt: ARMED,
  maxIterations: 0,
  stopOn: 'never',
  ...over,
});

const verdict = (outcome: AgentRunVerdict['outcome'], over: Partial<AgentRunVerdict> = {}): AgentRunVerdict => ({
  checkedAt: 1,
  suiteId: 'app::test',
  outcome,
  passed: 3,
  failed: outcome === 'fail' ? 1 : 0,
  skipped: 0,
  durationMs: 10,
  failures: [],
  ...over,
});

let seq = 0;
const run = (startedAt: number, over: Partial<LoopRunRecord> = {}): LoopRunRecord => ({
  id: `r${++seq}`,
  loopId: 'automate',
  sessionId: `s${seq}`,
  startedAt,
  endedAt: startedAt + 1,
  composedPrompt: '/loop /midnite-build',
  checkedModifierIds: [],
  status: 'exited',
  ...over,
});

const schedule = (over: Partial<LoopSchedule> = {}): LoopSchedule => ({
  enabled: true,
  from: '09:00',
  to: '17:00',
  frequency: 'continuous',
  days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
  ...over,
});

/** A local-time instant, so the window maths (which reads local hours) is timezone-proof. */
const local = (y: number, mo: number, d: number, h: number, mi = 0): number => new Date(y, mo, d, h, mi).getTime();

describe('nextAction — truth table', () => {
  const now = ARMED + 60_000;
  const cases: { name: string; cfg?: Partial<LoopDriverConfig>; runs: LoopRunRecord[]; want: string; reason: string }[] = [
    { name: 'nothing run yet → start', runs: [], want: 'start', reason: 'ready' },
    { name: 'an iteration live → wait', runs: [run(ARMED, { status: 'running', endedAt: undefined })], want: 'wait', reason: 'running' },
    { name: 'ended, Check not landed → wait', runs: [run(ARMED, { verifySuiteId: 'app::test', repoId: 'r' })], want: 'wait', reason: 'checking' },
    { name: 'max iterations reached → stop', cfg: { maxIterations: 2 }, runs: [run(ARMED), run(ARMED + 1)], want: 'stop', reason: 'max-iterations' },
    { name: 'under max → start', cfg: { maxIterations: 3 }, runs: [run(ARMED), run(ARMED + 1)], want: 'start', reason: 'ready' },
    { name: '0 is unbounded', cfg: { maxIterations: 0 }, runs: Array.from({ length: 50 }, (_, i) => run(ARMED + i)), want: 'start', reason: 'ready' },
    { name: 'runs before arming do not count', cfg: { maxIterations: 1 }, runs: [run(ARMED - 5)], want: 'start', reason: 'ready' },
    { name: 'another loop’s runs do not count', cfg: { maxIterations: 1 }, runs: [run(ARMED, { loopId: 'guard' })], want: 'start', reason: 'ready' },
    { name: 'until-green: pass → stop', cfg: { stopOn: 'pass' }, runs: [run(ARMED, { verdict: verdict('pass') })], want: 'stop', reason: 'passed' },
    { name: 'until-green: fail → start again', cfg: { stopOn: 'pass' }, runs: [run(ARMED, { verdict: verdict('fail') })], want: 'start', reason: 'ready' },
    { name: 'stop on fail: fail → stop', cfg: { stopOn: 'fail' }, runs: [run(ARMED, { verdict: verdict('fail') })], want: 'stop', reason: 'failed' },
    { name: 'never: pass → start', runs: [run(ARMED, { verdict: verdict('pass') })], want: 'start', reason: 'ready' },
    {
      name: 'three fails in a row → stop',
      runs: [run(ARMED, { verdict: verdict('fail') }), run(ARMED + 1, { verdict: verdict('fail') }), run(ARMED + 2, { verdict: verdict('fail') })],
      want: 'stop',
      reason: 'failure-streak',
    },
    {
      name: 'a pass breaks the streak',
      runs: [run(ARMED, { verdict: verdict('fail') }), run(ARMED + 1, { verdict: verdict('pass') }), run(ARMED + 2, { verdict: verdict('fail') }), run(ARMED + 3, { verdict: verdict('fail') })],
      want: 'start',
      reason: 'ready',
    },
    {
      name: 'unavailable neither extends nor breaks the streak',
      runs: [
        run(ARMED, { verdict: verdict('fail') }),
        run(ARMED + 1, { verdict: verdict('unavailable', { reason: 'timed-out' }) }),
        run(ARMED + 2, { verdict: verdict('fail') }),
        run(ARMED + 3, { verdict: verdict('fail') }),
      ],
      want: 'stop',
      reason: 'failure-streak',
    },
    { name: 'a custom streak length', cfg: { failureStreak: 1 }, runs: [run(ARMED, { verdict: verdict('fail') })], want: 'stop', reason: 'failure-streak' },
  ];

  for (const c of cases) {
    it(c.name, () => {
      expect(nextActionWithReason(loop(c.cfg), c.runs, null, now)).toEqual({ action: c.want, reason: c.reason });
      expect(nextAction(loop(c.cfg), c.runs, null, now)).toBe(c.want);
    });
  }

  it('stops waiting on a Check that never reported once the grace runs out', () => {
    const ended = run(ARMED, { verifySuiteId: 'app::test', repoId: 'r', endedAt: ARMED });
    expect(nextAction(loop(), [ended], null, ARMED + LOOP_CHECK_GRACE_MS - 1)).toBe('wait');
    expect(nextAction(loop(), [ended], null, ARMED + LOOP_CHECK_GRACE_MS)).toBe('start');
  });

  it('a live iteration waits even once max iterations is reached', () => {
    const runs = [run(ARMED), run(ARMED + 1, { status: 'running', endedAt: undefined })];
    expect(nextAction(loop({ maxIterations: 2 }), runs, null, now)).toBe('wait');
  });
});

describe('nextAction — the schedule', () => {
  const wedArmed = local(2026, 11, 2, 8, 0);
  const cfg = loop({ armedAt: wedArmed });

  it('waits outside the window and starts inside it', () => {
    expect(nextActionWithReason(cfg, [], schedule(), local(2026, 11, 2, 8, 59)).reason).toBe('outside-window');
    expect(nextAction(cfg, [], schedule(), local(2026, 11, 2, 9, 0))).toBe('start');
    expect(nextAction(cfg, [], schedule(), local(2026, 11, 2, 17, 0))).toBe('wait');
  });

  it('ignores a schedule that is switched off', () => {
    expect(nextAction(cfg, [], schedule({ enabled: false }), local(2026, 11, 2, 3, 0))).toBe('start');
  });

  it('waits on a day the schedule skips', () => {
    // 2026-12-05 is a Saturday.
    expect(nextAction(cfg, [], schedule({ days: ['mon', 'tue', 'wed', 'thu', 'fri'] }), local(2026, 11, 5, 10, 0))).toBe('wait');
  });

  it('waits for the cadence to come round, then starts', () => {
    const runs = [run(local(2026, 11, 2, 10, 0))];
    const hourly = schedule({ frequency: 'hourly' });
    expect(nextActionWithReason(cfg, runs, hourly, local(2026, 11, 2, 10, 30)).reason).toBe('cadence');
    expect(nextAction(cfg, runs, hourly, local(2026, 11, 2, 11, 0))).toBe('start');
  });
});

describe('isWithinLoopSchedule', () => {
  it('treats from === to as no window', () => {
    expect(isWithinLoopSchedule(schedule({ from: '09:00', to: '09:00' }), new Date(2026, 11, 2, 3, 0))).toBe(true);
  });

  it('reads an overnight window, and gives its small hours to the day it started on', () => {
    const fridayNights = schedule({ from: '22:00', to: '06:00', days: ['fri'] });
    expect(isWithinLoopSchedule(fridayNights, new Date(2026, 11, 4, 23, 0))).toBe(true); // Fri 23:00
    expect(isWithinLoopSchedule(fridayNights, new Date(2026, 11, 5, 2, 0))).toBe(true); // Sat 02:00, Friday's night
    expect(isWithinLoopSchedule(fridayNights, new Date(2026, 11, 5, 23, 0))).toBe(false); // Sat 23:00
    expect(isWithinLoopSchedule(fridayNights, new Date(2026, 11, 4, 12, 0))).toBe(false); // Fri noon
  });

  it('reads an empty day set as no restriction, like the prompt fragment does', () => {
    expect(isWithinLoopSchedule(schedule({ days: [] }), new Date(2026, 11, 5, 10, 0))).toBe(true);
  });
});

describe('the re-prompt', () => {
  const failing = verdict('fail', {
    failed: 2,
    failures: [
      { name: 'adds', file: 'src/math.test.ts', message: 'expected 3 to be 4' },
      { name: 'env', file: null, message: 'GH_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz at /Users/alice/repo/x.ts' },
    ],
  });

  it('is the composed line unchanged when the last Check did not fail', () => {
    expect(composeIterationPrompt('/loop /x', verdict('pass'))).toBe('/loop /x');
    expect(composeIterationPrompt('/loop /x', undefined)).toBe('/loop /x');
  });

  it('redacts before it caps, so a token cut by the cap does not slip through half-whole', () => {
    const message = `${'x'.repeat(LOOP_FAILURE_BLOCK_CAP.messageChars - 14)} ghp_${'A1b2'.repeat(9)}`;
    const failing = verdict('fail', { failed: 1, failures: [{ name: 't', file: null, message }] });
    expect(composeIterationPrompt('/loop /x', failing)).not.toContain('ghp_');
  });

  it('carries the failures in a fenced block, redacted before it is composed', () => {
    const prompt = composeIterationPrompt('/loop /x', failing, '/Users/alice');
    expect(prompt.startsWith('/loop /x\n\n')).toBe(true);
    expect(prompt).toContain('```text');
    expect(prompt).toContain('- adds (src/math.test.ts)');
    expect(prompt).toContain('expected 3 to be 4');
    expect(prompt).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz');
    expect(prompt).not.toContain('/Users/alice');
    expect(prompt).toContain('~/repo/x.ts');
  });

  it('caps the count and the message length, and cannot be closed early by a fence in a message', () => {
    const many = verdict('fail', {
      failed: 15,
      failures: Array.from({ length: 15 }, (_, i) => ({ name: `t${i}`, file: null, message: i === 0 ? '```\nescape' : 'x'.repeat(2000) })),
    });
    const block = loopFailureFragment(many)!;
    expect(block).toContain('…and 5 more');
    expect(block).not.toContain('x'.repeat(LOOP_FAILURE_BLOCK_CAP.messageChars + 1));
    expect(block.match(/```/g)).toHaveLength(2);
  });

  it('strips ANSI sequences and control characters, so nothing reaches the pty but text', () => {
    const hostile = verdict('fail', {
      failures: [{ name: 'n\u0003ame', file: 'a\u001b[2Jb.ts', message: '\u001b[31mexpected\u001b[39m\u0003touch /tmp/pwn #\r\u009b31m\u0007done\tok' }],
    });
    const block = loopFailureFragment(hostile)!;
    expect(block).toContain('expectedtouch /tmp/pwn #31mdone\tok');
    expect(block).toContain('- name (ab.ts)');
    const typed = shellQuote(composeIterationPrompt('fix it', hostile));
    for (const control of ['\u0003', '\u001b', '\u009b', '\u0007', '\r']) expect(typed).not.toContain(control);
    expect(stripTerminalControls('a\nb\tc')).toBe('a\nb\tc');
  });

  it('caps a long name and file, and the whole block', () => {
    const long = verdict('fail', {
      failures: Array.from({ length: 10 }, () => ({ name: 'n'.repeat(5000), file: 'f'.repeat(5000), message: 'm'.repeat(600) })),
    });
    const block = loopFailureFragment(long)!;
    expect(block).not.toContain('n'.repeat(LOOP_FAILURE_BLOCK_CAP.labelChars + 1));
    expect(block).not.toContain('f'.repeat(LOOP_FAILURE_BLOCK_CAP.labelChars + 1));
    expect(block.length).toBeLessThan(LOOP_FAILURE_BLOCK_CAP.blockChars + 300);
  });
});

describe('nextAction — the driver’s own iteration count', () => {
  it('checks maxIterations against startedIterations when the ledger has evicted older runs', () => {
    const only = [run(ARMED + 10, { verdict: verdict('pass') })];
    expect(nextAction(loop({ maxIterations: 3 }), only, null, ARMED + 60_000)).toBe('start');
    expect(nextActionWithReason(loop({ maxIterations: 3, startedIterations: 3 }), only, null, ARMED + 60_000)).toEqual({ action: 'stop', reason: 'max-iterations' });
  });
});
