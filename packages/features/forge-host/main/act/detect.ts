import type { ActContainerRuntime, ActTool } from '@midnite/studio-shared';

import type { ExecPort } from './exec-port';

/**
 * Probes for `act` and a container runtime. Minimal on purpose: Theme B's supervisor owns the full
 * runtime detection for the local forge; this answers only "can act run a job right now". Both probes
 * resolve a value for every outcome (a missing binary is `found: false`), they never throw.
 */

export async function detectAct(exec: ExecPort, bin = 'act'): Promise<ActTool> {
  const r = await exec.run(bin, ['--version']);
  if (r.exitCode !== 0) return { found: false };
  // `act version 0.2.69`
  const version = /(\d+\.\d+\.\d+\S*)/.exec(r.stdout)?.[1];
  return { found: true, path: bin, ...(version ? { version } : {}) };
}

/** Docker first (what act drives by default), then podman. `running` means `info` answered. */
export async function detectContainerRuntime(exec: ExecPort): Promise<ActContainerRuntime> {
  let installed: ActContainerRuntime | null = null;
  for (const kind of ['docker', 'podman'] as const) {
    const v = await exec.run(kind, ['--version']);
    if (v.exitCode !== 0) continue;
    const info = await exec.run(kind, ['info', '--format', '{{.ServerVersion}}'], { timeoutMs: 8_000 });
    const running = info.exitCode === 0;
    const found: ActContainerRuntime = { found: true, kind, path: kind, running };
    if (running) return found;
    installed ??= found;
  }
  return installed ?? { found: false, running: false };
}
