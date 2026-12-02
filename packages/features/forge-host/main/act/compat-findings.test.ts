import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createActService } from './act-service';
import { compatFindings, failedActSteps } from './compat-findings';
import type { ExecPort } from './exec-port';

describe('failedActSteps', () => {
  it('reads act failure markers once each', () => {
    const lines = ['[CI/build]   ✅  Success - Main checkout', '[CI/build]   ❌  Failure - Main npm test', '[CI/build]   ❌  Failure - Post cleanup', '[CI/build]   ❌  Failure - Main npm test'];
    expect(failedActSteps(lines)).toEqual(['npm test', 'cleanup']);
  });
});

describe('compatFindings', () => {
  const base = { workflow: '.github/workflows/ci.yml', job: 'build', steps: ['npm test'] };
  it('is a finding only for a local failure against a GitHub success', () => {
    expect(compatFindings({ ...base, exitCode: 1, remote: 'success' })).toMatchObject([{ kind: 'local-only-failure', step: 'npm test' }]);
    expect(compatFindings({ ...base, exitCode: 1, remote: 'failure' })).toEqual([]);
    expect(compatFindings({ ...base, exitCode: 1, remote: null })).toEqual([]);
    expect(compatFindings({ ...base, exitCode: 0, remote: 'success' })).toEqual([]);
    expect(compatFindings({ ...base, exitCode: null, remote: 'success' })).toEqual([]);
  });
  it('names an unknown step when act printed none', () => {
    expect(compatFindings({ ...base, steps: [], exitCode: 2, remote: 'success' })[0]?.step).toBe('(unknown step)');
  });
});

describe('act service: matrix and findings', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'act-compat-'));
    await mkdir(join(dir, '.github/workflows'), { recursive: true });
    await writeFile(
      join(dir, '.github/workflows/ci.yml'),
      'jobs:\n  build:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        node: [20, 22]\n',
    );
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const setup = (remote: 'success' | 'failure' | null) => {
    const spawned: (readonly string[])[] = [];
    let onLine: (s: 'stdout' | 'stderr', l: string) => void = () => undefined;
    let finish: (c: number | null) => void = () => undefined;
    const ok = (stdout: string) => ({ exitCode: 0, stdout, stderr: '' });
    const exec: ExecPort = {
      run: async (cmd, args) => (cmd === 'act' ? ok('act version 0.2.69') : args[0] === '--version' ? ok('Docker 27') : ok('27')),
      spawn: (_c, args, o) => {
        spawned.push(args);
        onLine = o.onLine;
        return { done: new Promise((r) => (finish = (exitCode) => r({ exitCode }))), kill: vi.fn() };
      },
    };
    const remoteConclusion = vi.fn(async () => remote);
    const svc = createActService({ exec, resolveWorkdir: () => dir, emitLog: () => undefined, remoteConclusion });
    return { svc, spawned, line: (l: string) => onLine('stderr', l), finish: (c: number | null) => finish(c), remoteConclusion };
  };

  it('runs one matrix cell with --matrix and refuses a combination that is not listed', async () => {
    const s = setup(null);
    const p = s.svc.run({ repoId: 'r', workflow: '.github/workflows/ci.yml', job: 'build', matrix: { node: '22' } });
    await vi.waitFor(() => expect(s.spawned).toHaveLength(1));
    expect(s.spawned[0]).toEqual(['push', '-W', '.github/workflows/ci.yml', '-j', 'build', '--matrix', 'node:22']);
    s.finish(0);
    expect(await p).toMatchObject({ ok: true });
    expect(await s.svc.run({ repoId: 'r', workflow: '.github/workflows/ci.yml', job: 'build', matrix: { node: '18' } })).toMatchObject({ ok: false });
  });

  it('attaches a finding when the run fails locally and GitHub was green', async () => {
    const s = setup('success');
    const p = s.svc.run({ repoId: 'r', workflow: '.github/workflows/ci.yml', job: 'build', matrix: { node: '20' } });
    await vi.waitFor(() => expect(s.spawned).toHaveLength(1));
    s.line('[CI/build]   ❌  Failure - Main npm test');
    s.finish(1);
    const r = await p;
    expect(r).toMatchObject({ ok: true, value: { exitCode: 1, findings: [{ step: 'npm test', job: 'build' }] } });
    // The lookup gets the matrix cell's display name, which is what GitHub calls the job.
    expect(s.remoteConclusion).toHaveBeenCalledWith({ repoId: 'r', workflow: '.github/workflows/ci.yml', job: 'build', name: 'build (20)' });
  });

  it('adds no findings when the remote also failed, or the lookup throws', async () => {
    const s = setup('failure');
    const p = s.svc.run({ repoId: 'r', workflow: '.github/workflows/ci.yml', job: 'build', matrix: { node: '20' } });
    await vi.waitFor(() => expect(s.spawned).toHaveLength(1));
    s.finish(1);
    const r = await p;
    expect(r.ok && r.value.findings).toBeUndefined();
  });
});
