import {
  ClosedSessionSchema,
  CouncilRunSchema,
  DEFAULT_LOOPS,
  LoopRunRecordSchema,
  WORKFLOW_SESSION_REPO_ID,
  WorkflowRunSchema,
  asAgentCommandId,
  commitsForSession,
  fromClosedSession,
  fromLoopRun,
  fromWorkflowRun,
  mergeRuns,
  repoForCwd,
  toRunListItem,
  type AgentRun,
  type AgentRunStatus,
  type ClosedSession,
  type Commit,
  type CouncilRun,
  type LoopRunRecord,
  type RunCommits,
  type RunDetail,
  type RunListItem,
  type RunRef,
  type RunsListQuery,
  type RunsListResult,
  type WorkflowRun,
} from '@midnite/studio-shared';
import type { z } from 'zod';

/**
 * Runs (Phase 94 Theme D): the loop, council, workflow and session ledgers as one list.
 *
 * Read-only by construction — every source is a `load`/`list` function, and nothing here can write a
 * ledger, so each keeps its own file, format and cap. A source that throws, or a row in one that no
 * longer parses, costs only that source or that row: the rest of the list still renders (the same
 * one-bad-row tolerance `parseStoredLoopRuns` has).
 */

export type RunsRepo = { id: string; path: string };

export type RunsSources = {
  loopRuns: () => Promise<readonly unknown[]>;
  councilRuns: () => Promise<readonly unknown[]>;
  workflowRuns: () => Promise<readonly unknown[]>;
  closedSessions: () => Promise<readonly unknown[]>;
  /** Ids of every session still open (saved or live): its run may have ended while the session has not. */
  openSessionIds: () => Promise<readonly string[]>;
  repos: () => Promise<readonly RunsRepo[]>;
  /** The repository's log between two instants, every ref — git-engine's NUL-delimited `readLog`. */
  readLog: (repoPath: string, window: { since: Date; until: Date }) => Promise<Commit[]>;
};

export type RunsService = {
  list: (query: RunsListQuery) => Promise<RunsListResult>;
  get: (ref: RunRef) => Promise<RunDetail | null>;
};

/** Commits made just before the session's start or just after its end still count — a clock skew, a slow hook. */
const COMMIT_WINDOW_PAD_MS = 60_000;
const UNKNOWN = '?';

async function safeRows<T>(load: () => Promise<readonly unknown[]>, schema: z.ZodType<T>): Promise<T[]> {
  let raw: readonly unknown[];
  try {
    raw = await load();
  } catch {
    return [];
  }
  const rows: T[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const parsed = schema.safeParse(entry);
    if (parsed.success) rows.push(parsed.data);
  }
  return rows;
}

const COUNCIL_STATUS: Record<CouncilRun['status'], AgentRunStatus> = {
  running: 'running',
  synthesizing: 'running',
  completed: 'exited',
  failed: 'exited',
  timeout: 'exited',
  cancelled: 'stopped',
};

function firstLine(text: string, max = 80): string {
  const line = text.trim().split('\n')[0]?.trim() ?? '';
  const label = line.length > max ? `${line.slice(0, max - 1)}…` : line;
  return label.length > 0 ? label : 'Council run';
}

function fromCouncilRun(run: CouncilRun): AgentRun {
  const status = COUNCIL_STATUS[run.status];
  return {
    id: run.id,
    kind: 'council',
    repoId: UNKNOWN,
    cwd: UNKNOWN,
    label: firstLine(run.prompt),
    startedAt: run.createdAt,
    endedAt: status === 'running' ? undefined : run.updatedAt,
    status,
    exitCode: run.status === 'completed' ? 0 : run.status === 'failed' || run.status === 'timeout' ? 1 : undefined,
    sourceId: run.councilId,
  };
}

type Loaded = {
  loops: LoopRunRecord[];
  councils: CouncilRun[];
  workflows: WorkflowRun[];
  sessions: ClosedSession[];
  repos: readonly RunsRepo[];
};

/** A carried repo id when it is still open in the app, else the repo that holds `cwd`, else the id as carried. */
function resolveRepo(carried: string | undefined, cwd: string | null, repos: readonly RunsRepo[]): string | null {
  if (carried !== undefined && repos.some((r) => r.id === carried)) return carried;
  return (cwd ? repoForCwd(cwd, repos) : null) ?? carried ?? null;
}

function loopRow(record: LoopRunRecord, sessionsById: ReadonlyMap<string, ClosedSession>, repos: readonly RunsRepo[]) {
  const loop = DEFAULT_LOOPS.find((l) => l.id === record.loopId);
  const session = sessionsById.get(record.sessionId);
  const cwd = session?.cwd ?? null;
  const repoId = resolveRepo(record.repoId ?? session?.repoId, cwd, repos);
  const run = fromLoopRun(record, {
    repoId: repoId ?? UNKNOWN,
    cwd: cwd ?? UNKNOWN,
    label: loop?.label ?? record.loopId,
    agentId: loop?.agentId,
    skillId: asAgentCommandId(loop?.agentCommandId),
    verdict: record.verdict,
  });
  return toRunListItem(run, repoId ? { repoId, cwd } : null);
}

function project(data: Loaded): { rows: RunListItem[][]; loopsById: Map<string, LoopRunRecord> } {
  const sessionsById = new Map(data.sessions.map((s) => [s.id, s]));
  const loopSessionIds = new Set(data.loops.map((r) => r.sessionId));

  const loops = data.loops.map((record) => loopRow(record, sessionsById, data.repos));
  const councils = data.councils.map((run) => toRunListItem(fromCouncilRun(run), null));
  const workflows = data.workflows.map((run) =>
    toRunListItem(fromWorkflowRun(run, { repoId: UNKNOWN, cwd: UNKNOWN, label: run.workflowName }), null),
  );
  // An agent session that a loop or a workflow hosted is already that run's row; listing it twice
  // would count one piece of work as two.
  const sessions = data.sessions
    .filter((s) => s.kind === 'agent' && !loopSessionIds.has(s.id) && s.repoId !== WORKFLOW_SESSION_REPO_ID)
    .map((s) => {
      const repoId = resolveRepo(s.repoId, s.cwd, data.repos) ?? s.repoId;
      return toRunListItem(fromClosedSession(s), { repoId, cwd: s.cwd });
    });
  return { rows: [loops, councils, workflows, sessions], loopsById: new Map(data.loops.map((r) => [r.id, r])) };
}

export function createRunsService(sources: RunsSources): RunsService {
  async function load(): Promise<Loaded> {
    const [loops, councils, workflows, sessions, repos] = await Promise.all([
      safeRows(sources.loopRuns, LoopRunRecordSchema),
      safeRows(sources.councilRuns, CouncilRunSchema),
      safeRows(sources.workflowRuns, WorkflowRunSchema),
      safeRows(sources.closedSessions, ClosedSessionSchema),
      sources.repos().catch(() => [] as RunsRepo[]),
    ]);
    return { loops, councils, workflows, sessions, repos };
  }

  async function commitsFor(run: RunListItem, sessions: readonly ClosedSession[], repos: readonly RunsRepo[]): Promise<RunCommits> {
    if (!run.sessionId) return { state: 'untracked' };
    const session = sessions.find((s) => s.id === run.sessionId);
    if (!session) {
      // Not closed yet is not purged: a FAB loop's session stays open after its run ends.
      if (run.status === 'running') return { state: 'running' };
      const open = await sources.openSessionIds().catch(() => [] as readonly string[]);
      return open.includes(run.sessionId) ? { state: 'running' } : { state: 'purged' };
    }
    const repo = repos.find((r) => r.id === (run.repoId ?? session.repoId));
    if (!repo) return { state: 'unavailable', reason: 'The repository this run worked in is not open in the app.' };
    try {
      const log = await sources.readLog(repo.path, {
        since: new Date(session.createdAt - COMMIT_WINDOW_PAD_MS),
        until: new Date(session.closedAt + COMMIT_WINDOW_PAD_MS),
      });
      // The join re-applies the session window, so the pad goes on the session it is given.
      const padded = {
        ...session,
        repoId: repo.id,
        createdAt: Math.max(0, session.createdAt - COMMIT_WINDOW_PAD_MS),
        closedAt: session.closedAt + COMMIT_WINDOW_PAD_MS,
      };
      return { state: 'found', commits: commitsForSession(log, padded) };
    } catch (err) {
      return { state: 'unavailable', reason: err instanceof Error ? err.message : String(err) };
    }
  }

  return {
    async list(query) {
      const { rows } = project(await load());
      return mergeRuns(rows, query);
    },

    async get(ref) {
      const data = await load();
      const { rows, loopsById } = project(data);
      const run = rows.flat().find((r) => r.kind === ref.kind && r.id === ref.id);
      if (!run) return null;
      const prompt =
        run.kind === 'loop'
          ? loopsById.get(run.id)?.composedPrompt
          : run.kind === 'council'
            ? data.councils.find((c) => c.id === run.id)?.prompt
            : undefined;
      const commits = await commitsFor(run, data.sessions, data.repos);
      return { run, ...(prompt !== undefined ? { prompt } : {}), commits };
    },
  };
}
