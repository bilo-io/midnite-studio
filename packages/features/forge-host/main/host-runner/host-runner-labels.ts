import type { ActSkipReason } from '@midnite/studio-shared';

import { skipReasonFor } from '../act/workflow-parse';

/**
 * The host-mode runner's labels (Phase 119 Theme L.1). Theme D's container runner leaves every `macos-*` label out
 * (`RUNNER_LABELS`), so a macOS job used to stay queued, and act reported it as skipped. The host runner takes these
 * labels with Forgejo's `host` scheme: the job's steps run directly on this Mac, as the dedicated runner account,
 * with no container around them (see `host-runner-account.ts` for what isolates it instead).
 *
 * Only the arm64 images are mapped. `macos-13` is GitHub's Intel image and the `-large`/`-xlarge` sizes promise
 * hardware this Mac may not have, so those stay unrouted and are still reported.
 */
export const HOST_RUNNER_LABEL_NAMES = ['macos-latest', 'macos-14', 'macos-15'] as const;
export type HostRunnerLabel = (typeof HOST_RUNNER_LABEL_NAMES)[number];

/** `<label>:host` for each name: the form `forgejo-runner --label` and a runner config take. */
export const HOST_RUNNER_LABELS: readonly string[] = HOST_RUNNER_LABEL_NAMES.map((l) => `${l}:host`);

export const isHostRunnerLabel = (label: string): label is HostRunnerLabel =>
  (HOST_RUNNER_LABEL_NAMES as readonly string[]).includes(label.toLowerCase());

/**
 * Where a job with these `runs-on` labels goes.
 *  - `container`: Theme D's Linux runner (or act).
 *  - `host`: the host runner, when one is set up (`hostRunner: true`) and the job asks for a mapped macOS label.
 *  - `skip`: nothing here can run it; `reason` is Theme D's.
 *
 * With no host runner this is exactly Theme D's skip, so nothing changes until the admin sets one up.
 */
export type HostRoute =
  | { kind: 'container' }
  | { kind: 'host'; label: HostRunnerLabel }
  | { kind: 'skip'; reason: ActSkipReason };

export function routeRunsOn(runsOn: readonly string[], options: { hostRunner: boolean }): HostRoute {
  const skip = skipReasonFor(runsOn);
  if (skip === undefined) return { kind: 'container' };
  if (skip !== 'macos' || !options.hostRunner) return { kind: 'skip', reason: skip };
  const labels = runsOn.map((l) => l.toLowerCase());
  // Every label a job lists must be one the runner has: `[macos-14, self-hosted]` or `[macos-13]` stays a skip.
  if (labels.length === 0 || !labels.every(isHostRunnerLabel)) return { kind: 'skip', reason: skip };
  return { kind: 'host', label: labels[0] as HostRunnerLabel };
}
