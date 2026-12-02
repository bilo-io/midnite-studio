import { createCouncilsRunsStore } from '@midnite/studio-feature-councils/main';
import { createWorkflowRunsStore } from '@midnite/studio-feature-workflows/main';
import { readChangedPaths, readLog } from '@midnite/studio-git-engine';
import { EVENT_CHANNELS, KNOWLEDGE_GRAPH_MISSING_MESSAGE } from '@midnite/studio-shared';

import { registerRunsHandlers } from '../ipc/runs-handlers';
import { loadAgentGraph } from '../knowledge/agent-graph';
import { listLoopRuns, onLoopRunsChanged } from '../loop-runs';
import { repoEntries } from '../repo-registry';
import { listSessionIds } from '../terminal-service';
import { createRunsChangeFeed, type RunsChangeFeed } from './changes';
import { createRunsService } from './index';

/** The ledger files under `userData` whose writes re-emit `runs:changed`. The loop ledger announces itself. */
const WATCHED_LEDGERS = ['council-runs.json', 'workflow-runs.json', 'session-history.json'] as const;

/**
 * Boot wiring for Runs (Phase 94 Theme D). The council and workflow stores are fresh read-only instances
 * over their features' own files — their `load` reads the file every call, and nothing here calls
 * `save` — while the session history is the shared instance, whose cache is what stays coherent.
 */
export function wireRuns(deps: {
  userData: string;
  sessionHistory: { list: () => Promise<readonly unknown[]> };
  broadcast: (channel: string, payload: unknown) => void;
}): RunsChangeFeed {
  const councils = createCouncilsRunsStore(deps.userData);
  const workflows = createWorkflowRunsStore(deps.userData);
  const service = createRunsService({
    loopRuns: listLoopRuns,
    councilRuns: () => councils.load(),
    workflowRuns: () => workflows.load(),
    closedSessions: () => deps.sessionHistory.list(),
    openSessionIds: listSessionIds,
    repos: async () => repoEntries(),
    readLog: (repoPath, { since, until }) =>
      readLog(repoPath, { all: true, since: since.toISOString(), until: until.toISOString() }),
  });
  registerRunsHandlers(service, {
    repos: async () => repoEntries(),
    // One batched `git log --name-only`; a merge counts against its first parent, as in the inspector.
    changedPaths: readChangedPaths,
    // `repoPath` is the registered (main) checkout, which is where the Knowledge view reads its graph too
    // — so the footprint and the canvas it lights are always the same graph. No worktree fallback here.
    graph: async (repoPath) => {
      const loaded = await loadAgentGraph(repoPath);
      if (loaded.ok) return { ok: true, index: loaded.index };
      return { ok: false, message: loaded.kind === 'absent' ? KNOWLEDGE_GRAPH_MISSING_MESSAGE : loaded.message };
    },
  });
  const feed = createRunsChangeFeed({
    directory: deps.userData,
    files: WATCHED_LEDGERS,
    emit: () => deps.broadcast(EVENT_CHANNELS.runsChanged, undefined),
  });
  const offLoops = onLoopRunsChanged(feed.notify);
  return {
    notify: feed.notify,
    close: () => {
      offLoops();
      feed.close();
    },
  };
}
