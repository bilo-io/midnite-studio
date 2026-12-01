import { spawn } from 'node:child_process';

/**
 * The one place the act feature touches a process. Everything else takes an {@link ExecPort}, so tests
 * script the answers and never start `act`, docker or a container. argv only, never a shell.
 */

export type ExecResult = { exitCode: number | null; stdout: string; stderr: string };

export type RunningProcess = {
  /** Resolves when the child exits; `exitCode` is null when it was killed by a signal. */
  done: Promise<{ exitCode: number | null }>;
  kill: () => void;
};

export type ExecPort = {
  /** Run to completion with output buffered (probes). A missing binary resolves `exitCode: null`, it does not reject. */
  run: (cmd: string, args: readonly string[], opts?: { cwd?: string; timeoutMs?: number }) => Promise<ExecResult>;
  /** Start a long-running child, delivering each output line as it arrives. */
  spawn: (
    cmd: string,
    args: readonly string[],
    opts: { cwd: string; onLine: (stream: 'stdout' | 'stderr', line: string) => void },
  ) => RunningProcess;
};

const lineSplitter = (emit: (line: string) => void) => {
  let rest = '';
  return {
    push: (chunk: string) => {
      rest += chunk;
      const parts = rest.split(/\r?\n/);
      rest = parts.pop() ?? '';
      for (const p of parts) emit(p);
    },
    flush: () => {
      if (rest) emit(rest);
      rest = '';
    },
  };
};

export const nodeExecPort: ExecPort = {
  run: (cmd, args, opts) =>
    new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      try {
        const child = spawn(cmd, [...args], { cwd: opts?.cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout: opts?.timeoutMs ?? 10_000 });
        child.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')));
        child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')));
        child.on('error', () => resolve({ exitCode: null, stdout, stderr }));
        child.on('close', (code) => resolve({ exitCode: code, stdout, stderr }));
      } catch {
        resolve({ exitCode: null, stdout, stderr });
      }
    }),
  spawn: (cmd, args, opts) => {
    // Own process group, so cancel takes act's docker children's client processes with it.
    const child = spawn(cmd, [...args], { cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const out = lineSplitter((l) => opts.onLine('stdout', l));
    const err = lineSplitter((l) => opts.onLine('stderr', l));
    child.stdout.on('data', (d: Buffer) => out.push(d.toString('utf8')));
    child.stderr.on('data', (d: Buffer) => err.push(d.toString('utf8')));
    const done = new Promise<{ exitCode: number | null }>((resolve) => {
      child.on('error', (e) => {
        opts.onLine('stderr', e.message);
        resolve({ exitCode: null });
      });
      child.on('close', (code) => {
        out.flush();
        err.flush();
        resolve({ exitCode: code });
      });
    });
    return {
      done,
      kill: () => {
        try {
          if (child.pid) process.kill(-child.pid, 'SIGTERM');
          else child.kill('SIGTERM');
        } catch {
          child.kill('SIGTERM');
        }
      },
    };
  },
};
