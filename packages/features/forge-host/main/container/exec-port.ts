import { homedir } from 'node:os';

import { runProcess, type SpawnFn } from '@midnite/studio-runtime';

/**
 * The one seam every container-runtime call goes through (Phase 119 Theme B). Detection, the
 * `ContainerRuntime` implementations and the Forgejo supervisor take this port, never `spawn`, so the
 * whole supervisor is unit-testable with a scripted fake and no runtime installed.
 *
 * It never rejects: a missing binary, a deadline or a spawn failure resolves to `ok: false`. A
 * non-zero exit is still `ok: true` with its `exitCode` — whether that is a failure is the caller's
 * call (`colima status` exits 1 for "stopped", which detection reads as an answer, not an error).
 */
export type ContainerExecResult =
  | { ok: true; stdout: string; stderr: string; exitCode: number | null }
  | { ok: false; reason: 'not-installed' | 'timed-out' | 'failed'; hint: string };

export type ExecOptions = {
  timeoutMs?: number;
  /**
   * Extra environment for the child. The supervisor hands Forgejo's secrets to the runtime CLI this
   * way (`-e NAME` with the value in the environment) so they never appear in an argument vector,
   * where `ps` would show them.
   */
  env?: Readonly<Record<string, string>>;
};

export type ContainerExec = (command: string, args: readonly string[], options?: ExecOptions) => Promise<ContainerExecResult>;

/** A probe answers in seconds; a pull of a few hundred MB does not, so callers raise this per call. */
export const DEFAULT_EXEC_TIMEOUT_MS = 30_000;

/**
 * Where the runtime CLIs look for their daemon. The runner scrubs the child's environment to an
 * allowlist, which would silently point a `DOCKER_HOST` user at the default socket, so these few
 * (never credentials) are carried through.
 */
export const RUNTIME_ENV_PASSTHROUGH = ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG', 'COLIMA_HOME'] as const;

/** The real port, over the runtime's no-shell runner (argument vector, deadline, group kill). */
export function createContainerExec(
  options: { spawn?: SpawnFn; cwd?: string; ambient?: NodeJS.ProcessEnv } = {},
): ContainerExec {
  const ambient = options.ambient ?? process.env;
  const passthrough: Record<string, string> = {};
  for (const key of RUNTIME_ENV_PASSTHROUGH) {
    const value = ambient[key];
    if (value) passthrough[key] = value;
  }
  return async (command, args, opts) => {
    let stdout = '';
    const env = { ...passthrough, ...opts?.env };
    const outcome = await runProcess(command, args, options.cwd ?? homedir(), {
      ...(options.spawn ? { spawn: options.spawn } : {}),
      ...(Object.keys(env).length > 0 ? { env } : {}),
      timeoutMs: opts?.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS,
      sink: {
        push: (chunk) => {
          stdout += chunk;
        },
        finish: () => ({ ok: true, data: stdout }),
      },
    });
    if (outcome.ok) return { ok: true, stdout: outcome.data, stderr: outcome.stderr, exitCode: outcome.exitCode };
    return { ok: false, reason: outcome.reason === 'parse-failed' ? 'failed' : outcome.reason, hint: outcome.hint };
  };
}

/** `ok` and exit 0 — the common "did it work" question. */
export const succeeded = (r: ContainerExecResult): boolean => r.ok && r.exitCode === 0;

/** The most useful single line to show for a failed call — never the stdout, which may carry a token. */
export function failureText(r: ContainerExecResult): string {
  if (!r.ok) return r.hint;
  const line = r.stderr.trim().split('\n').filter(Boolean).pop();
  return line ?? `exited with code ${r.exitCode ?? 'unknown'}`;
}
