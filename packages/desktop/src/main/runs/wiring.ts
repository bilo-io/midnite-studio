import { createCouncilsRunsStore } from '@midnite/studio-feature-councils/main';
import { createWorkflowRunsStore } from '@midnite/studio-feature-workflows/main';
import { readLog } from '@midnite/studio-git-engine';
import { EVENT_CHANNELS } from '@midnite/studio-shared';

import { registerRunsHandlers } from '../ipc/runs-handlers';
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
  registerRunsHandlers(
    createRunsService({
      loopRuns: listLoopRuns,
      councilRuns: () => councils.load(),
      workflowRuns: () => workflows.load(),
      closedSessions: () => deps.sessionHistory.list(),
      openSessionIds: listSessionIds,
      repos: async () => repoEntries(),
      readLog: (repoPath, { since, until }) =>
        readLog(repoPath, { all: true, since: since.toISOString(), until: until.toISOString() }),
    }),
  );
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
