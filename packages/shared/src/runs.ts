import { z } from 'zod';

import { AGENT_COMMAND_IDS, type AgentCommandId } from './domain/agent-command';
import { AgentCommandIdSchema, AgentRunKindSchema, AgentRunSchema, type AgentRun } from './domain/agent-run';
import { CommitSchema } from './domain/commit';

/**
 * The Runs list (Phase 94 Theme D): the four run ledgers — loop runs, councils, workflow runs and the
 * closed-session history — read as one list. Nothing here writes; each ledger keeps its own file and
 * format, and main projects them through Theme A's adapters.
 */

/** The server-side cap when a request names none, and the most one may ask for. */
export const RUNS_LIST_DEFAULT_LIMIT = 200;
export const RUNS_LIST_MAX_LIMIT = 1000;

/** `green` is a passing Check, `red` a failing one, `unchecked` no Check or one that could not run. */
export const RunVerdictFilterSchema = z.enum(['all', 'green', 'red', 'unchecked']);
export type RunVerdictFilter = z.infer<typeof RunVerdictFilterSchema>;

/**
 * One row of the list: an `AgentRun` whose repository may be unknown. Three of the four ledgers carry no
 * repo, and a row that cannot name one says so (`null`) rather than guessing.
 */
export const RunListItemSchema = AgentRunSchema.omit({ repoId: true, cwd: true, receipt: true }).extend({
  repoId: z.string().min(1).nullable(),
  cwd: z.string().min(1).nullable(),
});
export type RunListItem = z.infer<typeof RunListItemSchema>;

export const RunsListRequestSchema = z.object({
  /** Only this repository's runs. Absent lists every repository's, unknown ones included. */
  repoId: z.string().min(1).optional(),
  kind: AgentRunKindSchema.optional(),
  skillId: AgentCommandIdSchema.optional(),
  verdict: RunVerdictFilterSchema.default('all'),
  limit: z.number().int().min(1).max(RUNS_LIST_MAX_LIMIT).default(RUNS_LIST_DEFAULT_LIMIT),
});
export type RunsListInput = z.input<typeof RunsListRequestSchema>;
export type RunsListQuery = z.output<typeof RunsListRequestSchema>;

export const RunsListResultSchema = z.object({
  runs: z.array(RunListItemSchema),
  /** Every run across the ledgers before any filter, so an empty list can tell "none yet" from "none match". */
  total: z.number().int().nonnegative(),
});
export type RunsListResult = z.infer<typeof RunsListResultSchema>;

export const RunsGetRequestSchema = z.object({
  kind: AgentRunKindSchema,
  id: z.string().min(1),
});
export type RunRef = z.infer<typeof RunsGetRequestSchema>;

/**
 * The commits a run produced, or why they cannot be shown. `purged` is the session's record gone from
 * history: it never degrades to an empty `found`, which would read as "it changed nothing".
 */
export const RunCommitsSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('found'), commits: z.array(CommitSchema) }),
  z.object({ state: z.literal('purged') }),
  z.object({ state: z.literal('running') }),
  z.object({ state: z.literal('untracked') }),
  z.object({ state: z.literal('unavailable'), reason: z.string() }),
]);
export type RunCommits = z.infer<typeof RunCommitsSchema>;

export const RunDetailSchema = z.object({
  run: RunListItemSchema,
  /** The prompt the run was started with, as its ledger stored it. */
  prompt: z.string().optional(),
  commits: RunCommitsSchema,
});
export type RunDetail = z.infer<typeof RunDetailSchema>;

/** At most this many of a run's commits are read for its footprint, and this many unmatched paths listed. */
export const RUN_FOOTPRINT_MAX_COMMITS = 100;
export const RUN_FOOTPRINT_MAX_LISTED_PATHS = 50;
/** A run that touched a vendored tree could name tens of thousands of nodes; the IPC reply stops here. */
export const RUN_FOOTPRINT_MAX_NODES = 10_000;

/**
 * A run's footprint on the knowledge graph (Phase 94 Theme G): its commits → their changed paths → the
 * graph nodes extracted from those files. Files the graph has no node for — created after
 * `builtAtCommit`, or not something graphify extracts — are counted as unmatched, never dropped.
 */
export const RunFootprintSchema = z.object({
  repoId: z.string(),
  builtAtCommit: z.string(),
  /** Commits read (at most {@link RUN_FOOTPRINT_MAX_COMMITS}); `commitsSkipped` were past the cap. */
  commitCount: z.number().int().nonnegative(),
  commitsSkipped: z.number().int().nonnegative(),
  nodeIds: z.array(z.string()),
  /** True when `nodeIds` was cut at {@link RUN_FOOTPRINT_MAX_NODES}. */
  nodeIdsTruncated: z.boolean().default(false),
  matchedPathCount: z.number().int().nonnegative(),
  unmatchedPathCount: z.number().int().nonnegative(),
  /** The first {@link RUN_FOOTPRINT_MAX_LISTED_PATHS} unmatched paths, repo-relative. */
  unmatchedPaths: z.array(z.string()),
});
export type RunFootprint = z.infer<typeof RunFootprintSchema>;

const COMMAND_IDS: ReadonlySet<string> = new Set(AGENT_COMMAND_IDS);

/** Narrows a free-form id (a loop's `agentCommandId`) to the command enum, or undefined. */
export function asAgentCommandId(value: string | undefined): AgentCommandId | undefined {
  return value !== undefined && COMMAND_IDS.has(value) ? (value as AgentCommandId) : undefined;
}

/** An adapter's `AgentRun` as a list row, with its repository known or not. */
export function toRunListItem(run: AgentRun, repo: { repoId: string; cwd: string | null } | null): RunListItem {
  const { receipt: _receipt, repoId: _repoId, cwd: _cwd, ...rest } = run;
  return { ...rest, repoId: repo?.repoId ?? null, cwd: repo?.cwd ?? null };
}

/** The registered repository that holds `cwd` — the deepest one, so a nested checkout wins. */
export function repoForCwd(cwd: string, repos: readonly { id: string; path: string }[]): string | null {
  const norm = (p: string) => p.replace(/\/+$/, '');
  const target = norm(cwd);
  let best: { id: string; length: number } | null = null;
  for (const repo of repos) {
    const root = norm(repo.path);
    if (root.length === 0) continue;
    if (target === root || target.startsWith(`${root}/`)) {
      if (!best || root.length > best.length) best = { id: repo.id, length: root.length };
    }
  }
  return best?.id ?? null;
}

export function matchesVerdict(run: Pick<RunListItem, 'verdict'>, filter: RunVerdictFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'green':
      return run.verdict?.outcome === 'pass';
    case 'red':
      return run.verdict?.outcome === 'fail';
    case 'unchecked':
      return run.verdict === undefined || run.verdict.outcome === 'unavailable';
  }
}

export function matchesRunFilters(run: RunListItem, query: Omit<RunsListQuery, 'limit'>): boolean {
  if (query.repoId !== undefined && run.repoId !== query.repoId) return false;
  if (query.kind !== undefined && run.kind !== query.kind) return false;
  if (query.skillId !== undefined && run.skillId !== query.skillId) return false;
  return matchesVerdict(run, query.verdict);
}

/**
 * Merge the ledgers' rows into one list: filtered, newest first, and capped **after** the merge, so one
 * busy ledger can never crowd another's newer rows out. Ties keep a stable order by kind then id.
 */
export function mergeRuns(sources: readonly (readonly RunListItem[])[], query: RunsListQuery): RunsListResult {
  const all = sources.flat();
  const runs = all
    .filter((run) => matchesRunFilters(run, query))
    .sort(
      (a, b) =>
        b.startedAt - a.startedAt || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id),
    )
    .slice(0, query.limit);
  return { runs, total: all.length };
}
