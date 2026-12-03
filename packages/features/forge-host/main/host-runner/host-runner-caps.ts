/**
 * Caps for host jobs (Phase 119 Theme L.4). macOS has no cgroups, so the caps are what the OS does offer, stated as
 * they are:
 *  - one job at a time: the supervisor runs tickets one after another. More than one would need one account per
 *    slot, because the clean-up kills every process the account owns;
 *  - a wall-clock limit, enforced by the supervisor's watchdog;
 *  - a CPU-time limit per process (`ulimit -t`), a process-count limit (`ulimit -u`), and `taskpolicy -c utility`
 *    so a job yields the CPU to the Mac's owner. None of these is a core count or a memory limit, which macOS
 *    cannot set per job.
 *
 * On timeout, and after every job, the supervisor kills every process the account owns, not just the job's process
 * tree: Playwright starts its browsers detached (a new process group, re-parented to launchd once their parent
 * dies) and Electron's helpers do the same, so a walk down from the job's pid misses exactly the leftovers that
 * matter. {@link planHostReap} is that rule as a pure function; the app runs it over `ps` to report leftovers the
 * supervisor did not clean.
 */

export type HostRunnerCaps = {
  /** Wall clock per job. */
  timeoutMinutes: number;
  /** CPU seconds per process (`ulimit -t`). */
  cpuSecondsPerProcess: number;
  /** Processes the account may have at once (`ulimit -u`). */
  maxProcesses: number;
  /** Seconds between SIGTERM and SIGKILL when a job is cleaned up. */
  killGraceSeconds: number;
};

export const HOST_DEFAULT_CAPS: HostRunnerCaps = { timeoutMinutes: 60, cpuSecondsPerProcess: 3600, maxProcesses: 1024, killGraceSeconds: 10 };

const LIMITS: Record<keyof HostRunnerCaps, [number, number]> = {
  timeoutMinutes: [1, 360],
  cpuSecondsPerProcess: [60, 6 * 3600],
  maxProcesses: [64, 4096],
  killGraceSeconds: [1, 60],
};

/** Defaults filled in and every value clamped to its range, so a bad setting can never lift a cap. */
export function hostCapsNormalize(partial: Partial<HostRunnerCaps> | undefined): HostRunnerCaps {
  const caps = { ...HOST_DEFAULT_CAPS };
  for (const key of Object.keys(LIMITS) as (keyof HostRunnerCaps)[]) {
    const v = partial?.[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const [min, max] = LIMITS[key];
    caps[key] = Math.min(max, Math.max(min, Math.round(v)));
  }
  return caps;
}

export type PsRow = { pid: number; ppid: number; uid: number; command: string };

/** `ps -axo uid=,pid=,ppid=,command=` → rows. The command keeps its spaces; unreadable lines are skipped. */
export function parsePsRows(text: string): PsRow[] {
  const rows: PsRow[] = [];
  for (const line of text.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (m) rows.push({ uid: Number(m[1]), pid: Number(m[2]), ppid: Number(m[3]), command: m[4]!.trim() });
  }
  return rows;
}

export type LeftoverKind = 'electron' | 'playwright-browser' | 'other';

/** What a leftover is, for the dashboard: Electron (and its helpers), a Playwright-driven browser, or anything else. */
export function leftoverKind(command: string): LeftoverKind {
  if (/ms-playwright|playwright|chrome-headless-shell|Chromium\.app|Google Chrome for Testing|firefox|webkit/i.test(command)) return 'playwright-browser';
  if (/electron|Electron Helper|chrome_crashpad_handler/i.test(command)) return 'electron';
  return 'other';
}

export type HostReapPlan = {
  /** Every process the account owns, children before parents so nothing is re-spawned mid-sweep. */
  kill: number[];
  leftovers: { pid: number; kind: LeftoverKind; command: string }[];
  /** The processes a walk down the job's tree would have found; the rest escaped it (new process group, re-parented). */
  inJobTree: number[];
};

/** The descendants of `root` (inclusive) in a process table. */
export function processTree(rows: readonly PsRow[], root: number): number[] {
  const children = new Map<number, number[]>();
  for (const r of rows) children.set(r.ppid, [...(children.get(r.ppid) ?? []), r.pid]);
  const out: number[] = [];
  const stack = [root];
  const seen = new Set<number>();
  while (stack.length > 0) {
    const pid = stack.pop()!;
    if (seen.has(pid)) continue;
    seen.add(pid);
    if (rows.some((r) => r.pid === pid)) out.push(pid);
    stack.push(...(children.get(pid) ?? []));
  }
  return out;
}

/**
 * The sweep after a job: every process whose uid is the account's. `jobPid` (the job's top process, when known) is
 * only used to show which leftovers escaped its tree. Processes of any other uid are never touched, whatever their
 * parent is.
 */
export function planHostReap(rows: readonly PsRow[], options: { accountUid: number; jobPid?: number }): HostReapPlan {
  const own = rows.filter((r) => r.uid === options.accountUid && r.pid > 1);
  const depth = (pid: number): number => {
    let d = 0;
    let cur = own.find((r) => r.pid === pid);
    const seen = new Set<number>();
    while (cur && !seen.has(cur.pid)) {
      seen.add(cur.pid);
      d += 1;
      const parent = cur.ppid;
      cur = own.find((r) => r.pid === parent);
    }
    return d;
  };
  const kill = [...own].sort((a, b) => depth(b.pid) - depth(a.pid) || b.pid - a.pid).map((r) => r.pid);
  const tree = options.jobPid === undefined ? [] : processTree(own, options.jobPid);
  return {
    kill,
    leftovers: own.map((r) => ({ pid: r.pid, kind: leftoverKind(r.command), command: r.command })),
    inJobTree: tree,
  };
}

/** The wall-clock watchdog's decision at `elapsedSeconds` into a job. */
export function hostWatchdog(elapsedSeconds: number, caps: HostRunnerCaps): 'run' | 'term' | 'kill' {
  const limit = caps.timeoutMinutes * 60;
  if (elapsedSeconds < limit) return 'run';
  return elapsedSeconds < limit + caps.killGraceSeconds ? 'term' : 'kill';
}
