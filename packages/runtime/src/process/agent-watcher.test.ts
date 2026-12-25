import { BUILTIN_AGENTS } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import type { ProcessRow } from './agent-process';
import {
  createAgentWatcher,
  QUIET_MS,
  REPORT_PROBE_MS,
  ROWS_TTL_MS,
  type AgentWatcherDeps,
  type Timer,
} from './agent-watcher';

/**
 * The cadence, driven by hand.
 *
 * Every seam is injected — `ps`, the roster, the clock and `setTimeout` — so
 * the debounce is asserted by advancing a fake clock rather than by sleeping
 * 750ms per case. A test that waits on real timers is slow *and* passes for the
 * wrong reasons: it cannot tell "debounced correctly" from "the machine was
 * busy".
 */

const SHELL_PID = 60_000;

/** A tiny controllable timer wheel: nothing fires until `advance` says so. */
function fakeClock() {
  let now = 0;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();

  return {
    now: () => now,
    setTimer: (fn: () => void, ms: number): Timer => {
      const id = nextId++;
      pending.set(id, { at: now + ms, fn });
      return { cancel: () => pending.delete(id) };
    },
    /** Move time forward and run whatever came due, in scheduled order. */
    advance: (ms: number) => {
      now += ms;
      const due = [...pending.entries()]
        .filter(([, entry]) => entry.at <= now)
        .sort((a, b) => a[1].at - b[1].at);
      for (const [id, entry] of due) {
        pending.delete(id);
        entry.fn();
      }
    },
    pendingCount: () => pending.size,
  };
}

const shellOnly: ProcessRow[] = [{ pid: SHELL_PID, ppid: 1, stat: 'Ss+', rssBytes: 0, cpuPercent: 0, args: '/bin/zsh -l' }];
const withClaude: ProcessRow[] = [
  ...shellOnly,
  { pid: 60_041, ppid: SHELL_PID, stat: 'S+', rssBytes: 0, cpuPercent: 0, args: 'claude' },
];
const withCodex: ProcessRow[] = [
  ...shellOnly,
  { pid: 60_072, ppid: SHELL_PID, stat: 'S+', rssBytes: 0, cpuPercent: 0, args: 'node /opt/homebrew/bin/codex' },
];

type Harness = {
  deps: AgentWatcherDeps;
  clock: ReturnType<typeof fakeClock>;
  emitted: { ptyId: string; agentId: string | null }[];
  emittedCommands: { ptyId: string; command: string | null; atPrompt?: boolean }[];
  /** What the next `ps` read returns. `null` models a read that failed. */
  setRows: (rows: ProcessRow[] | null) => void;
  reads: () => number;
};

function harness(initial: ProcessRow[] | null = shellOnly): Harness {
  const clock = fakeClock();
  const emitted: { ptyId: string; agentId: string | null }[] = [];
  const emittedCommands: { ptyId: string; command: string | null; atPrompt?: boolean }[] = [];
  let rows = initial;
  let reads = 0;

  return {
    clock,
    emitted,
    emittedCommands,
    setRows: (next) => {
      rows = next;
    },
    reads: () => reads,
    deps: {
      readRows: () => {
        reads += 1;
        return Promise.resolve(rows);
      },
      listRoster: () => Promise.resolve(BUILTIN_AGENTS),
      emit: (event) => emitted.push(event),
      emitCommand: (event) => emittedCommands.push(event),
      setTimer: clock.setTimer,
      now: clock.now,
    },
  };
}

/** Let the probe's awaited `readRows`/`listRoster` settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

/**
 * The cache's safety depends on this, and nothing else enforces it.
 *
 * A probe fires `QUIET_MS` after the last output, so a snapshot reused at the
 * TTL's limit was still taken *after* whatever that output announced. Raise the
 * TTL above `QUIET_MS` and both "the agent just started" and "the agent just
 * quit" become answerable from a snapshot predating the event, with no other
 * test failing.
 */
it('reuses a process snapshot for less time than it waits for quiet', () => {
  expect(ROWS_TTL_MS).toBeLessThan(QUIET_MS);
});

describe('createAgentWatcher', () => {
  it('probes nothing until output has been quiet', async () => {
    const h = harness(withClaude);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS - 1);
    await settle();

    expect(h.reads()).toBe(0);
    expect(h.emitted).toEqual([]);
  });

  it('reports an agent that started inside a plain shell', async () => {
    const h = harness(withCodex);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.emitted).toEqual([{ ptyId: 'pty-1', agentId: 'codex' }]);
  });

  /**
   * The reason the timer is reset rather than started-if-idle. An agent booting
   * writes continuously; reading its tree mid-boot answers a question about a
   * process that is still starting.
   */
  it('restarts the wait on every chunk, so a chatty boot costs one probe', async () => {
    const h = harness(withClaude);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, null);
    for (let i = 0; i < 5; i += 1) {
      watcher.noteOutput('pty-1');
      h.clock.advance(QUIET_MS - 100);
      await settle();
    }
    expect(h.reads()).toBe(0);

    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.reads()).toBe(1);
    expect(h.emitted).toEqual([{ ptyId: 'pty-1', agentId: 'claude' }]);
  });

  it('says nothing when the answer has not changed', async () => {
    const h = harness(withClaude);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();
    expect(h.emitted).toHaveLength(1);

    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS + ROWS_TTL_MS);
    await settle();

    // Read again, reported nothing: an idle terminal produces no traffic.
    expect(h.emitted).toHaveLength(1);
  });

  /**
   * The whole reason `track` takes a declared id. At pty-create time the tree is
   * a login shell and nothing else, so an unseeded watcher would emit `null` for
   * a session that is one prompt away from running Claude Code — and the row's
   * mark would blink off and back on.
   */
  it('does not contradict the agent a session was opened for', async () => {
    const h = harness(shellOnly);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, 'claude');
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();

    // The shell has not run the command yet. Nothing to report.
    expect(h.emitted).toEqual([]);

    h.setRows(withClaude);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS + ROWS_TTL_MS);
    await settle();

    // Still agrees with the seed, so still silent.
    expect(h.emitted).toEqual([]);
  });

  it('hands a session its terminal glyph back when its agent quits', async () => {
    const h = harness(withClaude);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, 'claude');
    // Seen running once, which is what retires the seed's grace window.
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();
    expect(h.emitted).toEqual([]);

    h.setRows(shellOnly);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS + ROWS_TTL_MS);
    await settle();

    expect(h.emitted).toEqual([{ ptyId: 'pty-1', agentId: null }]);
  });

  /**
   * The rule that replaced a timed grace period, and the reason it is permanent.
   *
   * `npm i -g` installs Claude Code as `node …/@anthropic-ai/claude-code/cli.js`,
   * which `agent-process.ts` deliberately does not match — `claude-code` is not
   * `claude`. On such a machine the seed is never observed and no amount of
   * waiting changes that, so a window that eventually expired would strip
   * Claude's mark off a session where Claude Code is genuinely running: strictly
   * worse than never having probed at all.
   */
  it('never lets an unseen null take away the mark a session was opened with', async () => {
    const h = harness(shellOnly);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, 'claude');

    // Twenty probes over a long session. The answer is always `null`, and it is
    // refused every time, because no probe has ever seen `claude` running.
    for (let i = 0; i < 20; i += 1) {
      watcher.noteOutput('pty-1');
      h.clock.advance(QUIET_MS + ROWS_TTL_MS);
      await settle();
    }

    expect(h.reads()).toBe(20);
    expect(h.emitted).toEqual([]);
  });

  /**
   * The price of that rule, stated so it is a decision on the record: a session
   * opened for an agent that never started keeps its mark too. The user has
   * `command not found` on the screen right beside it, which is the cheap half
   * of the trade — losing a *correct* mark is the expensive half.
   */
  it('keeps the mark of a declared agent that never started', async () => {
    const h = harness(shellOnly);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, 'openclaude');
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.emitted).toEqual([]);
  });

  /**
   * A *different* agent is not a `null`, so it is reported at once — the guard
   * protects a mark from being taken away, never from being corrected.
   */
  it('replaces an unseen declared agent with a different one it can see', async () => {
    const h = harness(withCodex);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, 'claude');
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.emitted).toEqual([{ ptyId: 'pty-1', agentId: 'codex' }]);
  });

  /**
   * A shell session is seeded with `null`, so there is nothing for the grace
   * window to protect — an agent typed in by hand must be reported as soon as it
   * is seen, not five seconds later.
   */
  it('does not delay the first answer for a plain shell', async () => {
    const h = harness(withCodex);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.emitted).toEqual([{ ptyId: 'pty-1', agentId: 'codex' }]);
  });

  /**
   * A machine where `ps` is missing or restricted must lose the icon that
   * follows the shell and nothing else. Reporting `null` on a failed read would
   * strip every agent session's mark on the first keystroke.
   */
  it('says nothing at all when the process table cannot be read', async () => {
    const h = harness(null);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, 'claude');
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.emitted).toEqual([]);
  });

  it('shares one process-table read across terminals that go quiet together', async () => {
    const h = harness(withClaude);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, null);
    watcher.track('pty-2', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    watcher.noteOutput('pty-2');
    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.reads()).toBe(1);
    expect(h.emitted).toEqual([
      { ptyId: 'pty-1', agentId: 'claude' },
      { ptyId: 'pty-2', agentId: 'claude' },
    ]);
  });

  it('reads again once the shared snapshot has expired', async () => {
    const h = harness(withClaude);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();

    watcher.track('pty-2', SHELL_PID, null);
    watcher.noteOutput('pty-2');
    h.clock.advance(QUIET_MS + ROWS_TTL_MS);
    await settle();

    expect(h.reads()).toBe(2);
  });

  it('cancels a pending probe when the pty goes away', async () => {
    const h = harness(withClaude);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    watcher.untrack('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.clock.pendingCount()).toBe(0);
    expect(h.reads()).toBe(0);
    expect(h.emitted).toEqual([]);
  });

  /**
   * The pty can exit while the process table is being read — the probe awaits
   * two promises before it has an answer. Emitting then would name an agent for
   * a session the renderer has already torn the runtime state off.
   */
  it('reports nothing for a pty that exited mid-probe', async () => {
    const h = harness(withClaude);
    const watcher = createAgentWatcher(h.deps);

    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    // Between the timer firing and the awaited read resolving.
    watcher.untrack('pty-1');
    await settle();

    expect(h.emitted).toEqual([]);
  });

  it('ignores output from a pty it was never told about', async () => {
    const h = harness(withClaude);
    const watcher = createAgentWatcher(h.deps);

    watcher.noteOutput('unknown');
    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.reads()).toBe(0);
    expect(h.emitted).toEqual([]);
  });

  describe('foreground command (Theme E)', () => {
    const withPnpm: ProcessRow[] = [
      ...shellOnly,
      { pid: 60_220, ppid: SHELL_PID, stat: 'S+', rssBytes: 0, cpuPercent: 0, args: 'pnpm dev' },
    ];

    it('reports a foreground command off the same snapshot as the agent probe', async () => {
      const h = harness(withPnpm);
      const watcher = createAgentWatcher(h.deps);

      watcher.track('pty-1', SHELL_PID, null);
      watcher.noteOutput('pty-1');
      h.clock.advance(QUIET_MS);
      await settle();

      expect(h.emittedCommands).toEqual([{ ptyId: 'pty-1', command: 'pnpm dev' }]);
      // One `ps` read served both answers.
      expect(h.reads()).toBe(1);
    });

    it('reports null once the shell returns to a bare prompt', async () => {
      const h = harness(withPnpm);
      const watcher = createAgentWatcher(h.deps);

      watcher.track('pty-1', SHELL_PID, null);
      watcher.noteOutput('pty-1');
      h.clock.advance(QUIET_MS);
      await settle();

      h.setRows(shellOnly);
      watcher.noteOutput('pty-1');
      h.clock.advance(QUIET_MS);
      await settle();

      expect(h.emittedCommands).toEqual([
        { ptyId: 'pty-1', command: 'pnpm dev' },
        { ptyId: 'pty-1', command: null, atPrompt: true },
      ]);
    });

    it('says nothing again when the command has not changed', async () => {
      const h = harness(withPnpm);
      const watcher = createAgentWatcher(h.deps);

      watcher.track('pty-1', SHELL_PID, null);
      watcher.noteOutput('pty-1');
      h.clock.advance(QUIET_MS);
      await settle();

      watcher.noteOutput('pty-1');
      h.clock.advance(QUIET_MS);
      await settle();

      expect(h.emittedCommands).toEqual([{ ptyId: 'pty-1', command: 'pnpm dev' }]);
    });

    it('has no grace window: a lost match reports null immediately, unlike agentId', async () => {
      const h = harness(withPnpm);
      const watcher = createAgentWatcher(h.deps);

      // Seeded with a declared agent — the agentId side would hold this
      // through an unrecognised form, but the command side has no such rule.
      watcher.track('pty-1', SHELL_PID, 'claude');
      watcher.noteOutput('pty-1');
      h.clock.advance(QUIET_MS);
      await settle();

      expect(h.emittedCommands).toEqual([{ ptyId: 'pty-1', command: 'pnpm dev' }]);
    });
  });

  describe('currentAgentId', () => {
    it('returns null for a pty never tracked', () => {
      const h = harness();
      const watcher = createAgentWatcher(h.deps);
      expect(watcher.currentAgentId('pty-1')).toBeNull();
    });

    it('returns the seed before any probe has run', () => {
      const h = harness();
      const watcher = createAgentWatcher(h.deps);
      watcher.track('pty-1', SHELL_PID, 'claude');
      expect(watcher.currentAgentId('pty-1')).toBe('claude');
    });

    it('returns what a probe observed, once one has run', async () => {
      const h = harness(withCodex);
      const watcher = createAgentWatcher(h.deps);
      watcher.track('pty-1', SHELL_PID, null);
      watcher.noteOutput('pty-1');
      h.clock.advance(QUIET_MS);
      await settle();

      expect(watcher.currentAgentId('pty-1')).toBe('codex');
    });

    it('forgets a pty once it is untracked', () => {
      const h = harness();
      const watcher = createAgentWatcher(h.deps);
      watcher.track('pty-1', SHELL_PID, 'claude');
      watcher.untrack('pty-1');
      expect(watcher.currentAgentId('pty-1')).toBeNull();
    });
  });
});

describe('the foreground answer a reattaching pane asks for', () => {
  const row = (pid: number, stat: string, args: string, ppid = SHELL_PID): ProcessRow => ({
    pid,
    ppid,
    stat,
    rssBytes: 0,
    cpuPercent: 0,
    args,
  });
  const atPrompt = { command: null, atPrompt: true };

  const probed = async (rows: ProcessRow[]) => {
    const h = harness(rows);
    const watcher = createAgentWatcher(h.deps);
    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();
    return { h, watcher };
  };

  it('is unknown until something has been probed, and tells a bare prompt from that', async () => {
    const h = harness(shellOnly);
    const watcher = createAgentWatcher(h.deps);
    watcher.track('pty-1', SHELL_PID, null);
    expect(watcher.currentForeground('pty-1')).toBeUndefined();
    expect(watcher.currentForeground('never-tracked')).toBeUndefined();

    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    await settle();
    expect(watcher.currentForeground('pty-1')).toEqual(atPrompt);
    expect(h.emittedCommands).toEqual([{ ptyId: 'pty-1', ...atPrompt }]);
  });

  it.each([
    ['the shell the app spawns', shellOnly, atPrompt],
    ['a background job', [...shellOnly, row(2, 'S', 'sleep 100')], atPrompt],
    ['a running program', withClaude, { command: 'claude' }],
    ['ssh', [row(SHELL_PID, 'Ss', '-zsh', 1), row(2, 'S+', 'ssh host')], { command: 'ssh host' }],
    ['a nested shell', [row(SHELL_PID, 'Ss', '-zsh', 1), row(2, 'S+', 'bash')], { command: 'bash' }],
    ['a suspended TUI', [...shellOnly, row(2, 'T', 'vim')], { command: null }],
    // Flags only, like a shell's: nothing but the name tells these from a prompt.
    ['a shell replaced by exec', [row(SHELL_PID, 'Ss+', 'claude --continue', 1)], { command: null }],
    ['a shell replaced by a bare exec', [row(SHELL_PID, 'Ss+', 'claude', 1)], { command: null }],
    ['a script that replaced the shell', [row(SHELL_PID, 'Ss+', '/bin/bash ./tui.sh', 1)], { command: null }],
    ['a shell running a command string', [row(SHELL_PID, 'Ss+', 'sh -c ./tui', 1)], { command: null }],
    ['a shell that does not hold the foreground', [row(SHELL_PID, 'Ss', '/bin/zsh -l', 1)], { command: null }],
    ['a bare -zsh', [row(SHELL_PID, 'Ss+', '-zsh', 1)], atPrompt],
    ['an interactive login zsh', [row(SHELL_PID, 'Ss+', 'zsh -il', 1)], atPrompt],
  ])('answers %s', async (_name, rows, expected) => {
    const { watcher } = await probed(rows);
    expect(watcher.currentForeground('pty-1')).toEqual(expected);
  });

  // Also the program that starts and dies between two probes: nothing but the prompt is ever seen.
  it('is unknown once output has arrived, and reports the prompt again after it', async () => {
    const { h, watcher } = await probed(shellOnly);

    watcher.noteOutput('pty-1');
    expect(watcher.currentForeground('pty-1')).toBeUndefined();
    h.clock.advance(QUIET_MS);
    await settle();

    expect(h.emittedCommands).toEqual([
      { ptyId: 'pty-1', ...atPrompt },
      { ptyId: 'pty-1', ...atPrompt },
    ]);
    expect(h.reads()).toBe(2);
  });

  it('does not call a pty idle when output arrived while the table was being read', async () => {
    const h = harness(shellOnly);
    const watcher = createAgentWatcher(h.deps);
    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteOutput('pty-1');
    h.clock.advance(QUIET_MS);
    watcher.noteOutput('pty-1'); // a program starting just as the probe answers
    await settle();

    expect(h.emittedCommands).toEqual([]);
    expect(watcher.currentForeground('pty-1')).toBeUndefined();
  });
});

describe('mouse and focus reports keeping the pty from ever going quiet', () => {
  const MOVE = '\x1b[<35;4;4M';

  /**
   * A pointer moving over a pane whose pty echoes each report, every 100 ms, output landing while
   * the process table is being read too.
   */
  const move = async (h: Harness, watcher: ReturnType<typeof createAgentWatcher>, ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 100) {
      watcher.noteInput('pty-1', MOVE);
      watcher.noteOutput('pty-1');
      h.clock.advance(100);
      watcher.noteOutput('pty-1');
      await settle();
    }
  };

  const start = (rows: ProcessRow[]) => {
    const h = harness(rows);
    const watcher = createAgentWatcher(h.deps);
    watcher.track('pty-1', SHELL_PID, null);
    return { h, watcher };
  };
  const prompt = { ptyId: 'pty-1', command: null, atPrompt: true };

  it('still finds the prompt, within the debounce of the first report', async () => {
    const { h, watcher } = start(shellOnly);
    await move(h, watcher, QUIET_MS);
    expect(h.emittedCommands).toEqual([prompt]);
  });

  it('keeps the snapshot answer unknown when output arrived during that read', async () => {
    const { h, watcher } = start(shellOnly);
    await move(h, watcher, QUIET_MS);
    expect(watcher.currentForeground('pty-1')).toBeUndefined();
  });

  it('probes a live program at most once an interval, and never calls it a prompt', async () => {
    const { h, watcher } = start(withClaude);
    await move(h, watcher, 6 * REPORT_PROBE_MS);
    expect(h.reads()).toBeGreaterThan(0);
    expect(h.reads()).toBeLessThanOrEqual(6);
    expect(h.emittedCommands).toEqual([{ ptyId: 'pty-1', command: 'claude' }]);
  });

  it('reaches a program that dies mid-motion, once the interval has passed', async () => {
    const { h, watcher } = start(withClaude);
    await move(h, watcher, QUIET_MS);
    h.setRows(shellOnly);
    await move(h, watcher, REPORT_PROBE_MS);
    expect(h.emittedCommands).toContainEqual(prompt);
  });

  it('adds no probe to plain streaming output', async () => {
    const { h, watcher } = start(shellOnly);
    for (let elapsed = 0; elapsed < 4 * REPORT_PROBE_MS; elapsed += 100) {
      watcher.noteOutput('pty-1');
      h.clock.advance(100);
      await settle();
    }
    expect(h.reads()).toBe(0);
  });

  it('schedules nothing for reports that draw no output', () => {
    const { h, watcher } = start(withClaude);
    watcher.noteInput('pty-1', MOVE);
    h.clock.advance(4 * REPORT_PROBE_MS);
    expect(h.reads()).toBe(0);
  });

  it.each([
    ['a command line', './tui\r'],
    ['a report with typing behind it', `${MOVE}q`],
    ['a reply to a query', '\x1b[?1;2c'],
  ])('does not trust output during the read after %s', async (_name, typed) => {
    const { h, watcher } = start(shellOnly);
    await move(h, watcher, QUIET_MS - 200);
    watcher.noteInput('pty-1', typed);
    await move(h, watcher, 200);
    expect(h.reads()).toBe(1);
    expect(h.emittedCommands).toEqual([]);
  });

  it.each(['\x1b[I', '\x1b[O', '\x1b[<0;3;4m', '\x1b[35;4;4M', '\x1b[M !!', `${MOVE}${MOVE}`])(
    'counts %j as a report',
    async (report) => {
      const { h, watcher } = start(shellOnly);
      watcher.noteInput('pty-1', report);
      for (let elapsed = 0; elapsed < QUIET_MS; elapsed += 100) {
        watcher.noteOutput('pty-1');
        h.clock.advance(100);
        await settle();
      }
      expect(h.reads()).toBe(1);
    },
  );
});

describe('the deadline a report sets', () => {
  const MOVE = '\x1b[<35;4;4M';

  const stream = async (h: Harness, watcher: ReturnType<typeof createAgentWatcher>, ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 100) {
      watcher.noteOutput('pty-1');
      h.clock.advance(100);
      await settle();
    }
  };

  const reportedLongAgo = () => {
    const h = harness(shellOnly);
    const watcher = createAgentWatcher(h.deps);
    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteInput('pty-1', MOVE);
    h.clock.advance(10_000);
    return { h, watcher };
  };

  it('expires unused, so later streaming output is not probed at once', async () => {
    const { h, watcher } = reportedLongAgo();
    await stream(h, watcher, QUIET_MS);
    expect(h.reads()).toBe(0);
  });

  it('is set anew by a report after an expired one', async () => {
    const { h, watcher } = reportedLongAgo();
    watcher.noteInput('pty-1', MOVE);
    await stream(h, watcher, QUIET_MS);
    expect(h.reads()).toBe(1);
  });

  // Another pty's read, inside the TTL, predates the program that has since started in this one.
  it('makes its probe read the process table afresh', async () => {
    const otherShell: ProcessRow = { ...shellOnly[0]!, pid: 70_000 };
    const vim: ProcessRow = { pid: 70_100, ppid: SHELL_PID, stat: 'S+', rssBytes: 0, cpuPercent: 0, args: 'vim' };
    const h = harness([...shellOnly, otherShell]);
    const watcher = createAgentWatcher(h.deps);
    watcher.track('pty-1', SHELL_PID, null);
    watcher.track('pty-2', otherShell.pid, null);

    watcher.noteInput('pty-1', MOVE);
    h.clock.advance(2);
    watcher.noteOutput('pty-2');
    h.clock.advance(QUIET_MS);
    await settle();

    watcher.noteInput('pty-1', 'vim\r');
    h.setRows([...shellOnly, otherShell, vim]);
    watcher.noteOutput('pty-1');
    h.clock.advance(ROWS_TTL_MS / 2);
    await settle();

    expect(h.emittedCommands.filter((event) => event.ptyId === 'pty-1')).toEqual([{ ptyId: 'pty-1', command: 'vim' }]);
    expect(watcher.currentForeground('pty-1')).toEqual({ command: 'vim' });
  });

  // Node's `setTimeout` can fire a millisecond before `Date.now()` reaches the time it was set for.
  describe('when the timer fires a millisecond early', () => {
    const early = (rows: ProcessRow[]) => {
      const h = harness(rows);
      const watcher = createAgentWatcher({
        ...h.deps,
        setTimer: (fn, ms) => h.clock.setTimer(fn, Math.max(0, ms - 1)),
      });
      watcher.track('pty-1', SHELL_PID, null);
      return { h, watcher };
    };

    it('still reads the process table afresh', async () => {
      const otherShell: ProcessRow = { ...shellOnly[0]!, pid: 70_000 };
      const vim: ProcessRow = { ...shellOnly[0]!, pid: 70_100, ppid: SHELL_PID, stat: 'S+', args: 'vim' };
      const { h, watcher } = early([...shellOnly, otherShell]);
      watcher.track('pty-2', otherShell.pid, null);

      watcher.noteOutput('pty-2');
      h.clock.advance(20);
      watcher.noteInput('pty-1', MOVE);
      h.clock.advance(QUIET_MS - 20);
      await settle();
      expect(h.reads()).toBe(1);

      watcher.noteInput('pty-1', 'vim\r');
      h.setRows([...shellOnly, otherShell, vim]);
      watcher.noteOutput('pty-1');
      h.clock.advance(19);
      await settle();

      expect(h.emittedCommands.filter((event) => event.ptyId === 'pty-1')).toEqual([{ ptyId: 'pty-1', command: 'vim' }]);
    });

    it('still finds the prompt while the shell echoes reports', async () => {
      const { h, watcher } = early(shellOnly);
      for (let elapsed = 0; elapsed < QUIET_MS; elapsed += 100) {
        watcher.noteInput('pty-1', MOVE);
        watcher.noteOutput('pty-1');
        h.clock.advance(99);
        watcher.noteOutput('pty-1');
        await settle();
        h.clock.advance(1);
      }
      expect(h.emittedCommands).toEqual([{ ptyId: 'pty-1', command: null, atPrompt: true }]);
    });
  });
});

describe('a pty others type into unseen, watched by its output bytes', () => {
  const MOVE = '\x1b[<35;4;4M';
  const prompt = { ptyId: 'pty-1', command: null, atPrompt: true };
  const bytes = (text: string) => new TextEncoder().encode(text);

  /** Moves the pointer until the forced probe is reading, then delivers `during` before it answers. */
  const forcedReadSeeing = async (during: string[], before = '^[[<35;4;4M') => {
    const h = harness(shellOnly);
    const watcher = createAgentWatcher(h.deps);
    watcher.track('pty-1', SHELL_PID, null);
    watcher.noteInput('pty-1', MOVE);
    for (let elapsed = 0; elapsed < QUIET_MS; elapsed += 100) {
      watcher.noteOutput('pty-1', bytes(before));
      h.clock.advance(100);
    }
    expect(h.reads()).toBe(1);
    for (const chunk of during) watcher.noteOutput('pty-1', bytes(chunk));
    await settle();
    return h.emittedCommands;
  };

  it('still finds the prompt while the shell only echoes reports', async () => {
    expect(await forcedReadSeeing(['^[[<35;4;4M', '\x1b[?2004h\x1b[?25h\x1b[?1049h\x1b[?1003l'])).toEqual([prompt]);
  });

  it.each(['9', '1000', '1002', '1003', '1004', '1005', '1006', '1015', '1016', '25;1003', '1000;1006', '1004;2004'])(
    'does not call it a prompt when ?%sh arrives during the read',
    async (modes) => {
      expect(await forcedReadSeeing([`\x1b[?${modes}h`])).toEqual([]);
    },
  );

  it.each([
    [['x\x1b', '[?1003h']],
    [['x\x1b[', '?1003h']],
    [['x\x1b[?10', '03', 'h']],
    [['\u009b?1003h']],
    [[`\x1b[?${'1;'.repeat(20)}1003h`]],
  ])('sees it however it is cut or spelled: %j', async (chunks) => {
    expect(await forcedReadSeeing(chunks)).toEqual([]);
  });

  it('sees one that began before the read', async () => {
    expect(await forcedReadSeeing(['03h'], 'x\x1b[?10')).toEqual([]);
  });

  it('ignores what a program switched on before the read: it was running then, or is gone', async () => {
    expect(await forcedReadSeeing(['^[[<35;4;4M'], '\x1b[?1003h')).toEqual([prompt]);
  });
});

describe('probeNow, for a pane that just attached', () => {
  it('answers from a fresh read, without waiting for output', async () => {
    const h = harness(shellOnly);
    const watcher = createAgentWatcher(h.deps);
    watcher.track('pty-1', SHELL_PID, null);
    await watcher.probeNow('pty-1');
    expect(watcher.currentForeground('pty-1')).toEqual({ command: null, atPrompt: true });
    h.setRows(withClaude);
    await watcher.probeNow('pty-1');
    expect(h.reads()).toBe(2);
    expect(watcher.currentForeground('pty-1')).toEqual({ command: 'claude' });
  });

  it('stays unknown when output arrives during the read, and leaves the quiet timer to answer', async () => {
    const h = harness(shellOnly);
    const watcher = createAgentWatcher(h.deps);
    watcher.track('pty-1', SHELL_PID, null);
    const asked = watcher.probeNow('pty-1');
    watcher.noteOutput('pty-1');
    await asked;
    expect(watcher.currentForeground('pty-1')).toBeUndefined();
    expect(h.emittedCommands).toEqual([]);
    h.clock.advance(QUIET_MS);
    await settle();
    expect(h.emittedCommands).toEqual([{ ptyId: 'pty-1', command: null, atPrompt: true }]);
  });

  it('says nothing when the read fails, the pty is not tracked, or it was tracked anew meanwhile', async () => {
    const h = harness(null);
    const watcher = createAgentWatcher(h.deps);
    await watcher.probeNow('pty-1');
    expect(h.reads()).toBe(0);
    watcher.track('pty-1', SHELL_PID, null);
    await watcher.probeNow('pty-1');
    expect(watcher.currentForeground('pty-1')).toBeUndefined();
    h.setRows(shellOnly);
    const asked = watcher.probeNow('pty-1');
    watcher.untrack('pty-1');
    watcher.track('pty-1', SHELL_PID, null);
    await asked;
    expect(watcher.currentForeground('pty-1')).toBeUndefined();
    expect(h.emittedCommands).toEqual([]);
  });
});
