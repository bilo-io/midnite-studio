import type { ContainerExec, ExecOptions, ContainerExecResult } from './exec-port';

export type ExecCall = { command: string; args: readonly string[]; options?: ExecOptions };

/**
 * A scripted exec port: each rule matches `command args…` by prefix and answers; an unmatched call
 * answers as a missing binary. Every call is recorded.
 */
export function fakeExec(rules: Record<string, ContainerExecResult | ((call: ExecCall) => ContainerExecResult)>): {
  exec: ContainerExec;
  calls: ExecCall[];
} {
  const calls: ExecCall[] = [];
  const keys = Object.keys(rules).sort((a, b) => b.length - a.length);
  const exec: ContainerExec = async (command, args, options) => {
    const call = { command, args, ...(options ? { options } : {}) };
    calls.push(call);
    const line = [command, ...args].join(' ');
    const match = keys.find((k) => line === k || line.startsWith(`${k} `));
    if (match === undefined) return { ok: false, reason: 'not-installed', hint: `${command}: not found` };
    const rule = rules[match]!;
    return typeof rule === 'function' ? rule(call) : rule;
  };
  return { exec, calls };
}

export const out = (stdout: string, exitCode = 0, stderr = ''): ContainerExecResult => ({ ok: true, stdout, stderr, exitCode });
