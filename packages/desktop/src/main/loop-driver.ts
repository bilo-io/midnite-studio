import { randomUUID } from 'node:crypto';

import {
  composeIterationPrompt,
  nextActionWithReason,
  type LoopDriverArm,
  type LoopDriverIterationEvent,
  type LoopDriverState,
  type LoopDriverStatus,
  type LoopRunRecord,
} from '@midnite/studio-shared';

import { bindFeatureLifecycle } from './feature-gate';

/**
 * The loop driver (Phase 94 Theme C): the cadence of an armed loop, owned by
 * main rather than by English in the prompt.
 *
 * It lives here, not in the renderer, because a renderer timer stops when the
 * window is hidden (Phase 84's visibility gates) and dies with a reload — and
 * a loop's whole value is running while nobody is looking. Every decision is
 * the pure `nextAction` (`shared/loop-driver.ts`); this module owns only the
 * interval, the session host and the bookkeeping between them.
 *
 * Each iteration is a FRESH session: main asks the session host — the window
 * that armed the loop — to run its own `startAgent` with the iteration's
 * prompt, and the host records the run through `loopRunsStart` exactly as a
 * Start press does. So an iteration boundary is a boundary in the ledger, the
 * session inherits `pty-env.ts`'s `MSTUDIO_SESSION_ID` / `MSTUDIO_AGENT_ID`
 * like any other, and nothing is ever typed into a live pty.
 *
 * It refuses to spawn a session nobody can see: a host whose window is gone
 * disarms the loop as `abandoned`, the same honesty `loop-runs.ts` applies to
 * a run still `running` at boot.
 */

/** The window that armed a loop, as the driver sees it. */
export type LoopDriverHost = {
  alive: () => boolean;
  send: (event: LoopDriverIterationEvent) => void;
};

export type LoopDriverDeps = {
  now: () => number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  /** The ledger — `listLoopRuns`. */
  listRuns: () => Promise<LoopRunRecord[]>;
  /** For redacting the re-prompt; main passes `app.getPath('home')`. */
  homeDir?: string;
  onChanged?: () => void;
  log?: (message: string) => void;
  /** How often an armed loop is looked at. Default 30 s — the shortest cadence is a minute. */
  tickMs?: number;
  /** How long the host has to record an iteration it was asked for before the loop is abandoned. Default 2 min. */
  dispatchTimeoutMs?: number;
};

type Armed = {
  req: LoopDriverArm;
  host: LoopDriverHost;
  state: LoopDriverState;
  timer: unknown;
  /**
   * Set while the host has been asked for an iteration that is not in the ledger yet. It lands when
   * a run for this loop starting at or after `at` appears — by identity, not by counting runs, since
   * the capped ledger evicts its oldest run on every insert once full.
   */
  dispatched: { at: number } | null;
  ticking: boolean;
};

export type LoopDriver = {
  arm: (req: LoopDriverArm, host: LoopDriverHost) => LoopDriverState;
  disarm: (loopId: string) => void;
  states: () => LoopDriverState[];
  /** One look at one armed loop. Exposed for tests; the interval calls it otherwise. */
  tick: (loopId: string) => Promise<void>;
  disarmAll: () => void;
};

export function createLoopDriver(deps: LoopDriverDeps): LoopDriver {
  const tickMs = deps.tickMs ?? 30_000;
  const dispatchTimeoutMs = deps.dispatchTimeoutMs ?? 2 * 60_000;
  const armed = new Map<string, Armed>();
  /** Finished drivers stay listed until re-armed, so the panel can say why a loop stopped. */
  const ended = new Map<string, LoopDriverState>();

  const changed = (): void => deps.onChanged?.();

  const end = (loopId: string, status: Exclude<LoopDriverStatus, 'armed'>, reason: string): void => {
    const entry = armed.get(loopId);
    if (!entry) return;
    deps.clearInterval(entry.timer);
    armed.delete(loopId);
    ended.set(loopId, { ...entry.state, status, reason, endedAt: deps.now() });
    deps.log?.(`loop driver: ${loopId} ${status} (${reason})`);
    changed();
  };

  const iterationsOf = (entry: Armed, runs: readonly LoopRunRecord[]): LoopRunRecord[] =>
    runs
      .filter((run) => run.loopId === entry.req.loopId && run.startedAt >= entry.state.armedAt)
      .sort((a, b) => b.startedAt - a.startedAt);

  const tick = async (loopId: string): Promise<void> => {
    const entry = armed.get(loopId);
    if (!entry || entry.ticking) return;
    entry.ticking = true;
    try {
      if (!entry.host.alive()) {
        end(loopId, 'abandoned', 'no-session-host');
        return;
      }
      const runs = await deps.listRuns();
      // Disarmed while the ledger was read.
      if (armed.get(loopId) !== entry) return;
      const iterations = iterationsOf(entry, runs);
      const now = deps.now();

      if (entry.dispatched) {
        const at = entry.dispatched.at;
        if (iterations.some((run) => run.startedAt >= at)) {
          entry.dispatched = null;
        } else if (now - entry.dispatched.at >= dispatchTimeoutMs) {
          end(loopId, 'abandoned', 'host-did-not-start');
          return;
        } else {
          return;
        }
      }

      const { action, reason } = nextActionWithReason(
        {
          loopId,
          armedAt: entry.state.armedAt,
          maxIterations: entry.req.maxIterations,
          stopOn: entry.req.stopOn,
          startedIterations: entry.state.iterations,
        },
        iterations,
        entry.req.schedule,
        now,
      );
      if (action === 'stop') {
        end(loopId, 'stopped', reason);
        return;
      }
      if (action === 'wait') {
        if (entry.state.reason !== reason) {
          entry.state = { ...entry.state, reason };
          changed();
        }
        return;
      }

      const { req } = entry;
      const prompt = composeIterationPrompt(req.composedPrompt, iterations[0]?.verdict, deps.homeDir);
      entry.dispatched = { at: now };
      entry.state = { ...entry.state, iterations: entry.state.iterations + 1, reason: 'started' };
      entry.host.send({
        loopId,
        armId: entry.state.armId,
        repoId: req.repoId,
        cwd: req.cwd,
        title: req.title,
        prompt,
        checkedModifierIds: req.checkedModifierIds,
        agentId: req.agentId,
        command: req.command,
        extraArgs: req.extraArgs,
        ...(req.agentProfileId === undefined ? {} : { agentProfileId: req.agentProfileId }),
        ...(req.model === undefined ? {} : { model: req.model }),
        ...(req.loopModel === undefined ? {} : { loopModel: req.loopModel }),
        ...(req.loopEffort === undefined ? {} : { loopEffort: req.loopEffort }),
        ...(req.verifySuiteId === undefined ? {} : { verifySuiteId: req.verifySuiteId }),
      });
      changed();
    } catch (error) {
      deps.log?.(`loop driver: ${loopId} tick failed: ${String(error)}`);
    } finally {
      entry.ticking = false;
    }
  };

  const disarm = (loopId: string): void => end(loopId, 'disarmed', 'disarmed');

  return {
    arm: (req, host) => {
      disarm(req.loopId);
      ended.delete(req.loopId);
      const state: LoopDriverState = {
        loopId: req.loopId,
        armId: randomUUID(),
        status: 'armed',
        armedAt: deps.now(),
        iterations: 0,
        maxIterations: req.maxIterations,
        stopOn: req.stopOn,
      };
      const entry: Armed = { req, host, state, timer: null, dispatched: null, ticking: false };
      armed.set(req.loopId, entry);
      entry.timer = deps.setInterval(() => void tick(req.loopId), tickMs);
      changed();
      // The first look is now, not a tick from now: arming is the Start press.
      void tick(req.loopId);
      return state;
    },
    disarm,
    states: () => [...[...armed.values()].map((entry) => entry.state), ...ended.values()],
    tick,
    disarmAll: () => {
      for (const loopId of [...armed.keys()]) disarm(loopId);
    },
  };
}

/**
 * Switching Loops off disarms every armed loop. Its `mstudio:loops:driver:*` channels are gated with
 * the feature, so without this an armed loop would keep starting sessions that nobody could then
 * disarm. Turning it back on re-arms nothing: arming is a user's act.
 */
export function bindLoopDriverToLoopsFeature(driver: LoopDriver): () => void {
  return bindFeatureLifecycle('loops', 'Loop driver', () => undefined, () => driver.disarmAll());
}
