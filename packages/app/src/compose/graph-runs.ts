import { useMemo } from 'react';

import { useRunningRunIds, useWorkflowRevealStore, useWorkflows } from '@midnite/studio-feature-workflows/renderer';

import { requestHandoff } from '../services/handoff';

/** Graph names by id, for the run headers in Sessions and in the terminal list; `undefined` while loading. */
export function useGraphNames(): ReadonlyMap<string, string> | undefined {
  const data = useWorkflows().data;
  return useMemo(() => (data ? new Map(data.map((w) => [w.id, w.name])) : undefined), [data]);
}

/** Which of these runs are still going. */
export function useRunningGraphRuns(runs: readonly { workflowId: string }[]): ReadonlySet<string> {
  return useRunningRunIds(runs.map((run) => run.workflowId));
}

/** Opens the Graphs view on one run. Graphs belong to the Agents app; Studio's hand-off seam navigates in-process. */
export function revealGraphRun(ref: { workflowId: string; runId: string }): void {
  useWorkflowRevealStore.getState().reveal(ref);
  void requestHandoff({ app: 'agents', view: 'workflows' });
}
