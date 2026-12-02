import { RunsListRequestSchema, type ClosedSession, type Commit, type CouncilRun, type LoopRunRecord, type WorkflowRun } from '@midnite/studio-shared';
import { describe, expect, it, vi } from 'vitest';

import { createRunsChangeFeed } from './changes';
import { createRunsService, type RunsSources } from './index';

const REPO = { id: 'repo:/dev/app', path: '/dev/app' };

const loopRun = (over: Partial<LoopRunRecord> = {}): LoopRunRecord => ({
  id: 'loop-1',
  loopId: 'guard',
  sessionId: 'sess-loop',
  startedAt: 1_000,
  endedAt: 2_000,
  composedPrompt: '/midnite-guard sweep',
  checkedModifierIds: [],
  status: 'exited',
  exitCode: 0,
  ...over,
});

const closed = (over: Partial<ClosedSession> = {}): ClosedSession => ({
  id: 'sess-1',
  kind: 'agent',
  agentId: 'claude',
  title: 'claude',
  cwd: '/dev/app',
  repoId: REPO.id,
  createdAt: 3_000,
  closedAt: 4_000,
  exitCode: 0,
  reason: 'exited',
  transcriptBytes: 0,
  ...over,
});

const council = (over: Partial<CouncilRun> = {}): CouncilRun => ({
  id: 'council-run-1',
  councilId: 'c1',
  prompt: 'Should we ship?\nmore context',
  format: 'brainstorm',
  status: 'completed',
  synthProvider: 'claude',
  members: [],
  turns: [],
  createdAt: 5_000,
  updatedAt: 5_500,
  ...over,
});

const workflow = (over: Partial<WorkflowRun> = {}): WorkflowRun =>
  ({
    id: 'wf-run-1',
    workflowId: 'wf1',
    workflowName: 'Nightly',
    status: 'completed',
    nodes: [],
    edges: [],
    startedAt: 6_000,
    endedAt: 7_000,
    ...over,
  }) as WorkflowRun;

const commit = (sha: string, committerDate: number, sessionTrailers: string[] = []): Commit =>
  ({
    sha,
    parents: [],
    authorName: 'a',
    authorEmail: 'a@b',
    authorDate: committerDate,
    committerDate,
    refs: [],
    subject: sha,
    coAuthors: [],
    sessionTrailers,
  }) as unknown as Commit;

function sources(over: Partial<RunsSources> = {}): RunsSources {
  return {
    loopRuns: async () => [loopRun()],
    councilRuns: async () => [council()],
    workflowRuns: async () => [workflow()],
    closedSessions: async () => [closed(), closed({ id: 'sess-loop', createdAt: 1_700_000_000_000, closedAt: 1_700_000_100_000 })],
    openSessionIds: async () => [],
    repos: async () => [REPO],
    readLog: async () => [],
    ...over,
  };
}

const query = (over: Record<string, unknown> = {}) => RunsListRequestSchema.parse(over);

describe('createRunsService.list', () => {
  it('merges the four ledgers newest first', async () => {
    const { runs, total } = await createRunsService(sources()).list(query());
    expect(runs.map((r) => `${r.kind}:${r.id}`)).toEqual([
      'workflow:wf-run-1',
      'council:council-run-1',
      'session:sess-1',
      'loop:loop-1',
    ]);
    expect(total).toBe(4);
  });

  it('applies the cap after the merge, not per source', async () => {
    const loops = Array.from({ length: 4 }, (_, i) => loopRun({ id: `l${i}`, sessionId: `s${i}`, startedAt: 10 + i }));
    const service = createRunsService(sources({ loopRuns: async () => loops, closedSessions: async () => [closed()] }));
    const { runs } = await service.list(query({ limit: 2 }));
    expect(runs.map((r) => r.id)).toEqual(['wf-run-1', 'council-run-1']);
  });

  it('keeps the rest of the list when one row is malformed or one ledger throws', async () => {
    const service = createRunsService(
      sources({
        loopRuns: async () => [loopRun(), { id: 42, nonsense: true }],
        councilRuns: async () => {
          throw new Error('disk on fire');
        },
      }),
    );
    const { runs } = await service.list(query());
    expect(runs.map((r) => r.kind).sort()).toEqual(['loop', 'session', 'workflow']);
  });

  it('lists an agent session a loop hosted once — as the loop run — and skips shell sessions', async () => {
    const service = createRunsService(
      sources({ closedSessions: async () => [closed({ id: 'sess-loop' }), closed({ id: 'shell', kind: 'shell' })] }),
    );
    const { runs } = await service.list(query({ kind: 'session' }));
    expect(runs).toEqual([]);
  });

  it('takes a loop run’s repo and skill from its session and definition, and leaves councils unknown', async () => {
    const { runs } = await createRunsService(sources()).list(query());
    const loop = runs.find((r) => r.kind === 'loop');
    expect(loop?.repoId).toBe(REPO.id);
    expect(loop?.cwd).toBe('/dev/app');
    expect(loop?.skillId).toBe('loopGuard');
    expect(runs.find((r) => r.kind === 'council')?.repoId).toBeNull();
    expect(runs.find((r) => r.kind === 'council')?.label).toBe('Should we ship?');
  });

  it('scopes to one repo, and the unfiltered total still counts every ledger', async () => {
    const result = await createRunsService(sources()).list(query({ repoId: REPO.id }));
    expect(result.runs.map((r) => r.kind).sort()).toEqual(['loop', 'session']);
    expect(result.total).toBe(4);
  });
});

describe('createRunsService.get', () => {
  it('returns the stored prompt and the commits the session produced', async () => {
    const readLog = vi.fn(async () => [commit('in-window', 1_700_000_050), commit('trailer', 99_999, ['sess-loop']), commit('other', 99_999)]);
    const service = createRunsService(sources({ readLog }));
    const detail = await service.get({ kind: 'loop', id: 'loop-1' });
    expect(detail?.prompt).toBe('/midnite-guard sweep');
    expect(detail?.commits.state).toBe('found');
    if (detail?.commits.state === 'found') expect(detail.commits.commits.map((c) => c.sha)).toEqual(['in-window', 'trailer']);
    expect(readLog).toHaveBeenCalledWith('/dev/app', expect.objectContaining({ since: expect.any(Date), until: expect.any(Date) }));
  });

  it('still renders a run whose session was purged, and says so instead of showing no commits', async () => {
    const readLog = vi.fn(async () => []);
    const service = createRunsService(sources({ closedSessions: async () => [], readLog }));
    const detail = await service.get({ kind: 'loop', id: 'loop-1' });
    expect(detail?.run.id).toBe('loop-1');
    expect(detail?.commits).toEqual({ state: 'purged' });
    expect(readLog).not.toHaveBeenCalled();
  });

  it('a finished loop whose session is still open is not purged', async () => {
    const service = createRunsService(sources({ closedSessions: async () => [], openSessionIds: async () => ['sess-loop'] }));
    expect((await service.get({ kind: 'loop', id: 'loop-1' }))?.commits).toEqual({ state: 'running' });
  });

  it('counts a commit made just after the session closed (the 60s pad reaches the join)', async () => {
    const service = createRunsService(sources({ readLog: async () => [commit('late', 1_700_000_100 + 30), commit('too-late', 1_700_000_100 + 120)] }));
    const detail = await service.get({ kind: 'loop', id: 'loop-1' });
    if (detail?.commits.state !== 'found') throw new Error('expected commits');
    expect(detail.commits.commits.map((c) => c.sha)).toEqual(['late']);
  });

  it('resolves a stale loop repo id from the session cwd', async () => {
    const service = createRunsService(sources({ loopRuns: async () => [loopRun({ repoId: 'repo:gone' })] }));
    const { runs } = await service.list(RunsListRequestSchema.parse({ kind: 'loop' }));
    expect(runs[0]?.repoId).toBe(REPO.id);
  });

  it('a running loop with no closed session yet is running, not purged', async () => {
    const service = createRunsService(
      sources({ loopRuns: async () => [loopRun({ status: 'running', endedAt: undefined })], closedSessions: async () => [] }),
    );
    expect((await service.get({ kind: 'loop', id: 'loop-1' }))?.commits).toEqual({ state: 'running' });
  });

  it('a council run has its prompt and no session to track commits by', async () => {
    const detail = await createRunsService(sources()).get({ kind: 'council', id: 'council-run-1' });
    expect(detail?.prompt).toBe('Should we ship?\nmore context');
    expect(detail?.commits).toEqual({ state: 'untracked' });
  });

  it('a git read that fails is unavailable, and an unknown id is null', async () => {
    const service = createRunsService(
      sources({
        readLog: async () => {
          throw new Error('git broke');
        },
      }),
    );
    expect((await service.get({ kind: 'session', id: 'sess-1' }))?.commits).toEqual({ state: 'unavailable', reason: 'git broke' });
    expect(await service.get({ kind: 'session', id: 'nope' })).toBeNull();
  });
});

describe('createRunsChangeFeed', () => {
  it('pings once per burst, only for the watched ledgers, and stops when closed', () => {
    vi.useFakeTimers();
    try {
      let fire: (file: string | null) => void = () => undefined;
      const emit = vi.fn();
      const feed = createRunsChangeFeed({
        directory: '/u',
        files: ['council-runs.json'],
        emit,
        debounceMs: 50,
        watchDirectory: (_dir, onChange) => {
          fire = onChange;
          return { close: () => undefined };
        },
      });
      fire('unrelated.json');
      vi.advanceTimersByTime(100);
      expect(emit).not.toHaveBeenCalled();
      fire('council-runs.json');
      feed.notify();
      fire('council-runs.json');
      vi.advanceTimersByTime(100);
      expect(emit).toHaveBeenCalledTimes(1);
      feed.close();
      fire('council-runs.json');
      vi.advanceTimersByTime(100);
      expect(emit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
