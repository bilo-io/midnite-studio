import { z } from 'zod';

/**
 * Local CI with `act` (Phase 119 Theme D). The wire shapes for "Run this workflow here": the probe for
 * `act` and a container runtime, a repo's workflows and their jobs, one job run (log lines pushed on
 * `EVENT_CHANNELS.actLog`, a final result answered on the invoke) and cancel. Every op answers a
 * `GitOpResult`-style envelope; nothing throws across IPC.
 */

export const ActToolSchema = z.object({
  found: z.boolean(),
  path: z.string().optional(),
  version: z.string().optional(),
});
export type ActTool = z.infer<typeof ActToolSchema>;

export const ContainerRuntimeKindSchema = z.enum(['docker', 'podman']);
export type ContainerRuntimeKind = z.infer<typeof ContainerRuntimeKindSchema>;

export const ActContainerRuntimeSchema = z.object({
  found: z.boolean(),
  kind: ContainerRuntimeKindSchema.optional(),
  path: z.string().optional(),
  /** The daemon answered `info`; a binary that is installed but stopped is `found` and not `running`. */
  running: z.boolean(),
});
export type ActContainerRuntime = z.infer<typeof ActContainerRuntimeSchema>;

export const ActStatusSchema = z.object({
  act: ActToolSchema,
  runtime: ActContainerRuntimeSchema,
});
export type ActStatus = z.infer<typeof ActStatusSchema>;

/** Why a job is listed but not runnable here. */
export const ActSkipReasonSchema = z.enum(['macos', 'windows', 'self-hosted']);
export type ActSkipReason = z.infer<typeof ActSkipReasonSchema>;

export const ActJobSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The literal `runs-on` labels; an expression (`${{ matrix.os }}`) is kept verbatim. */
  runsOn: z.array(z.string()),
  needs: z.array(z.string()),
  /** Set when `act` cannot run the job in a Linux container; the UI reports it and does not offer Run. */
  skip: ActSkipReasonSchema.optional(),
  /** Set on one expansion of a `strategy.matrix` job: the combination's values, in key order. */
  matrix: z.record(z.string(), z.string()).optional(),
});
export type ActJob = z.infer<typeof ActJobSchema>;

export const ActWorkflowSchema = z.object({
  /** Repo-relative path, e.g. `.github/workflows/ci.yml`. */
  file: z.string(),
  name: z.string(),
  jobs: z.array(ActJobSchema),
});
export type ActWorkflow = z.infer<typeof ActWorkflowSchema>;

export const ActStatusRequest = z.object({}).strict();
export const ActWorkflowsRequest = z.object({ repoId: z.string().min(1) });
export const ActRunRequest = z.object({
  repoId: z.string().min(1),
  /** One of the paths `actWorkflows` listed; main re-validates it stays under `.github/workflows`. */
  workflow: z.string().min(1),
  job: z.string().min(1),
  /** The caller's id for this run; log events carry it. Main generates one when absent. */
  runId: z.string().min(1).optional(),
  /** The GitHub event act simulates (default `push`). */
  event: z.string().min(1).optional(),
  /** One matrix combination of the job (an `ActJob.matrix`); act runs just that cell. */
  matrix: z.record(z.string().regex(/^[\w-]+$/), z.string().max(200)).optional(),
});
export const ActCancelRequest = z.object({ runId: z.string().min(1) });

/**
 * A compatibility finding: a step that failed in the local run while the same job on GitHub was green
 * for the same commit. The local container is the suspect (a missing tool, a different image), not the code.
 */
export const ActFindingSchema = z.object({
  kind: z.literal('local-only-failure'),
  workflow: z.string(),
  job: z.string(),
  step: z.string(),
  message: z.string(),
});
export type ActFinding = z.infer<typeof ActFindingSchema>;

export const ActRunResultSchema = z.object({
  runId: z.string(),
  exitCode: z.number().nullable(),
  /** The run was cancelled (killed) rather than finished on its own. */
  cancelled: z.boolean(),
  /** Set when the job was reported and not run (its `runs-on` act cannot give a Linux container for). */
  skipped: ActSkipReasonSchema.optional(),
  /** Compatibility findings against GitHub's result for the same commit, when a remote result was available. */
  findings: z.array(ActFindingSchema).optional(),
  durationMs: z.number(),
});
export type ActRunResult = z.infer<typeof ActRunResultSchema>;

export const ActLogEventSchema = z.object({
  runId: z.string(),
  stream: z.enum(['stdout', 'stderr']),
  line: z.string(),
});
export type ActLogEvent = z.infer<typeof ActLogEventSchema>;
