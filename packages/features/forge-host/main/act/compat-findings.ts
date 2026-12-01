import type { ActFinding } from '@midnite/studio-shared';

/**
 * Compatibility findings (Phase 119 Theme D): a step that fails in the local run while GitHub ran the same
 * job green for the same commit is the *local environment's* fault — a tool the runner image lacks, a
 * different OS, a missing secret — not the code's. It is reported as a finding next to the run result, so
 * a red local run is not mistaken for a red build.
 *
 * Pure. What GitHub did arrives through the injected {@link RemoteJobConclusion} (the forge feature's
 * checks surface, in the app); nothing here talks to a network.
 */

/** GitHub's conclusion for one job at the commit the local run used; `null` when there is none to compare. */
export type RemoteJobConclusion = 'success' | 'failure' | null;

/** act marks a step that ended red as `❌  Failure - Main <step>` (and `Pre`/`Post` for hooks). */
const FAILED_STEP = /❌\s+Failure - (?:Main|Pre|Post) (.+?)\s*$/;

/** The distinct failed step names in an act run's output, in the order they failed. */
export function failedActSteps(lines: readonly string[]): string[] {
  const steps: string[] = [];
  for (const line of lines) {
    const m = FAILED_STEP.exec(line);
    if (m && !steps.includes(m[1]!)) steps.push(m[1]!);
  }
  return steps;
}

export function compatFindings(input: {
  workflow: string;
  job: string;
  exitCode: number | null;
  steps: readonly string[];
  remote: RemoteJobConclusion;
}): ActFinding[] {
  // Only a clean local failure against a clean remote success is a finding: a cancelled run (null exit),
  // a local pass, or a remote that failed too says nothing about the environment.
  if (input.remote !== 'success' || input.exitCode === null || input.exitCode === 0) return [];
  const steps = input.steps.length > 0 ? input.steps : ['(unknown step)'];
  return steps.map((step) => ({
    kind: 'local-only-failure',
    workflow: input.workflow,
    job: input.job,
    step,
    message: `Step "${step}" failed locally but ${input.job} passed on GitHub for this commit: suspect the local runner image or environment.`,
  }));
}
