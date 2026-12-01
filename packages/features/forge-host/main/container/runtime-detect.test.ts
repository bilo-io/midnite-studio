import { describe, expect, it } from 'vitest';

import { fakeExec, out } from './fake-exec.test-helper';
import { detectContainerRuntime, parseVersion } from './runtime-detect';

const docker = {
  'docker version': out('29.8.2\n'),
  'docker info': out('29.8.2\n'),
};

describe('detectContainerRuntime', () => {
  it('reports every runtime missing, and selects none, on a bare Mac', async () => {
    const { exec } = fakeExec({});
    const result = await detectContainerRuntime(exec);
    expect(result.selected).toBeNull();
    expect(result.probes.map((p) => [p.kind, p.installed, p.ok])).toEqual([
      ['apple-container', false, false],
      ['colima', false, false],
      ['docker', false, false],
    ]);
    expect(result.probes.every((p) => p.reason)).toBe(true);
  });

  it('prefers Apple container over a running Docker', async () => {
    const { exec } = fakeExec({
      'container --version': out('container CLI version 0.6.0 (build: release, commit: abc)\n'),
      'container system status': out('apiserver is running\n'),
      ...docker,
    });
    const result = await detectContainerRuntime(exec);
    expect(result.selected).toBe('apple-container');
    expect(result.probes[0]).toEqual({ kind: 'apple-container', installed: true, version: '0.6.0', ok: true, reason: null });
    expect(result.probes[2]?.ok).toBe(true);
  });

  it('falls through a stopped Apple container to Colima', async () => {
    const { exec } = fakeExec({
      'container --version': out('container CLI version 0.6.0\n'),
      'container system status': out('', 1, 'apiserver is not running'),
      'colima version': out('colima version 0.8.1\ngit commit: x\n'),
      'colima status': out('', 0, 'colima is running'),
      ...docker,
    });
    const result = await detectContainerRuntime(exec);
    expect(result.selected).toBe('colima');
    expect(result.probes[0]).toMatchObject({ installed: true, ok: false });
    expect(result.probes[0]?.reason).toContain('container system start');
    expect(result.probes[1]).toMatchObject({ version: '0.8.1', ok: true });
  });

  it('does not select Colima without the docker CLI that drives it', async () => {
    const { exec } = fakeExec({ 'colima version': out('colima version 0.8.1\n'), 'colima status': out('') });
    const result = await detectContainerRuntime(exec);
    expect(result.selected).toBeNull();
    expect(result.probes[1]?.reason).toContain('docker CLI');
  });

  it('reads a docker CLI with no daemon as installed but not ok', async () => {
    const { exec } = fakeExec({
      'docker version': out('29.8.2\n', 1, 'Cannot connect to the Docker daemon'),
      'docker info': out('', 1, 'Cannot connect to the Docker daemon'),
    });
    const result = await detectContainerRuntime(exec);
    expect(result.selected).toBeNull();
    expect(result.probes[2]).toMatchObject({ installed: true, version: '29.8.2', ok: false });
  });

  it('probes with a deadline and installs nothing', async () => {
    const { exec, calls } = fakeExec(docker);
    await detectContainerRuntime(exec);
    expect(calls.every((c) => (c.options?.timeoutMs ?? 0) > 0)).toBe(true);
    const verbs = calls.map((c) => [c.command, c.args[0]].join(' '));
    expect(verbs.some((v) => /install|start|pull|run/.test(v))).toBe(false);
  });
});

describe('parseVersion', () => {
  it('takes the first dotted number', () => {
    expect(parseVersion('colima version 0.8.1')).toBe('0.8.1');
    expect(parseVersion('Docker version 29.8.2, build 7fc2dff')).toBe('29.8.2');
    expect(parseVersion('no version here')).toBeNull();
  });
});
