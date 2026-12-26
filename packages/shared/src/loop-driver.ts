import { z } from 'zod';

import type { AgentRunVerdict } from './domain/agent-run';
import {
  LOOP_WEEKDAYS,
  LoopModelSchema,
  LoopScheduleSchema,
  resolveLoopDays,
  type LoopFrequency,
  type LoopRunRecord,
  type LoopSchedule,
  type LoopWeekday,
} from './loops';
import { redactPaths } from './redact';

/**
 * The loop driver's pure half (Phase 94 Theme C): when the next iteration may
 * start, when the loop is done, and what the re-prompt after a failed Check
 * says. Main's `loop-driver.ts` owns the timer and the session host; every
 * decision it makes is {@link nextAction}, testable with no Electron and no
 * clock beyond `now`.
 *
 * `loopScheduleFragment` (`loops.ts`) stays in the prompt alongside this. The
 * app now enforces the window; the sentence tells the agent why it was
 * stopped. While an iteration is still a long-lived interactive CLI the agent
 * can run past a window boundary on its own, so deleting the fragment would
 * be exactly wrong.
 */

/** What ends an armed loop on a Check verdict: never, the first pass (until green), or the first fail. */
export const LoopStopOnSchema = z.enum(['never', 'pass', 'fail']);
export type LoopStopOn = z.infer<typeof LoopStopOnSchema>;

/** Failed Checks in a row that stop an armed loop whatever `stopOn` says. */
export const LOOP_DRIVER_FAILURE_STREAK = 3;

/**
 * How long an ended iteration's Check may stay unreported before the driver
 * stops waiting for it. The suite runner's own timeout is ten minutes and
 * records `unavailable`; this only covers a verifier that died without a word,
 * which would otherwise hold an armed loop on "checking" forever.
 */
export const LOOP_CHECK_GRACE_MS = 15 * 60_000;

/** A schedule's cadence as the gap between iteration starts. `continuous` is no gap. */
export const LOOP_FREQUENCY_MS: Record<LoopFrequency, number> = {
  continuous: 0,
  '1m': 60_000,
  '2m': 2 * 60_000,
  '5m': 5 * 60_000,
  '10m': 10 * 60_000,
  '15m': 15 * 60_000,
  '30m': 30 * 60_000,
  hourly: 60 * 60_000,
  '2h': 2 * 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  daily: 24 * 60 * 60_000,
};

/** What the driver knows of one armed loop. `armedAt` scopes the runs that count as its iterations. */
export type LoopDriverConfig = {
  loopId: string;
  armedAt: number;
  /** `0` is unbounded. */
  maxIterations: number;
  stopOn: LoopStopOn;
  /** Defaults to {@link LOOP_DRIVER_FAILURE_STREAK}. */
  failureStreak?: number;
  /**
   * Iterations the driver itself started since arming. When given it is what `maxIterations` is
   * checked against: the ledger is capped (`MAX_STORED_LOOP_RUNS`), so counting runs undercounts a
   * long-armed loop once its oldest iterations are evicted.
   */
  startedIterations?: number;
};

export type LoopNextAction = 'start' | 'wait' | 'stop';

export type LoopNextActionReason =
  | 'running'
  | 'checking'
  | 'max-iterations'
  | 'passed'
  | 'failed'
  | 'failure-streak'
  | 'outside-window'
  | 'cadence'
  | 'ready';

const DAY_BY_INDEX: readonly LoopWeekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':');
  return Number(h) * 60 + Number(m);
}

/**
 * Whether `now` (local time) is inside the schedule's working window.
 *
 * Neutral is inside: no schedule, one switched off, `from === to` (a user
 * mid-edit, as `loopScheduleFragment` reads it) and an empty day set all
 * restrict nothing. An overnight window (`22:00`–`06:00`) belongs to the day
 * it started on, so 02:00 on Saturday is inside a Friday-only 22:00–06:00
 * window and outside a Saturday-only one.
 */
export function isWithinLoopSchedule(schedule: LoopSchedule | null | undefined, now: Date): boolean {
  if (!schedule?.enabled) return true;
  const t = now.getHours() * 60 + now.getMinutes();
  const from = minutesOf(schedule.from);
  const to = minutesOf(schedule.to);
  const overnight = from > to;
  let inTime = true;
  let dayIndex = now.getDay();
  if (from !== to) {
    if (overnight) {
      inTime = t >= from || t < to;
      if (t < to) dayIndex = (dayIndex + 6) % 7;
    } else {
      inTime = t >= from && t < to;
    }
  }
  if (!inTime) return false;
  const days = resolveLoopDays(schedule.days);
  if (days.length === 0 || days.length === LOOP_WEEKDAYS.length) return true;
  return days.includes(DAY_BY_INDEX[dayIndex]!);
}

/** The newest Check outcomes first, skipping runs with none. */
function verdictsNewestFirst(runs: readonly LoopRunRecord[]): AgentRunVerdict[] {
  return [...runs]
    .sort((a, b) => b.startedAt - a.startedAt)
    .flatMap((run) => (run.verdict ? [run.verdict] : []));
}

/**
 * {@link nextAction} with the rule that decided it, for the driver's state and its log.
 *
 * Order matters and is the spec's: a live iteration (or one whose Check has
 * not landed) always waits — nothing is decided on half a verdict — then the
 * stop conditions, then the window, then the cadence.
 */
export function nextActionWithReason(
  loop: LoopDriverConfig,
  runs: readonly LoopRunRecord[],
  schedule: LoopSchedule | null | undefined,
  now: number,
): { action: LoopNextAction; reason: LoopNextActionReason } {
  const iterations = runs
    .filter((run) => run.loopId === loop.loopId && run.startedAt >= loop.armedAt)
    .sort((a, b) => b.startedAt - a.startedAt);
  const latest = iterations[0];

  if (iterations.some((run) => run.status === 'running')) return { action: 'wait', reason: 'running' };
  if (latest?.verifySuiteId && !latest.verdict && now - (latest.endedAt ?? latest.startedAt) < LOOP_CHECK_GRACE_MS) {
    return { action: 'wait', reason: 'checking' };
  }

  if (loop.maxIterations > 0 && (loop.startedIterations ?? iterations.length) >= loop.maxIterations) {
    return { action: 'stop', reason: 'max-iterations' };
  }

  const verdicts = verdictsNewestFirst(iterations);
  const last = latest?.verdict;
  if (loop.stopOn === 'pass' && last?.outcome === 'pass') return { action: 'stop', reason: 'passed' };
  if (loop.stopOn === 'fail' && last?.outcome === 'fail') return { action: 'stop', reason: 'failed' };

  // `unavailable` (untrusted, timed out) is no evidence either way: it neither extends nor breaks a streak.
  let streak = 0;
  for (const verdict of verdicts) {
    if (verdict.outcome === 'unavailable') continue;
    if (verdict.outcome !== 'fail') break;
    streak += 1;
  }
  if (streak >= (loop.failureStreak ?? LOOP_DRIVER_FAILURE_STREAK)) return { action: 'stop', reason: 'failure-streak' };

  if (!isWithinLoopSchedule(schedule, new Date(now))) return { action: 'wait', reason: 'outside-window' };

  const gap = schedule?.enabled ? LOOP_FREQUENCY_MS[schedule.frequency ?? 'continuous'] : 0;
  if (latest && gap > 0 && now - latest.startedAt < gap) return { action: 'wait', reason: 'cadence' };

  return { action: 'start', reason: 'ready' };
}

/** Whether an armed loop's next iteration may start now, must wait, or the loop is done. */
export function nextAction(
  loop: LoopDriverConfig,
  runs: readonly LoopRunRecord[],
  schedule: LoopSchedule | null | undefined,
  now: number,
): LoopNextAction {
  return nextActionWithReason(loop, runs, schedule, now).action;
}

/** Caps on the failure block, so one broken snapshot test cannot fill the agent's context. */
export const LOOP_FAILURE_BLOCK_CAP = { failures: 10, messageChars: 600, labelChars: 200, blockChars: 8_000 } as const;

/** CSI, OSC and other ESC sequences — Jest keeps the reporter's colours in `failureMessages`. */
// eslint-disable-next-line no-control-regex -- matching terminal controls is the point
const ANSI_ESCAPE = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;
/** Every C0 control but tab and newline, DEL, and the C1 range (an 8-bit CSI is `\u009b`). */
// eslint-disable-next-line no-control-regex -- matching terminal controls is the point
const CONTROL_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/**
 * Text from a test run made safe to type into a terminal. The prompt reaches the agent as a shell
 * argument (`shellQuote` only collapses whitespace), so a `\u0003` or an escape sequence in a failure
 * message would be read by the pty, not the model: an interrupt plus the auto-sent Return could run
 * the rest of the line as a command. So ANSI sequences go first, then every remaining control character.
 */
export function stripTerminalControls(text: string): string {
  return text.replace(ANSI_ESCAPE, '').replace(CONTROL_CHARS, '');
}

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * The failed Check as a fenced block for the next iteration's prompt, or
 * `null` when the verdict is not a fail. Control characters are stripped and
 * the text redacted before it is composed — a test failure routinely prints an
 * environment dump — so what is typed and what the ledger stores are the same.
 *
 * The fence is for the ledger and any reader of the stored prompt: `shellQuote`
 * flattens newlines on the way into the pty, so the agent sees the block as one
 * line, still bracketed by the two fence markers.
 */
export function loopFailureFragment(verdict: AgentRunVerdict | undefined, homeDir?: string): string | null {
  if (verdict?.outcome !== 'fail') return null;
  // Redact BEFORE capping: a cap that cuts a token in half leaves a stub no pattern matches.
  const clean = (text: string, max: number): string => cap(redactPaths(stripTerminalControls(text), homeDir), max);
  const shown = verdict.failures.slice(0, LOOP_FAILURE_BLOCK_CAP.failures);
  const lines = shown.map((failure) => {
    const message = clean(failure.message, LOOP_FAILURE_BLOCK_CAP.messageChars);
    const where = failure.file ? ` (${clean(failure.file, LOOP_FAILURE_BLOCK_CAP.labelChars)})` : '';
    return `- ${clean(failure.name, LOOP_FAILURE_BLOCK_CAP.labelChars)}${where}\n${message.replace(/^/gm, '  ')}`;
  });
  const more = verdict.failures.length - shown.length;
  if (more > 0) lines.push(`- …and ${more} more`);
  if (lines.length === 0) lines.push('- (the runner reported failures but named none)');
  // A fence inside the body would close ours early.
  const body = cap(redactPaths(lines.join('\n'), homeDir).replace(/```/g, "'''"), LOOP_FAILURE_BLOCK_CAP.blockChars);
  return [
    `The last iteration's check (${clean(verdict.suiteId, LOOP_FAILURE_BLOCK_CAP.labelChars)}) failed ${verdict.failed} test${verdict.failed === 1 ? '' : 's'}. Fix these first:`,
    '```text',
    body,
    '```',
  ].join('\n');
}

/** Iteration n+1's prompt: the loop's own composed line, plus the failure block when n's Check failed. */
export function composeIterationPrompt(composedPrompt: string, lastVerdict: AgentRunVerdict | undefined, homeDir?: string): string {
  const block = loopFailureFragment(lastVerdict, homeDir);
  return block === null ? composedPrompt : `${composedPrompt}\n\n${block}`;
}

// --- IPC shapes (`mstudio:loops:driver:*`) -----------------------------------

/**
 * What the renderer arms a loop with: the composed line and everything a
 * Start press would hand `startAgent`, so main can ask the session host for
 * exactly that session on every iteration.
 */
export const LoopDriverArmRequestSchema = z.object({
  loopId: z.string().min(1),
  repoId: z.string().min(1),
  cwd: z.string().min(1),
  title: z.string().min(1),
  composedPrompt: z.string().min(1),
  checkedModifierIds: z.array(z.string().min(1)),
  agentId: z.string().min(1),
  command: z.string().min(1),
  extraArgs: z.array(z.string()),
  agentProfileId: z.string().min(1).optional(),
  /** Recorded on the run when a `--model` flag went out. */
  model: LoopModelSchema.optional(),
  loopModel: z.string().min(1).optional(),
  loopEffort: z.string().min(1).optional(),
  verifySuiteId: z.string().min(1).optional(),
  schedule: LoopScheduleSchema.nullable(),
  maxIterations: z.number().int().nonnegative(),
  stopOn: LoopStopOnSchema,
});
export type LoopDriverArm = z.infer<typeof LoopDriverArmRequestSchema>;

export const LoopDriverDisarmRequestSchema = z.object({ loopId: z.string().min(1) });

export const LoopDriverStatusSchema = z.enum(['armed', 'stopped', 'disarmed', 'abandoned']);
export type LoopDriverStatus = z.infer<typeof LoopDriverStatusSchema>;

export const LoopDriverStateSchema = z.object({
  loopId: z.string().min(1),
  /** A fresh token per arm, echoed on each iteration event so a stale one (disarmed, re-armed) is dropped. */
  armId: z.string().min(1),
  status: LoopDriverStatusSchema,
  armedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative().optional(),
  /** Iterations the driver started since it was armed. */
  iterations: z.number().int().nonnegative(),
  maxIterations: z.number().int().nonnegative(),
  stopOn: LoopStopOnSchema,
  /** The rule behind the last decision — why it waits, or why it stopped. */
  reason: z.string().optional(),
});
export type LoopDriverState = z.infer<typeof LoopDriverStateSchema>;

export const LoopDriverStateResponseSchema = z.object({ drivers: z.array(LoopDriverStateSchema) });

/**
 * Main → the session host: start this iteration. The host calls its own
 * `startAgent` (a fresh session, not `\r` into the live pty) and records the
 * run with `loopRunsStart`, exactly as a Start press does.
 */
export const LoopDriverIterationEventSchema = z.object({
  loopId: z.string().min(1),
  armId: z.string().min(1),
  repoId: z.string().min(1),
  cwd: z.string().min(1),
  title: z.string().min(1),
  prompt: z.string().min(1),
  checkedModifierIds: z.array(z.string().min(1)),
  agentId: z.string().min(1),
  command: z.string().min(1),
  extraArgs: z.array(z.string()),
  agentProfileId: z.string().min(1).optional(),
  model: LoopModelSchema.optional(),
  loopModel: z.string().min(1).optional(),
  loopEffort: z.string().min(1).optional(),
  verifySuiteId: z.string().min(1).optional(),
});
export type LoopDriverIterationEvent = z.infer<typeof LoopDriverIterationEventSchema>;
