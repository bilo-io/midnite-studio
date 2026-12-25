import type { AgentDefinition, PtyForeground } from '@midnite/studio-shared';

import {
  atShellPrompt,
  commandLabel,
  foregroundOf,
  matchRunningAgent,
  readProcessRows,
  type ProcessRow,
} from './agent-process';

/**
 * When to look at a pty's process tree, and what to tell the renderer.
 *
 * `agent-process.ts` next door knows how to *read* the process table; this
 * module decides *when*, remembers what it last said, and speaks when the
 * answer changes (and, so panes can tidy up, whenever a shell is at its prompt).
 *
 * ## Why this is its own file
 *
 * `terminal-service.ts` already imports `pty-service.ts` (for the scrollback),
 * so the roster this needs cannot be reached from inside `pty-service` without
 * making that a cycle. Every dependency arrives injected instead, which is also
 * what makes the cadence testable: a debounce asserted through a real 750ms
 * timer is a slow test that passes for the wrong reasons.
 *
 * ## The cadence, and why it is not a poll
 *
 * Event-driven: a pty's output resets its own quiet timer, and the probe runs
 * once output has been silent for {@link QUIET_MS}. Typing `codex` and waiting
 * for it to boot therefore costs exactly one probe — the boot chatter keeps
 * resetting the timer, and the answer is taken once the agent is sitting at its
 * prompt. A background session's icon can lag until it prints something, which
 * is the cheap failure; a timer across every open pty is a subprocess every few
 * seconds, forever, for a fact that changes a handful of times a day.
 *
 * ## Why nothing is probed at open
 *
 * At `pty.create` time the tree is a login shell and nothing else — the agent's
 * command is typed in only once the shell has printed a prompt. A probe there
 * would confidently answer "nothing running" for a session that is about to run
 * Claude Code, and the renderer would drop the row's mark for a moment before
 * putting it back. So the *declared* `agentId` seeds the last-known value
 * instead, and a probe that agrees with the seed stays silent. A probe that
 * finds *nothing* where the seed named an agent is refused outright: a `null`
 * may only take away a mark some probe has actually seen. The reasoning is in
 * `probe` — briefly, a timed grace period would eventually strip the mark off a
 * running agent whose process form the matcher will not guess at, which is worse
 * than never having probed.
 */

/**
 * How long output must be silent before the tree is worth reading.
 *
 * Raised from 750 by Phase 36 Theme G, which is the first time the number was
 * costed rather than guessed. `readProcessRows` shells out to
 * `ps -axo pid=,ppid=,stat=,args=` — the *whole* process table — and on this
 * machine that is a median **30.6 ms of CPU** (user+sys of the child, median of
 * 20). A chatty pty resets this timer continuously and so sustains one probe per
 * window indefinitely:
 *
 *   750 ms  → 80 probes/min → 2 448 ms CPU/min → **4.08% of one core**
 *   1500 ms → 40 probes/min → 1 224 ms CPU/min → **2.04% of one core**
 *
 * 4% of a core, forever, to keep an icon in step is not a trade this app should
 * make; the theme's threshold was "measurable", and 4% is not close to the line.
 * What is bought back is a slower mark: an agent that starts and then falls quiet
 * gets its icon up to 750 ms later than before. That is the right side of the
 * trade for a fact the header describes as changing "a handful of times a day".
 *
 * {@link ROWS_TTL_MS} must stay below this, and a test asserts it — raising this
 * value keeps that invariant true by construction, which is the direction that
 * cannot break it.
 */
export const QUIET_MS = 1500;

/**
 * How long one `ps` read is reused across ptys.
 *
 * Several terminals going quiet within the same moment is the normal case — a
 * build finishing frees them all at once — and each one wants the same snapshot
 * of the same process table. Short enough that the answer is never meaningfully
 * stale, long enough that the common case is one subprocess rather than one per
 * terminal.
 *
 * **Must stay below {@link QUIET_MS}**, and a test asserts it. A debounced probe fires
 * `QUIET_MS` after the last output, so a snapshot reused at the TTL's limit was
 * still taken *after* whatever that output was announcing. Raise this above
 * `QUIET_MS` and "the agent just started" becomes answerable from a snapshot
 * taken before it did — in both directions, with nothing else failing.
 *
 * A probe forced by {@link REPORT_PROBE_MS} follows no silence, so that argument does not cover it:
 * it always reads afresh. A program may have started since another pty's read, and calling its pane
 * "at the prompt" would turn off the reporting it just turned on.
 */
export const ROWS_TTL_MS = 250;

/**
 * The most often reports written to a pty may force a probe past {@link QUIET_MS}.
 *
 * A program killed with mouse reporting on leaves its shell echoing every report, so while the pointer
 * moves the pty is never quiet, the debounce never fires and the prompt that turns reporting off is
 * never seen. So a report sets a deadline, {@link QUIET_MS} away, that output cannot push back.
 *
 * Worst case is a live mouse-driven TUI redrawing under a moving pointer: one probe per window, 12 a
 * minute, 367 ms of CPU by the figures above, 0.61% of one core. Output without reports costs nothing
 * extra, and reports that draw no output schedule nothing.
 */
export const REPORT_PROBE_MS = 5000;

/** A write that is only xterm's own mouse or focus reports: nothing anyone typed. */
// eslint-disable-next-line no-control-regex
const POINTER_REPORTS = /^(?:\x1b\[(?:[IO]|<\d+;\d+;\d+[Mm]|\d+;\d+;\d+M|M[\s\S]{3}))+$/;

/** The modes that make xterm report the mouse or focus, and their encodings. */
const REPORTING_MODES = new Set([9, 1000, 1001, 1002, 1003, 1004, 1005, 1006, 1015, 1016]);
/* eslint-disable no-control-regex */
/** A private mode set (`CSI ? … h`, either spelling of CSI) in latin1. Its modes are split out after: matching them here backtracks. */
const PRIVATE_MODE_SET = /(?:\x1b\[|\xc2\x9b)\?([\d;]*)h/g;
/** The start of one, cut off by the end of a chunk. */
const CUT_OFF = /(?:\x1b|\x1b\[|\xc2|\xc2\x9b)$|(?:\x1b\[|\xc2\x9b)\?[\d;]{0,64}$/;
/* eslint-enable no-control-regex */

function turnsReportingOn(text: string): boolean {
  for (const [, modes = ''] of text.matchAll(PRIVATE_MODE_SET)) {
    if (modes.split(';').some((mode) => REPORTING_MODES.has(Number(mode)))) return true;
  }
  return false;
}

/** What `pty-service` calls; see {@link createAgentWatcher} for the real one. */
export type AgentWatcher = {
  /**
   * A pty exists. `declaredAgentId` seeds the last-known value, so a session
   * opened for an agent does not momentarily report having none.
   */
  track: (ptyId: string, pid: number, declaredAgentId: string | null) => void;
  /**
   * Output arrived — restart this pty's quiet timer. Pass the bytes when others can type into the pty
   * unseen (a guest on another app's broker): a forced probe then rejects its own "at the prompt" if
   * something switched reporting on while it was reading, whoever started it. Scanned, never kept,
   * but for a sequence cut off at a chunk's end.
   */
  noteOutput: (ptyId: string, bytes?: Uint8Array) => void;
  /** Bytes are being written to the pty; see {@link REPORT_PROBE_MS}. */
  noteInput: (ptyId: string, data: string) => void;
  /**
   * Read the process table now, for a pane that just attached to a pty nothing has probed yet. Resolves
   * once {@link currentForeground} holds the answer, or stays unknown.
   */
  probeNow: (ptyId: string) => Promise<void>;
  /** The pty is gone. Cancels any pending probe; emits nothing. */
  untrack: (ptyId: string) => void;
  /**
   * The best-known answer to "what agent is running in this pty right now" —
   * the seed if never observed, `null` if none, an id if one is running.
   *
   * Reads the same `lastKnown` a probe writes; used by the activity detector
   * to pick which agent's markers apply to a chunk, without a second probe.
   */
  currentAgentId: (ptyId: string) => string | null;
  /**
   * What holds the pty's foreground, for a pane that is reattaching. `undefined` is unknown: never
   * probed, or output has arrived since.
   */
  currentForeground: (ptyId: string) => PtyForeground | undefined;
};

export type AgentWatcherDeps = {
  /** The whole process table, or null if it could not be read. */
  readRows: () => Promise<ProcessRow[] | null>;
  /** The roster, merged with the user's `agents.json`. */
  listRoster: () => Promise<readonly AgentDefinition[]>;
  /** Send the change to the renderer. Called only when the answer differs. */
  emit: (event: { ptyId: string; agentId: string | null }) => void;
  /**
   * Send the foreground to the renderer: after every probe that finds the shell at its prompt, and
   * otherwise only when the answer differs. Same QUIET_MS/ROWS_TTL_MS cadence as {@link emit}, read
   * off the SAME `ps` snapshot rather than a second read.
   */
  emitCommand: (event: { ptyId: string } & PtyForeground) => void;
  /** `setTimeout`, as a seam — a test drives the debounce rather than waiting. */
  setTimer: (fn: () => void, ms: number) => Timer;
  /** `Date.now`, as a seam for the shared-read TTL. */
  now: () => number;
};

export type Timer = { cancel: () => void };

type Tracked = {
  pid: number;
  /** What the renderer was last told, or seeded with. Never re-sent. */
  lastKnown: string | null;
  /**
   * True once a probe has actually *seen* `lastKnown` in the process tree.
   *
   * A seeded value starts out unobserved — it is what the session was opened
   * for, not something anybody looked at — and that distinction is what guards
   * the mark. See the `null`-vs-seed rule in `probe`.
   */
  observed: boolean;
  pending: Timer | null;
  /**
   * The foreground command last sent, or `null` for "never probed / at a
   * bare prompt". Unlike `lastKnown`, there is no seed and no grace window —
   * a shell's own naming has nothing to protect against a matcher that
   * cannot recognise a form, since it names whatever `ps` actually shows.
   */
  lastCommand: string | null;
  /** Counts output; a probe's answer holds only while this has not moved. */
  outputs: number;
  /** {@link outputs} when reporting was last switched on, and the end of a chunk that may be doing it. */
  reportingOnAt: number;
  cutOff: string;
  answered: { outputs: number; foreground: PtyForeground } | null;
  /** When something other than a pointer report was last written. */
  typedAt: number;
  /** When output may no longer push the next probe back, set by a pointer report. */
  deadline: number | null;
  /** When a probe last ran on such a deadline. */
  forcedAt: number;
};

export function createAgentWatcher(deps: AgentWatcherDeps): AgentWatcher {
  const tracked = new Map<string, Tracked>();

  /**
   * One `ps` shared across everything that asks inside the TTL.
   *
   * The in-flight promise is cached, not just the result: two ptys going quiet
   * in the same tick would otherwise both start a read before either finished,
   * which is the exact case the TTL is meant to collapse.
   */
  let cached: { at: number; rows: Promise<ProcessRow[] | null> } | null = null;

  /** `fresh` neither reuses a read nor joins one in flight; its own is shared like any other. */
  const rowsNow = (fresh: boolean): Promise<ProcessRow[] | null> => {
    const at = deps.now();
    if (!fresh && cached && at - cached.at < ROWS_TTL_MS) return cached.rows;
    const rows = deps.readRows();
    cached = { at, rows };
    return rows;
  };

  /**
   * `forced`: it runs on a {@link REPORT_PROBE_MS} deadline, not after silence. Decided when the timer
   * is set, since a timer can fire a millisecond before `now` reaches the deadline.
   * `asked`: {@link AgentWatcher.probeNow}, which leaves the timer and the deadline alone.
   */
  const probe = async (ptyId: string, why: 'quiet' | 'forced' | 'asked'): Promise<void> => {
    const entry = tracked.get(ptyId);
    if (!entry) return;
    const forced = why === 'forced';
    const outputs = entry.outputs;
    const startedAt = deps.now();
    if (forced) entry.forcedAt = startedAt;
    if (why !== 'asked') {
      entry.pending = null;
      entry.deadline = null;
    }

    const [rows, roster] = await Promise.all([rowsNow(why !== 'quiet'), deps.listRoster()]);
    /*
      A read that failed says nothing, and saying nothing is the right answer:
      reporting `null` on a machine where `ps` is unavailable would strip every
      agent session's mark on the first keystroke. The session keeps whatever it
      last knew.
    */
    if (!rows) return;

    // Re-read: the pty can exit while the process table is being read.
    const still = tracked.get(ptyId);
    if (still !== entry) return;

    /*
      The foreground command, off the SAME snapshot rather than a second `ps`
      read — change-only, and with none of the agentId grace window below: a
      shell's name has nothing to protect, since it names whatever `ps`
      actually shows rather than guessing at a roster match.
    */
    const fg = foregroundOf(rows, still.pid);
    const command = fg ? commandLabel(fg.args) : null;
    // Output during the read means a program may just have started: "nothing running" cannot be
    // trusted, and that output has already scheduled the probe that will answer properly. The exception
    // is a forced probe with nothing typed lately: what is arriving is then taken to be the shell
    // echoing reports, and waiting for it to stop is what never happens. Not certain: `a; b`, a loop
    // or `initialInput` (written past `writePty`) start programs with nothing typed. Resetting one
    // takes the read falling in the gap before it and its modes arriving while that read runs.
    // With the output's bytes to go by, reporting switched on during the read rules that out.
    const echo = forced && still.typedAt <= startedAt - QUIET_MS && still.reportingOnAt <= outputs;
    if (command !== null || still.outputs === outputs || echo) {
      const atPrompt = command === null && atShellPrompt(rows, still.pid);
      const foreground: PtyForeground = { command, ...(atPrompt ? { atPrompt: true } : {}) };
      still.answered = { outputs, foreground };
      /*
        Change-only, except that a prompt is reported every time it is seen. A program that started
        and died between two probes was never observed, so "prompt" then "prompt" is exactly when a
        pane still holds the modes it left on; turning them off twice costs nothing.
      */
      if (atPrompt || command !== still.lastCommand) {
        still.lastCommand = command;
        deps.emitCommand({ ptyId, ...foreground });
      }
    }

    const agentId = matchRunningAgent(rows, still.pid, roster);
    if (agentId === still.lastKnown) {
      // Seen for real now, so the grace window below no longer applies.
      still.observed = true;
      return;
    }

    /*
      A `null` may only take away a mark this probe has actually SEEN.

      Two distinct cases would otherwise lose a correct mark, and the second one
      is the reason this is a permanent rule rather than a timed grace period:

      - **Cold start.** The agent's command is written on the shell's first
        output chunk. If the shell then prints nothing for QUIET_MS while a
        binary starts up, the first probe lands on a bare login shell and
        honestly reports `null` for a session one moment away from running the
        agent. A few seconds of grace would cover this.

      - **A form the matcher will not guess at.** `npm i -g` puts Claude Code at
        `node …/@anthropic-ai/claude-code/cli.js`, and `agent-process.ts` matches
        path segments EXACTLY — `claude-code` is not `claude` — so it answers
        `null` for an agent that is genuinely running, deliberately. On such a
        machine the seed is never observed and no amount of waiting changes
        that, so a timed window would eventually strip Claude's mark off a live
        Claude Code session: strictly worse than not probing at all.

      So the stored `agentId` stays what the phase doc calls it — "the fallback
      and the persisted truth". An agent session whose agent the matcher cannot
      recognise keeps its mark for the session's life, exactly as before this
      existed. What it costs: a session opened for an agent that never started
      also keeps its mark, over a `command not found` the user can read on the
      screen right beside it. That is the cheap half of the trade.

      A plain shell is seeded `null`, so nothing here applies to it — an agent
      typed in by hand is reported as soon as it is seen, and reported gone as
      soon as it goes.
    */
    if (agentId === null && still.lastKnown !== null && !still.observed) return;

    still.lastKnown = agentId;
    still.observed = true;
    deps.emit({ ptyId, agentId });
  };

  return {
    track: (ptyId, pid, declaredAgentId) => {
      tracked.set(ptyId, {
        pid,
        lastKnown: declaredAgentId,
        observed: false,
        pending: null,
        lastCommand: null,
        outputs: 0,
        reportingOnAt: 0,
        cutOff: '',
        answered: null,
        typedAt: -Infinity,
        deadline: null,
        forcedAt: -Infinity,
      });
    },

    noteOutput: (ptyId, bytes) => {
      const entry = tracked.get(ptyId);
      if (!entry) return;
      // Reset, not "start if idle": the point is silence, and a chatty terminal
      // should be read once it stops rather than in the middle of a build log.
      entry.outputs += 1;
      if (bytes) {
        const text = entry.cutOff + Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1');
        if (turnsReportingOn(text)) entry.reportingOnAt = entry.outputs;
        entry.cutOff = CUT_OFF.exec(text)?.[0] ?? '';
      }
      entry.pending?.cancel();
      const left = entry.deadline === null ? Infinity : entry.deadline - deps.now();
      // A deadline long gone was for output that never came; this output is debounced as usual.
      const expired = left < -QUIET_MS;
      if (expired) entry.deadline = null;
      const forced = !expired && left <= QUIET_MS;
      entry.pending = deps.setTimer(() => void probe(ptyId, forced ? 'forced' : 'quiet'), forced ? Math.max(0, left) : QUIET_MS);
    },

    noteInput: (ptyId, data) => {
      const entry = tracked.get(ptyId);
      if (!entry) return;
      const now = deps.now();
      if (!POINTER_REPORTS.test(data)) {
        entry.typedAt = now;
        return;
      }
      if (entry.deadline === null || now - entry.deadline > QUIET_MS) {
        entry.deadline = Math.max(now + QUIET_MS, entry.forcedAt + REPORT_PROBE_MS);
      }
    },

    probeNow: (ptyId) => probe(ptyId, 'asked'),

    untrack: (ptyId) => {
      const entry = tracked.get(ptyId);
      entry?.pending?.cancel();
      tracked.delete(ptyId);
    },

    currentAgentId: (ptyId) => tracked.get(ptyId)?.lastKnown ?? null,

    currentForeground: (ptyId) => {
      const entry = tracked.get(ptyId);
      return entry && entry.answered?.outputs === entry.outputs ? entry.answered.foreground : undefined;
    },
  };
}

/** The real seams: `ps`, the roster, `setTimeout` and the clock. */
export function realAgentWatcherDeps(
  listRoster: () => Promise<readonly AgentDefinition[]>,
  emit: (event: { ptyId: string; agentId: string | null }) => void,
  emitCommand: (event: { ptyId: string } & PtyForeground) => void,
): AgentWatcherDeps {
  return {
    readRows: readProcessRows,
    listRoster,
    emit,
    emitCommand,
    setTimer: (fn, ms) => {
      const handle = setTimeout(fn, ms);
      // Bookkeeping about what is on screen must never hold the process open.
      handle.unref?.();
      return { cancel: () => clearTimeout(handle) };
    },
    now: () => Date.now(),
  };
}
