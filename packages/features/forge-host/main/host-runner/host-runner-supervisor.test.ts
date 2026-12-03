import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { HOST_RUNNER_ACCOUNT, hostRunnerLayout } from './host-runner-account';
import { HOST_DEFAULT_CAPS } from './host-runner-caps';
import {
  HOST_TICKET_PATTERNS,
  hostLaunchDaemonPlist,
  hostRunnerUninstallSteps,
  hostSupervisorInstallSteps,
  hostSupervisorScript,
  hostTicketName,
  hostTicketText,
} from './host-runner-supervisor';

const layout = hostRunnerLayout('/Users/me/Midnite/Git');
const options = { layout, accountId: 402, runnerBin: '/opt/homebrew/bin/forgejo-runner', caps: HOST_DEFAULT_CAPS };
const script = hostSupervisorScript(options);

const dir = mkdtempSync(join(tmpdir(), 'host-runner-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Runs only the script's pure helper `valid` in a throwaway bash (no sudo, no loop, nothing else from the script). */
function shellValid(value: string, cls: string): boolean {
  const fn = /^valid\(\) \{.*\}$/m.exec(script)![0];
  try {
    execFileSync('/bin/bash', ['-c', `${fn}\nvalid "$1" "$2"`, 'test', value, cls]);
    return true;
  } catch {
    return false;
  }
}

describe('hostSupervisorScript', () => {
  it('is valid bash (parsed with bash -n, never run)', () => {
    const file = join(dir, 'supervisor.sh');
    writeFileSync(file, script);
    expect(() => execFileSync('/bin/bash', ['-n', file])).not.toThrow();
  });

  it('runs each job as the account through one-job --handle with the host labels', () => {
    expect(script).toContain(`ACCOUNT=${HOST_RUNNER_ACCOUNT}`);
    expect(script).toContain('sudo -n -u "#$ACCOUNT_ID" -- /usr/bin/env -i');
    expect(script).toMatch(/one-job --url "\$6" --uuid "\$7" --token-url "file:\$8" --label macos-latest:host --label macos-14:host --label macos-15:host --handle "\$9" --wait/);
  });

  it('gives each job a fresh HOME, TMPDIR and workdir and deletes them afterwards', () => {
    expect(script).toContain('job=$(mktemp -d "$JOBS_ROOT/job.XXXXXXXX")');
    expect(script).toContain('HOME="$job/home" TMPDIR="$job/tmp/"');
    expect(script).toContain('rm -rf "$job"');
  });

  it('caps the job: wall clock, per-process CPU time, process count and background CPU policy', () => {
    expect(script).toContain(`TIMEOUT_S=${HOST_DEFAULT_CAPS.timeoutMinutes * 60}`);
    expect(script).toContain('ulimit -t "$1" && ulimit -u "$2"');
    expect(script).toContain('/usr/sbin/taskpolicy -c utility');
    expect(script).toContain('verdict=timeout');
  });

  it('cleans up by account, not by process tree, and removes every way back in', () => {
    expect(script).toContain('pkill -KILL -U "$ACCOUNT_ID"');
    expect(script).toContain('launchctl bootout "user/$ACCOUNT_ID"');
    expect(script).toContain('crontab -u "$ACCOUNT" -r');
    expect(script).toContain('-user "$ACCOUNT_ID" -delete');
    expect(script).toContain('find "$VAR_FOLDER/T" "$VAR_FOLDER/C" -mindepth 1 -delete');
  });

  it('takes tickets only as regular files, once each', () => {
    expect(script).toContain('if [ -f "$t" ] && [ ! -L "$t" ]; then run_ticket "$t"; fi');
    expect(script).toContain('rm -f "$t" # consumed');
  });

  it('refuses ids outside the hidden range and relative or multi-line paths', () => {
    expect(() => hostSupervisorScript({ ...options, accountId: 501 })).toThrow();
    expect(() => hostSupervisorScript({ ...options, runnerBin: 'forgejo-runner' })).toThrow();
    expect(() => hostSupervisorScript({ ...options, layout: { ...layout, dispatchDir: '/x\n; rm -rf /' } })).toThrow();
  });

  it('quotes a path with spaces', () => {
    expect(script).toContain(`TOOLCHAIN='/Library/Application Support/Midnite/host-runner/toolchain'`);
  });
});

describe('tickets', () => {
  const ticket = { name: hostTicketName(1_700_000_000_000, 12, 34), handle: 'b0c1-22', uuid: 'd4637a60-7fea-4075-a81c-7e4ae01bdf0d', token: 'abc123', url: 'http://127.0.0.1:3330/' };

  it('names tickets so the glob order is the dispatch order', () => {
    expect(hostTicketName(5, 1, 2) < hostTicketName(40, 1, 2)).toBe(true);
  });

  it('writes the four fields and refuses anything outside the patterns', () => {
    expect(hostTicketText(ticket)).toBe(`handle=b0c1-22\nuuid=${ticket.uuid}\ntoken=abc123\nurl=http://127.0.0.1:3330/\n`);
    expect(() => hostTicketText({ ...ticket, token: 'a b' })).toThrow();
    expect(() => hostTicketText({ ...ticket, url: 'file:///etc/passwd' })).toThrow();
    expect(() => hostTicketText({ ...ticket, handle: '$(id)' })).toThrow();
  });

  it('the shell reader refuses what the TS writer refuses', () => {
    const cases: [string, string, RegExp][] = [
      ['abc-123', 'A-Za-z0-9-', HOST_TICKET_PATTERNS.handle],
      ['$(id)', 'A-Za-z0-9-', HOST_TICKET_PATTERNS.handle],
      ['a;b', 'A-Za-z0-9-', HOST_TICKET_PATTERNS.uuid],
      ['', 'A-Za-z0-9', HOST_TICKET_PATTERNS.token],
      ['tok en', 'A-Za-z0-9', HOST_TICKET_PATTERNS.token],
      ['http://h:1/a_b', 'A-Za-z0-9.:/_-', HOST_TICKET_PATTERNS.url],
      ['http://h/`id`', 'A-Za-z0-9.:/_-', HOST_TICKET_PATTERNS.url],
    ];
    for (const [value, cls, re] of cases) expect(shellValid(value, cls)).toBe(re.test(value));
  });
});

describe('hostLaunchDaemonPlist', () => {
  const plist = hostLaunchDaemonPlist(layout);
  it('is a root daemon (no UserName) that runs the installed script', () => {
    expect(plist).not.toContain('UserName');
    expect(plist).toContain('<string>/Library/Application Support/Midnite/host-runner/supervisor.sh</string>');
    expect(plist).toContain('<key>KeepAlive</key>');
  });
  it('passes plutil when plutil is present', () => {
    const file = join(dir, 'daemon.plist');
    writeFileSync(file, plist);
    try {
      execFileSync('/usr/bin/plutil', ['-lint', file]);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  });
});

describe('install and uninstall steps', () => {
  it('installs the staged copies root-owned and makes the dispatch folder the owner’s alone', () => {
    const cmds = hostSupervisorInstallSteps(layout, 'me').flatMap((s) => s.commands);
    expect(cmds).toContain(`sudo install -o root -g wheel -m 0755 /Users/me/Midnite/Git/host-runner/staging/supervisor.sh '/Library/Application Support/Midnite/host-runner/supervisor.sh'`);
    expect(cmds).toContain(`sudo install -d -o me -g staff -m 0700 '/Library/Application Support/Midnite/host-runner/dispatch'`);
    expect(() => hostSupervisorInstallSteps(layout, 'me; rm -rf /')).toThrow();
  });
  it('removes the daemon, files and account', () => {
    const cmds = hostRunnerUninstallSteps(layout).flatMap((s) => s.commands).join('\n');
    expect(cmds).toContain(`sudo dscl . -delete /Users/${HOST_RUNNER_ACCOUNT}`);
    expect(cmds).toContain('launchctl bootout system/');
  });
});
