import type { Forge, ForgeRun, ForgeRunDetailResult, ForgeRunsResult, ForgeWorkflowsResult } from '@midnite/studio-shared';

import type { RemoteJobConclusion } from './compat-findings';

/**
 * Where a failed local `act` run learns what GitHub did with the same job at the same commit (Phase 119
 * Theme D's compatibility findings). The forge feature cannot be imported from here, so the reads arrive
 * through {@link RemoteRunsReader}, a structural slice of its `ForgeAdapter` that the real adapter satisfies.
 *
 * Every answer that is not a clean "this job, at this commit, completed green/red on GitHub" is `null`:
 * no commit, no GitHub remote, no run for the commit, a run still going, a lookup that errored. `null`
 * means no finding, never a failed run.
 */
export type RemoteRunsReader = {
  listRuns: (forge: Forge, options: { limit: number; branch?: string; workflow?: string }) => Promise<ForgeRunsResult>;
  listRunsForCommit?: (forge: Forge, sha: string) => Promise<ForgeRunsResult>;
  runDetail: (forge: Forge, runId: string) => Promise<ForgeRunDetailResult>;
  listWorkflows: (forge: Forge) => Promise<ForgeWorkflowsResult>;
};

export type RemoteConclusionPorts = {
  /** The commit the local run used: the checkout's `HEAD`, or null when it has none. */
  headSha: (repoId: string) => Promise<string | null>;
  /** The repository's primary forge and its adapter, or null. */
  resolve: (repoId: string) => Promise<{ forge: Forge; adapter: RemoteRunsReader } | null>;
};

export type RemoteConclusionRequest = {
  repoId: string;
  /** Repo-relative workflow path, `.github/workflows/<file>`. */
  workflow: string;
  /** The job id under `jobs:`. */
  job: string;
  /** The job's display name as GitHub shows it (`name:`, with ` (a, b)` for a matrix cell). */
  name?: string;
};

/** How far back the fallback (no per-commit listing) looks for the commit's runs. */
const RECENT_RUNS = 100;

/** Newest first: a re-run of the same workflow supersedes the attempt before it. */
const newest = (a: ForgeRun, b: ForgeRun) =>
  b.createdAt.localeCompare(a.createdAt) || (b.attempt ?? 0) - (a.attempt ?? 0);

export function createRemoteConclusion(ports: RemoteConclusionPorts): (req: RemoteConclusionRequest) => Promise<RemoteJobConclusion> {
  return async (req) => {
    const sha = await ports.headSha(req.repoId);
    if (!sha) return null;
    const pair = await ports.resolve(req.repoId);
    // The finding reads "passed on GitHub": another forge's runner is not the comparison it promises.
    if (!pair || pair.forge.kind !== 'github') return null;
    const { forge, adapter } = pair;

    const workflows = await adapter.listWorkflows(forge);
    if (workflows.error) return null;
    const workflowId = workflows.workflows.find((w) => w.path === req.workflow)?.id;
    if (!workflowId) return null;

    const listed = adapter.listRunsForCommit
      ? await adapter.listRunsForCommit(forge, sha)
      : await adapter.listRuns(forge, { limit: RECENT_RUNS, workflow: workflowId });
    if (listed.error) return null;
    const run = listed.runs.filter((r) => r.headSha === sha && r.workflowId === workflowId).sort(newest)[0];
    if (!run || run.status !== 'completed') return null;

    const detail = await adapter.runDetail(forge, run.id);
    if (detail.error || !detail.detail) return null;
    // GitHub shows a job by its display name (the id only when it has no `name:`, which `parseWorkflow` already
    // falls back to), so the id alone could match a different job that happens to be named like it.
    const name = req.name ?? req.job;
    const job = detail.detail.jobs.find((j) => j.name === name);
    if (!job || job.status !== 'completed') return null;
    if (job.conclusion === 'success') return 'success';
    if (job.conclusion === 'failure') return 'failure';
    return null;
  };
}
