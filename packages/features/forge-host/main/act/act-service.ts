import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  failure,
  ok,
  redactRecord,
  type ActFinding,
  type ActLogEvent,
  type ActRunResult,
  type ActStatus,
  type ActWorkflow,
  type GitOpResult,
} from '@midnite/studio-shared';

import { compatFindings, failedActSteps, type RemoteJobConclusion } from './compat-findings';
import { detectAct, detectContainerRuntime } from './detect';
import type { ExecPort, RunningProcess } from './exec-port';
import type { RemoteConclusionRequest } from './remote-conclusion';
import { parseWorkflow } from './workflow-parse';

/**
 * "Run this workflow here" (Phase 119 Theme D): the headless service behind the `act*` channels.
 *
 * Every dependency is injected: the exec port (so tests never start `act` or a container), the repo
 * lookup (a `repoId` to a checkout, the same seam the mirror and forge features use) and the log sink.
 * Every method answers a `GitOpResult`; nothing throws across the boundary.
 *
 * What `act`'s defaults do and do not give (the sandbox guarantees are Theme E, not this slice): each
 * job runs in a Docker container from a catthehacker-style image with the checkout bind-mounted
 * read-write, so a step CAN modify the working tree. The container has full network access and the
 * host's docker socket is available to steps that ask for it. No secrets are passed unless `-s` is
 * given, and this slice never gives it. Nothing here confines CPU, memory or egress.
 */

export type ActServicePorts = {
  exec: ExecPort;
  /** The checkout for a repo id, or null when it is unknown. */
  resolveWorkdir: (repoId: string) => Promise<string | null> | string | null;
  /** Receives every output line of a running job. */
  emitLog: (event: ActLogEvent) => void;
  now?: () => number;
  /** GitHub's result for this job at the checkout's HEAD, to compare a failed local run against. Absent: no findings. */
  remoteConclusion?: (req: RemoteConclusionRequest) => Promise<RemoteJobConclusion>;
};

export type ActService = {
  status: () => Promise<GitOpResult<ActStatus>>;
  workflows: (repoId: string) => Promise<GitOpResult<{ workflows: ActWorkflow[] }>>;
  run: (req: { repoId: string; workflow: string; job: string; runId?: string; event?: string; matrix?: Record<string, string> }) => Promise<GitOpResult<ActRunResult>>;
  cancel: (runId: string) => Promise<GitOpResult>;
  /** Kill every live run (app quit). */
  dispose: () => void;
};

export const WORKFLOWS_DIR = '.github/workflows';
const WORKFLOW_PATH = /^\.github\/workflows\/[^/\0\\]+\.ya?ml$/;
const JOB_ID = /^[A-Za-z_][\w-]*$/;
const EVENT = /^[a-z_]+$/;

/** A repo-relative workflow path is only ever one of `.github/workflows/*.y(a)ml`: no `..`, no NUL, no nesting. */
export const isWorkflowPath = (p: string): boolean => WORKFLOW_PATH.test(p) && !p.includes('..');

export function createActService(ports: ActServicePorts): ActService {
  const now = ports.now ?? Date.now;
  const live = new Map<string, { proc: RunningProcess; cancelled: boolean }>();

  async function listWorkflows(cwd: string): Promise<ActWorkflow[]> {
    const names = await readdir(join(cwd, WORKFLOWS_DIR)).catch(() => [] as string[]);
    const out: ActWorkflow[] = [];
    for (const name of names.filter((n) => /\.ya?ml$/.test(n) && !n.includes('\0')).sort()) {
      const file = `${WORKFLOWS_DIR}/${name}`;
      const text = await readFile(join(cwd, file), 'utf8').catch(() => null);
      if (text !== null) out.push(parseWorkflow(file, text));
    }
    return out;
  }

  /** Compares a failed run with GitHub's result; a lookup that throws is no finding, never a failed run. */
  async function findingsFor(
    req: RemoteConclusionRequest,
    exitCode: number | null,
    cancelled: boolean,
    output: readonly string[],
  ): Promise<ActFinding[]> {
    if (cancelled || !ports.remoteConclusion || exitCode === null || exitCode === 0) return [];
    const remote = await ports.remoteConclusion(req).catch((): RemoteJobConclusion => null);
    return compatFindings({ workflow: req.workflow, job: req.job, exitCode, steps: failedActSteps(output), remote });
  }

  return {
    status: async () => {
      const [act, runtime] = await Promise.all([detectAct(ports.exec), detectContainerRuntime(ports.exec)]);
      return ok({ act, runtime });
    },

    workflows: async (repoId) => {
      const cwd = await ports.resolveWorkdir(repoId);
      if (!cwd) return failure('Unknown repository.');
      return ok({ workflows: await listWorkflows(cwd) });
    },

    run: async (req) => {
      if (!isWorkflowPath(req.workflow)) return failure(`Not a workflow under ${WORKFLOWS_DIR}: ${req.workflow}`);
      if (!JOB_ID.test(req.job)) return failure(`Invalid job id: ${req.job}`);
      const event = req.event ?? 'push';
      if (!EVENT.test(event)) return failure(`Invalid event: ${event}`);
      const cwd = await ports.resolveWorkdir(req.repoId);
      if (!cwd) return failure('Unknown repository.');

      const runId = req.runId ?? randomUUID();
      if (live.has(runId)) return failure(`Run ${runId} is already in progress.`);

      const text = await readFile(join(cwd, req.workflow), 'utf8').catch(() => null);
      if (text === null) return failure(`Cannot read ${req.workflow}.`);
      const cells = parseWorkflow(req.workflow, text).jobs.filter((j) => j.id === req.job);
      // A matrix job lists one entry per cell: the request names the cell, or (for a single-cell job) none.
      const job = req.matrix
        ? cells.find((j) => j.matrix && Object.entries(req.matrix!).every(([k, v]) => j.matrix![k] === v))
        : cells[0];
      if (!job) return failure(`${req.workflow} has no job "${req.job}"${req.matrix ? ' with that matrix combination' : ''}.`);
      // Reported, not run: act has no macOS (or Windows) runner, only Linux containers.
      if (job.skip) {
        ports.emitLog({ runId, stream: 'stderr', line: `Skipped "${job.id}": runs-on ${job.runsOn.join(', ')} cannot run in a Linux container.` });
        return ok({ runId, exitCode: null, cancelled: false, skipped: job.skip, durationMs: 0 });
      }

      const [act, runtime] = await Promise.all([detectAct(ports.exec), detectContainerRuntime(ports.exec)]);
      if (!act.found) return failure('`act` is not installed (brew install act).');
      if (!runtime.found) return failure('No container runtime found: install Docker, Podman or Colima.');
      if (!runtime.running) return failure(`${runtime.kind ?? 'The container runtime'} is installed but not running.`);

      const started = now();
      const output: string[] = [];
      const matrixArgs = Object.entries(req.matrix ?? {}).flatMap(([k, v]) => ['--matrix', `${k}:${v}`]);
      const entry = {
        proc: ports.exec.spawn(act.path ?? 'act', [event, '-W', req.workflow, '-j', req.job, ...matrixArgs], {
          cwd,
          onLine: (stream, raw) => {
            // Theme E: a job's output is the workflow's own text, so it passes redactRecord before Studio sees it,
            // and before the findings below quote a step's name from it.
            const { line } = redactRecord({ line: raw });
            if (output.length < 5_000) output.push(line);
            ports.emitLog({ runId, stream, line });
          },
        }),
        cancelled: false,
      };
      live.set(runId, entry);
      const { exitCode } = await entry.proc.done;
      live.delete(runId);
      const findings = await findingsFor({ repoId: req.repoId, workflow: req.workflow, job: req.job, name: job.name }, exitCode, entry.cancelled, output);
      return ok({ runId, exitCode, cancelled: entry.cancelled, ...(findings.length > 0 ? { findings } : {}), durationMs: now() - started });
    },

    cancel: async (runId) => {
      const entry = live.get(runId);
      if (!entry) return failure(`No run in progress: ${runId}`);
      entry.cancelled = true;
      entry.proc.kill();
      return ok();
    },

    dispose: () => {
      for (const e of live.values()) {
        e.cancelled = true;
        e.proc.kill();
      }
    },
  };
}
