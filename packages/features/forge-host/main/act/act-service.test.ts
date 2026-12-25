import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ActLogEvent } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createActService, isWorkflowPath } from './act-service';
import { detectAct, detectContainerRuntime } from './detect';
import type { ExecPort, ExecResult } from './exec-port';

const OK = (stdout = ''): ExecResult => ({ exitCode: 0, stdout, stderr: '' });
const MISSING: ExecResult = { exitCode: null, stdout: '', stderr: '' };

/** A scripted exec port: probes answer from `probes`, spawn returns a controllable child. */
function fakeExec(probes: Record<string, ExecResult>) {
  const spawned: { cmd: string; args: readonly string[]; cwd: string }[] = [];
  let finish: (code: number | null) => void = () => undefined;
  const kill = vi.fn(() => finish(null));
  let onLine: (s: 'stdout' | 'stderr', l: string) => void = () => undefined;
  const exec: ExecPort = {
    run: async (cmd, args) => probes[`${cmd} ${args[0]}`] ?? MISSING,
    spawn: (cmd, args, opts) => {
      spawned.push({ cmd, args, cwd: opts.cwd });
      onLine = opts.onLine;
      return { done: new Promise((r) => (finish = (exitCode) => r({ exitCode }))), kill };
    },
  };
  return { exec, spawned, kill, line: (s: 'stdout' | 'stderr', l: string) => onLine(s, l), finish: (c: number | null) => finish(c) };
}

const READY = { 'act --version': OK('act version 0.2.69'), 'docker --version': OK('Docker 27'), 'docker info': OK('27.0') };

describe('detect', () => {
  it('reads the act version, and a missing binary is found:false', async () => {
    expect(await detectAct(fakeExec(READY).exec)).toEqual({ found: true, path: 'act', version: '0.2.69' });
    expect(await detectAct(fakeExec({}).exec)).toEqual({ found: false });
  });
  it('tells installed-but-stopped from running, and falls back to podman', async () => {
    expect(await detectContainerRuntime(fakeExec({ 'docker --version': OK(), 'docker info': { exitCode: 1, stdout: '', stderr: '' } }).exec)).toMatchObject({ kind: 'docker', running: false });
    expect(await detectContainerRuntime(fakeExec({ 'podman --version': OK(), 'podman info': OK('5') }).exec)).toMatchObject({ kind: 'podman', running: true });
    expect(await detectContainerRuntime(fakeExec({}).exec)).toEqual({ found: false, running: false });
  });
});

describe('isWorkflowPath', () => {
  it('accepts only .github/workflows/*.y(a)ml', () => {
    expect(isWorkflowPath('.github/workflows/ci.yml')).toBe(true);
    for (const bad of ['../x.yml', '.github/workflows/../x.yml', '.github/workflows/a/b.yml', '.github/workflows/a.sh', '.github/workflows/a\0.yml', '/etc/passwd']) expect(isWorkflowPath(bad)).toBe(false);
  });
});

describe('act service', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'act-svc-'));
    await mkdir(join(dir, '.github/workflows'), { recursive: true });
    await writeFile(join(dir, '.github/workflows/ci.yml'), 'name: CI\njobs:\n  build:\n    runs-on: ubuntu-latest\n  e2e:\n    runs-on: macos-14\n');
    await writeFile(join(dir, '.github/workflows/notes.txt'), 'x');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const make = (probes: Record<string, ExecResult>) => {
    const f = fakeExec(probes);
    const logs: ActLogEvent[] = [];
    const svc = createActService({ exec: f.exec, resolveWorkdir: (id) => (id === 'r1' ? dir : null), emitLog: (e) => logs.push(e) });
    return { ...f, svc, logs };
  };

  it('lists workflows and jobs, yaml files only', async () => {
    const { svc } = make(READY);
    const r = await svc.workflows('r1');
    expect(r).toMatchObject({ ok: true });
    if (r.ok) {
      expect(r.value.workflows).toHaveLength(1);
      expect(r.value.workflows[0]?.jobs.map((j) => [j.id, j.skip])).toEqual([['build', undefined], ['e2e', 'macos']]);
    }
    expect((await svc.workflows('nope')).ok).toBe(false);
  });

  it('answers a repo with no workflows dir as an empty list', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'act-empty-'));
    const svc = createActService({ exec: fakeExec(READY).exec, resolveWorkdir: () => empty, emitLog: () => undefined });
    expect(await svc.workflows('x')).toEqual({ ok: true, value: { workflows: [] } });
    await rm(empty, { recursive: true });
  });

  it('runs one job: argv, streamed lines, final result', async () => {
    const { svc, spawned, line, finish, logs } = make(READY);
    const p = svc.run({ repoId: 'r1', workflow: '.github/workflows/ci.yml', job: 'build', runId: 'a' });
    await vi.waitFor(() => expect(spawned).toHaveLength(1));
    expect(spawned[0]).toEqual({ cmd: 'act', args: ['push', '-W', '.github/workflows/ci.yml', '-j', 'build'], cwd: dir });
    line('stdout', 'hello');
    finish(0);
    const r = await p;
    expect(logs).toEqual([{ runId: 'a', stream: 'stdout', line: 'hello' }]);
    expect(r).toMatchObject({ ok: true, value: { runId: 'a', exitCode: 0, cancelled: false } });
  });

  it('passes job output through redactRecord before it reaches Studio, findings included (Theme E)', async () => {
    const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123';
    const f = fakeExec(READY);
    const logs: ActLogEvent[] = [];
    const svc = createActService({ exec: f.exec, resolveWorkdir: () => dir, emitLog: (e) => logs.push(e), remoteConclusion: async () => 'success' });
    const p = svc.run({ repoId: 'r1', workflow: '.github/workflows/ci.yml', job: 'build', runId: 's' });
    await vi.waitFor(() => expect(f.spawned).toHaveLength(1));
    f.line('stdout', `cloning https://me:${token}@example.com/x.git`);
    f.line('stderr', `❌  Failure - Main deploy ${token}`);
    f.finish(1);
    const r = await p;
    expect(logs).toHaveLength(2);
    expect(logs[0]?.line).toContain('cloning https://');
    expect(r).toMatchObject({ ok: true, value: { exitCode: 1, findings: [{ kind: 'local-only-failure' }] } });
    expect(JSON.stringify({ logs, r })).not.toContain(token);
  });

  it('reports a macOS job and does not run it', async () => {
    const { svc, spawned, logs } = make(READY);
    const r = await svc.run({ repoId: 'r1', workflow: '.github/workflows/ci.yml', job: 'e2e', runId: 'm' });
    expect(r).toMatchObject({ ok: true, value: { skipped: 'macos', exitCode: null } });
    expect(spawned).toHaveLength(0);
    expect(logs[0]?.line).toMatch(/Skipped "e2e"/);
  });

  it('cancel kills the child and the run settles as cancelled', async () => {
    const { svc, spawned, kill } = make(READY);
    const p = svc.run({ repoId: 'r1', workflow: '.github/workflows/ci.yml', job: 'build', runId: 'c' });
    await vi.waitFor(() => expect(spawned).toHaveLength(1));
    expect(await svc.cancel('c')).toEqual({ ok: true });
    expect(kill).toHaveBeenCalled();
    expect(await p).toMatchObject({ ok: true, value: { cancelled: true, exitCode: null } });
    expect((await svc.cancel('c')).ok).toBe(false);
  });

  it('fails soft: no act, no runtime, stopped runtime, bad inputs', async () => {
    const run = (s: ReturnType<typeof make>, over: Record<string, string> = {}) => s.svc.run({ repoId: 'r1', workflow: '.github/workflows/ci.yml', job: 'build', ...over });
    expect(await run(make({ 'docker --version': OK(), 'docker info': OK() }))).toMatchObject({ ok: false, message: expect.stringMatching(/not installed/) });
    expect(await run(make({ 'act --version': OK('0.2.1') }))).toMatchObject({ ok: false, message: expect.stringMatching(/No container runtime/) });
    expect(await run(make({ 'act --version': OK('0.2.1'), 'docker --version': OK() }))).toMatchObject({ ok: false, message: expect.stringMatching(/not running/) });
    const s = make(READY);
    expect((await run(s, { workflow: '../../etc/x.yml' })).ok).toBe(false);
    expect((await run(s, { job: 'a; rm -rf /' })).ok).toBe(false);
    expect((await run(s, { job: 'ghost' })).ok).toBe(false);
    expect((await run(s, { event: 'push --secret x' })).ok).toBe(false);
    expect(s.spawned).toHaveLength(0);
  });
});
