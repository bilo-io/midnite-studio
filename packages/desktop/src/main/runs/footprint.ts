import { footprintForPaths, type QueryIndex } from '@midnite/studio-knowledge';
import {
  RUN_FOOTPRINT_MAX_COMMITS,
  RUN_FOOTPRINT_MAX_LISTED_PATHS,
  RUN_FOOTPRINT_MAX_NODES,
  type RunCommits,
  type RunFootprint,
  type RunRef,
} from '@midnite/studio-shared';

import type { RunsRepo, RunsService } from './index';

/**
 * A run's footprint on the knowledge graph (Phase 94 Theme G): `commitsForSession` (via the run detail)
 * → each commit's changed paths → the graph nodes extracted from those files. Read-only.
 *
 * A file the graph does not know — created after `built_at_commit`, or one graphify does not extract —
 * is counted as unmatched and listed (the first {@link RUN_FOOTPRINT_MAX_LISTED_PATHS}), never dropped:
 * with a graph some commits behind, that is the common case, not the edge one.
 */
export type RunFootprintDeps = {
  runs: Pick<RunsService, 'get'>;
  repos: () => Promise<readonly RunsRepo[]>;
  /** Repo-relative paths each commit changed, keyed by sha — one batched git call. An unknown sha is absent. */
  changedPaths: (repoPath: string, shas: readonly string[]) => Promise<Record<string, readonly string[]>>;
  /** The repo's knowledge graph index, or why there is none. */
  graph: (repoPath: string) => Promise<{ ok: true; index: QueryIndex } | { ok: false; message: string }>;
};

export type RunFootprintResult = { ok: true; footprint: RunFootprint } | { ok: false; message: string };

const NO_COMMITS: Record<Exclude<RunCommits['state'], 'found'>, string> = {
  purged: 'This run’s session was purged, so its commits can no longer be traced.',
  running: 'This run’s session is still open; its footprint is drawn once it closes.',
  untracked: 'This kind of run has no session of its own, so its commits are not traced.',
  unavailable: 'This run’s commits could not be read.',
};

export async function runFootprint(ref: RunRef, deps: RunFootprintDeps): Promise<RunFootprintResult> {
  const detail = await deps.runs.get(ref);
  if (!detail) return { ok: false, message: 'That run is no longer in its ledger.' };
  if (detail.commits.state !== 'found') return { ok: false, message: NO_COMMITS[detail.commits.state] };
  if (detail.commits.commits.length === 0) return { ok: false, message: 'This run made no commits, so it has no footprint.' };

  const repoId = detail.run.repoId;
  const repo = (await deps.repos()).find((r) => r.id === repoId);
  if (!repoId || !repo) return { ok: false, message: 'The repository this run worked in is not open in the app.' };

  const graph = await deps.graph(repo.path);
  if (!graph.ok) return { ok: false, message: graph.message };

  const commits = detail.commits.commits.slice(0, RUN_FOOTPRINT_MAX_COMMITS);
  const changed = await deps.changedPaths(repo.path, commits.map((c) => c.sha));
  const paths = new Set<string>();
  for (const commit of commits) for (const path of changed[commit.sha] ?? []) paths.add(path);

  const { nodeIds, matchedPaths, unmatchedPaths } = footprintForPaths(graph.index, [...paths]);
  return {
    ok: true,
    footprint: {
      repoId,
      builtAtCommit: graph.index.builtAtCommit,
      commitCount: commits.length,
      commitsSkipped: detail.commits.commits.length - commits.length,
      nodeIds: nodeIds.slice(0, RUN_FOOTPRINT_MAX_NODES),
      nodeIdsTruncated: nodeIds.length > RUN_FOOTPRINT_MAX_NODES,
      matchedPathCount: matchedPaths.length,
      unmatchedPathCount: unmatchedPaths.length,
      unmatchedPaths: unmatchedPaths.slice(0, RUN_FOOTPRINT_MAX_LISTED_PATHS),
    },
  };
}
