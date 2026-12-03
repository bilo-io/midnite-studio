import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { ContainerExec } from '../container/exec-port';
import { HOST_RUNNER_ACCOUNT } from './host-runner-account';
import { createHostRunnerHost, parseDsclRead, parseMountNoOwners, parseStatusFile } from './host-runner-host';

const root = mkdtempSync(join(tmpdir(), 'host-runner-host-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function fakeExec(answers: Record<string, string | null>): { exec: ContainerExec; calls: string[] } {
  const calls: string[] = [];
  const exec: ContainerExec = async (cmd, args) => {
    const key = [cmd, ...args].join(' ');
    calls.push(key);
    const hit = Object.entries(answers).find(([k]) => key.startsWith(k));
    if (!hit || hit[1] === null) return { ok: true, stdout: '', stderr: 'no such record', exitCode: 1 };
    return { ok: true, stdout: hit[1], stderr: '', exitCode: 0 };
  };
  return { exec, calls };
}

describe('parsers', () => {
  it('reads dscl -read output', () => {
    expect(parseDsclRead('PrimaryGroupID: 402\nUniqueID: 402\nUserShell: /usr/bin/false\n')).toEqual({ PrimaryGroupID: '402', UniqueID: '402', UserShell: '/usr/bin/false' });
  });

  it('finds volumes mounted with noowners', () => {
    const mount = [
      '/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)',
      '/dev/disk5s1 on /Volumes/Back Up (apfs, local, nodev, nosuid, journaled, noowners)',
      '/dev/disk6s1 on /Volumes/Data (apfs, local, nodev, nosuid, journaled)',
    ].join('\n');
    expect(parseMountNoOwners(mount)).toEqual(['/Volumes/Back Up']);
  });

  it('reads a supervisor status file and rejects anything else', () => {
    expect(parseStatusFile('{"ticket":"t","result":"timeout","exitCode":143,"seconds":3600,"finishedAt":"2026-12-03T10:00:00Z"}')).toEqual({
      ticket: 't',
      result: 'timeout',
      exitCode: 143,
      seconds: 3600,
      finishedAt: '2026-12-03T10:00:00Z',
    });
    expect(parseStatusFile('{"ticket":"t","result":"invalid-ticket","exitCode":null,"seconds":0,"finishedAt":"x"}')?.exitCode).toBeNull();
    expect(parseStatusFile('not json')).toBeNull();
    expect(parseStatusFile('{"ticket":1}')).toBeNull();
  });
});

describe('createHostRunnerHost', () => {
  const settings = async () => ({ startMode: 'manual' as const, hostRunner: { trustedRepos: ['bilo/midnite-studio'], timeoutMinutes: 30 } });

  it('setup stages the generated files and returns admin steps, running nothing privileged', async () => {
    const { exec, calls } = fakeExec({
      '/usr/bin/dscl . -list /Users UniqueID': 'root 0\nme 501\n',
      '/usr/bin/dscl . -list /Groups PrimaryGroupID': 'staff 20\nadmin 80\n',
    });
    const host = createHostRunnerHost({ exec, gitRoot: async () => root, owner: 'me', ownerHome: '/Users/me', settings });
    const r = await host.setup();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.staged).toEqual([join(root, 'host-runner/staging/supervisor.sh'), join(root, 'host-runner/staging/io.bilo.midnite-git.host-runner.plist')]);
    const script = readFileSync(r.value.staged[0]!, 'utf8');
    expect(script).toContain('ACCOUNT_ID=400');
    expect(script).toContain('TIMEOUT_S=1800');
    const commands = r.value.steps.flatMap((s) => s.commands).join('\n');
    expect(commands).toContain(`sudo dscl . -create /Users/${HOST_RUNNER_ACCOUNT} UniqueID 400`);
    expect(commands).toContain('sudo launchctl bootstrap system');
    // The app itself only ever read the directory service.
    expect(calls.every((c) => c.startsWith('/usr/bin/dscl . -list'))).toBe(true);
  });

  it('setup fails cleanly when the directory service cannot be read', async () => {
    const { exec } = fakeExec({});
    const r = await createHostRunnerHost({ exec, gitRoot: async () => root, owner: 'me', ownerHome: '/Users/me', settings }).setup();
    expect(r).toMatchObject({ ok: false });
  });

  it('status reports not installed, the plain guarantees, and the missing account', async () => {
    const { exec } = fakeExec({ '/usr/bin/stat': '750\n', '/sbin/mount': '' });
    const status = await createHostRunnerHost({ exec, gitRoot: async () => root, owner: 'me', ownerHome: '/Users/me', settings, fileExists: async () => false }).status();
    expect(status).toMatchObject({ installed: false, trustedRepos: ['bilo/midnite-studio'], refusals: [], recent: [], toolchain: [], target: { kind: 'local' } });
    expect(status.findings).toEqual([expect.objectContaining({ id: 'account', ok: false })]);
    expect(status.guarantees.some((g) => g.id === 'egress' && g.status === 'does-not-hold')).toBe(true);
  });

  it('status reads the account and flags an open home', async () => {
    const { exec } = fakeExec({
      '/usr/bin/dscl . -read': 'PrimaryGroupID: 400\nUniqueID: 400\nUserShell: /usr/bin/false\n',
      '/usr/bin/id': `${HOST_RUNNER_ACCOUNT}\n`,
      '/usr/bin/stat': '755\n',
      '/sbin/mount': '',
    });
    const status = await createHostRunnerHost({ exec, gitRoot: async () => root, owner: 'me', ownerHome: '/Users/me', settings, fileExists: async () => true }).status();
    expect(status.installed).toBe(true);
    expect(status.findings.filter((f) => !f.ok).map((f) => f.id)).toEqual(['owner-home']);
  });
});
