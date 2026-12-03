import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { failure, ok } from '@midnite/studio-shared';
import { afterAll, describe, expect, it } from 'vitest';

import type { ContainerExec } from '../container/exec-port';
import type { ForgejoWaitingJob } from '../runner/forgejo-admin-api';
import { createHostDispatcher, FORGE_TOO_OLD_MESSAGE, hostTargetSink, localTicketSink, sshTicketSink, type HostDispatchApi, type HostTicketSink } from './host-runner-dispatch';

type Run = { event: string; is_fork_pull_request: boolean; need_approval: boolean; approved_by: number; trigger_user: { login: string } };

const push: Run = { event: 'push', is_fork_pull_request: false, need_approval: false, approved_by: 0, trigger_user: { login: 'bilo' } };
const forkPr: Run = { event: 'pull_request', is_fork_pull_request: true, need_approval: true, approved_by: 1, trigger_user: { login: 'stranger' } };

function fakeApi(jobs: ForgejoWaitingJob[], runs: Record<number, Run>, perms: Record<string, 'owner' | 'write' | 'read' | 'none'> = { bilo: 'owner' }) {
  const calls: string[] = [];
  const api: HostDispatchApi = {
    waitingJobs: async (owner, repo) => {
      calls.push(`jobs ${owner}/${repo}`);
      return ok(jobs);
    },
    runDetail: async (_o, _r, id) => (runs[id] ? ok(runs[id]) : failure('nope')),
    collaboratorPermission: async (_o, _r, user) => ok(perms[user] ?? 'none'),
    registerEphemeralRunner: async (_o, _r, name) => {
      calls.push(`register ${name}`);
      return ok({ id: 9, uuid: 'd4637a60-7fea-4075-a81c-7e4ae01bdf0d', token: 'eph3meral' });
    },
  };
  return { api, calls };
}

function memorySink(): HostTicketSink & { tickets: Map<string, string> } {
  const tickets = new Map<string, string>();
  return { tickets, busy: async () => tickets.size > 0, write: async (name, text) => void tickets.set(name, text) };
}

const job = (id: number, runId: number | null, runsOn: string[], name = `job-${id}`): ForgejoWaitingJob => ({ id, handle: `h-${id}`, runId, name, runsOn });

function dispatcher(api: HostDispatchApi, sink: HostTicketSink, trusted = ['bilo/midnite-studio']) {
  return createHostDispatcher({ api: async () => api, trustedRepos: async () => trusted, sink, instanceUrl: () => 'http://127.0.0.1:3330/', now: () => 1_700_000_000_000 });
}

describe('createHostDispatcher', () => {
  it('acceptance (L): a fork pull request’s macOS job is refused and never handed to the host runner', async () => {
    const { api, calls } = fakeApi([job(1, 10, ['macos-15'], 'gate-native')], { 10: forkPr });
    const sink = memorySink();
    const d = dispatcher(api, sink);
    const tick = await d.tick();
    expect(tick.dispatched).toBeNull();
    expect(tick.refused).toEqual([expect.objectContaining({ repo: 'bilo/midnite-studio', runId: 10, job: 'gate-native', reason: 'fork-pr' })]);
    expect(sink.tickets.size).toBe(0);
    expect(calls.some((c) => c.startsWith('register'))).toBe(false);
    expect(d.refusals()).toHaveLength(1);
  });

  it('hands a trusted push’s macOS job over as one ticket with an ephemeral registration', async () => {
    const { api, calls } = fakeApi([job(1, 10, ['macos-15']), job(2, 11, ['macos-14'])], { 10: forkPr, 11: push });
    const sink = memorySink();
    const tick = await dispatcher(api, sink).tick();
    expect(tick.dispatched).toBe('01700000000000-11-2');
    expect(calls).toContain('register midnite-macos-11-2');
    expect(sink.tickets.get('01700000000000-11-2')).toBe('handle=h-2\nuuid=d4637a60-7fea-4075-a81c-7e4ae01bdf0d\ntoken=eph3meral\nurl=http://127.0.0.1:3330/\n');
  });

  it('dispatches one job at a time: nothing while a ticket is still waiting', async () => {
    const { api, calls } = fakeApi([job(2, 11, ['macos-14']), job(3, 12, ['macos-14'])], { 11: push, 12: push });
    const sink = memorySink();
    const d = dispatcher(api, sink);
    await d.tick();
    expect((await d.tick()).dispatched).toBeNull();
    expect(calls.filter((c) => c.startsWith('register'))).toHaveLength(1);
    sink.tickets.clear(); // the supervisor took it
    expect((await d.tick()).dispatched).toBe('01700000000000-12-3');
  });

  it('never hands the same job over twice', async () => {
    const { api, calls } = fakeApi([job(2, 11, ['macos-14'])], { 11: push });
    const sink = memorySink();
    const d = dispatcher(api, sink);
    await d.tick();
    sink.tickets.clear();
    await d.tick();
    expect(calls.filter((c) => c.startsWith('register'))).toHaveLength(1);
  });

  it('refuses a read-only collaborator and looks at a run awaiting approval again later', async () => {
    const waiting = { ...push, need_approval: true, approved_by: 0 };
    const { api } = fakeApi([job(4, 13, ['macos-14']), job(5, 14, ['macos-14'])], { 13: { ...push, trigger_user: { login: 'reader' } }, 14: waiting }, { bilo: 'owner', reader: 'read' });
    const d = dispatcher(api, memorySink());
    const first = await d.tick();
    expect(first.refused.map((r) => r.reason)).toEqual(['not-collaborator', 'awaiting-approval']);
    const second = await d.tick();
    expect(second.refused.map((r) => r.reason)).toEqual(['awaiting-approval']);
    expect(d.refusals()).toHaveLength(2);
  });

  it('ignores Linux and unmapped macOS jobs, and polls only trusted repositories', async () => {
    const { api, calls } = fakeApi([job(6, 15, ['ubuntu-latest']), job(7, 16, ['macos-13'])], { 15: push, 16: push });
    const tick = await dispatcher(api, memorySink(), ['bilo/midnite-studio']).tick();
    expect(tick).toEqual({ dispatched: null, refused: [] });
    expect(calls.filter((c) => c.startsWith('jobs'))).toEqual(['jobs bilo/midnite-studio']);
  });

  it('does nothing with no trusted repository, no forge, or no instance URL', async () => {
    const { api, calls } = fakeApi([job(2, 11, ['macos-14'])], { 11: push });
    expect((await dispatcher(api, memorySink(), []).tick()).dispatched).toBeNull();
    const noForge = createHostDispatcher({ api: async () => null, trustedRepos: async () => ['bilo/midnite-studio'], sink: memorySink(), instanceUrl: () => 'http://127.0.0.1:3330/' });
    expect((await noForge.tick()).dispatched).toBeNull();
    const noUrl = createHostDispatcher({ api: async () => api, trustedRepos: async () => ['bilo/midnite-studio'], sink: memorySink(), instanceUrl: () => null });
    expect((await noUrl.tick()).dispatched).toBeNull();
    expect(calls).toEqual([]);
  });

  it('writes no ticket when the ephemeral registration fails', async () => {
    const { api } = fakeApi([job(2, 11, ['macos-14'])], { 11: push });
    const sink = memorySink();
    const d = dispatcher({ ...api, registerEphemeralRunner: async () => failure('HTTP 404') }, sink);
    expect((await d.tick()).dispatched).toBeNull();
    expect(sink.tickets.size).toBe(0);
  });

  it('never overlaps two ticks', async () => {
    const { api, calls } = fakeApi([job(2, 11, ['macos-14'])], { 11: push });
    const d = dispatcher(api, memorySink());
    await Promise.all([d.tick(), d.tick()]);
    expect(calls.filter((c) => c.startsWith('jobs'))).toHaveLength(1);
  });
});

describe('createHostDispatcher on Forgejo 15 (no run_id on a job)', () => {
  it('refuses the job visibly instead of skipping it, and never registers a runner', async () => {
    const { api, calls } = fakeApi([job(4, null, ['macos-15'], 'gate-native')], {});
    const sink = memorySink();
    const d = dispatcher(api, sink);
    const tick = await d.tick();
    expect(tick.dispatched).toBeNull();
    expect(tick.refused).toEqual([expect.objectContaining({ runId: 0, job: 'gate-native', reason: 'forge-too-old', message: FORGE_TOO_OLD_MESSAGE })]);
    expect(calls.some((c) => c.startsWith('register'))).toBe(false);
    // Final: a second tick does not report it again.
    expect((await d.tick()).refused).toEqual([]);
  });
});

describe('createHostDispatcher prepare (L.6)', () => {
  it('settles the target before reading the URL, so a ticket never pairs one Mac’s URL with another Mac’s folder', async () => {
    const order: string[] = [];
    const { api } = fakeApi([job(2, 11, ['macos-14'])], { 11: push });
    let remote = false;
    const d = createHostDispatcher({
      api: async () => api,
      trustedRepos: async () => ['bilo/midnite-studio'],
      sink: memorySink(),
      prepare: async () => {
        order.push('prepare');
        remote = true;
      },
      instanceUrl: () => {
        order.push('url');
        return remote ? 'https://forge.tailnet.ts.net/' : 'http://127.0.0.1:3330/';
      },
    });
    await d.tick();
    expect(order).toEqual(['prepare', 'url']);
  });
});

describe('createHostDispatcher toolchain findings (L.5)', () => {
  const workflow = [
    'jobs:',
    '  gate-native:',
    '    runs-on: macos-15',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - uses: actions/setup-node@v4',
    '        with:',
    '          node-version: 22',
    '      - uses: actions/setup-python@v5',
    '        with:',
    "          python-version: '3.12'",
  ].join('\n');
  const runWithWorkflow = { ...push, workflow_id: 'ci.yml', commit_sha: 'abc123' };

  it('reads the job’s workflow at the run’s commit, reports each missing tool with its fix, and still hands the job over', async () => {
    const { api } = fakeApi([job(5, 20, ['macos-15'], 'gate-native')], { 20: runWithWorkflow as unknown as Run });
    const asked: string[] = [];
    api.workflowText = async (owner, repo, file, ref) => {
      asked.push(`${owner}/${repo} ${file}@${ref}`);
      return ok(workflow);
    };
    const sink = memorySink();
    const d = createHostDispatcher({
      api: async () => api,
      trustedRepos: async () => ['bilo/midnite-studio'],
      sink,
      instanceUrl: () => 'http://127.0.0.1:3330/',
      now: () => 1_700_000_000_000,
      toolchain: () => ({ protoHome: '/tc/proto', inventory: async () => ({ proto: { node: ['24.22.2'], python: ['3.12.4'] }, brew: [], xcode: true }) }),
    });
    const tick = await d.tick();
    expect(tick.dispatched).toBe('01700000000000-20-5');
    expect(asked).toEqual(['bilo/midnite-studio ci.yml@abc123']);
    expect(d.toolFindings()).toEqual([
      expect.objectContaining({ repo: 'bilo/midnite-studio', runId: 20, job: 'gate-native', tool: 'node', version: '22', fix: "sudo env PROTO_HOME=/tc/proto /opt/homebrew/bin/proto install node 22" }),
    ]);
  });

  it('reports nothing without a toolchain (a remote Mac) or when the workflow cannot be read', async () => {
    const { api } = fakeApi([job(5, 20, ['macos-15'], 'gate-native')], { 20: runWithWorkflow as unknown as Run });
    api.workflowText = async () => ok(null);
    const d = createHostDispatcher({
      api: async () => api,
      trustedRepos: async () => ['bilo/midnite-studio'],
      sink: memorySink(),
      instanceUrl: () => 'http://127.0.0.1:3330/',
      toolchain: () => ({ protoHome: '/tc/proto', inventory: async () => ({ proto: {}, brew: [], xcode: false }) }),
    });
    expect((await d.tick()).dispatched).not.toBeNull();
    expect(d.toolFindings()).toEqual([]);
  });
});

describe('hostTargetSink (L.6)', () => {
  const okExec: ContainerExec = async () => ({ ok: true, stdout: '', stderr: '', exitCode: 0 });

  it('uses this Mac’s dispatch folder when no remote Mac is set — the default, unchanged', async () => {
    const local = memorySink();
    const { sink } = hostTargetSink({ exec: okExec, dispatchDir: '/x', remoteMac: () => null, local });
    await sink.write('01-2-3', 'handle=x\n');
    expect(local.tickets.get('01-2-3')).toBe('handle=x\n');
  });

  it('hands tickets to the remote Mac over SSH once one is set, and follows a change of setting', async () => {
    const seen: string[] = [];
    const exec: ContainerExec = async (_cmd, args) => {
      seen.push(args.join(' '));
      return { ok: true, stdout: '', stderr: '', exitCode: 0 };
    };
    let target: string | null = 'admin@mac-mini.local';
    const local = memorySink();
    const { sink } = hostTargetSink({ exec, dispatchDir: '/x', remoteMac: () => target, local });
    await sink.write('01-2-3', 'handle=x\n');
    expect(local.tickets.size).toBe(0);
    expect(seen.some((a) => a.includes('admin@mac-mini.local'))).toBe(true);
    target = null;
    await sink.write('01-2-4', 'handle=y\n');
    expect(local.tickets.has('01-2-4')).toBe(true);
  });

  it('reads an invalid remote target as busy and refuses to write, so nothing is registered for it', async () => {
    const { sink } = hostTargetSink({ exec: okExec, dispatchDir: '/x', remoteMac: () => '-oProxyCommand=evil', local: memorySink() });
    expect(await sink.busy()).toBe(true);
    await expect(sink.write('01-2-3', 'x')).rejects.toThrow(/user@host/);
  });
});

describe('localTicketSink', () => {
  const dir = mkdtempSync(join(tmpdir(), 'host-dispatch-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('reports busy when the folder is missing, so nothing is registered for nobody', async () => {
    expect(await localTicketSink(join(dir, 'missing')).busy()).toBe(true);
  });

  it('writes a 0600 ticket by rename and then reads busy', async () => {
    const sink = localTicketSink(dir);
    expect(await sink.busy()).toBe(false);
    await sink.write('01-2-3', 'handle=x\n');
    expect(readdirSync(dir)).toEqual(['01-2-3.ticket']);
    expect(statSync(join(dir, '01-2-3.ticket')).mode & 0o777).toBe(0o600);
    expect(readFileSync(join(dir, '01-2-3.ticket'), 'utf8')).toBe('handle=x\n');
    expect(await sink.busy()).toBe(true);
  });
});

describe('sshTicketSink (L.6)', () => {
  it('sends the ticket on stdin from the environment, never in an argument', async () => {
    const seen: { cmd: string; args: readonly string[]; env?: Readonly<Record<string, string>> }[] = [];
    const exec: ContainerExec = async (cmd, args, opts) => {
      seen.push({ cmd, args, ...(opts?.env ? { env: opts.env } : {}) });
      return { ok: true, stdout: '', stderr: '', exitCode: 0 };
    };
    const sink = sshTicketSink({ exec, target: 'admin@mac-mini.tailnet.ts.net', dispatchDir: '/Library/Application Support/Midnite/host-runner/dispatch' });
    await sink.write('01-2-3', 'token=secret\n');
    expect(seen[0]!.args.join(' ')).not.toContain('secret');
    expect(seen[0]!.env).toEqual({ HOST_TICKET: 'token=secret\n' });
    expect(seen[0]!.args.at(-1)).toBe(`umask 077; cat > '/Library/Application Support/Midnite/host-runner/dispatch'/01-2-3.tmp && mv '/Library/Application Support/Midnite/host-runner/dispatch'/01-2-3.tmp '/Library/Application Support/Midnite/host-runner/dispatch'/01-2-3.ticket`);
    expect(await sink.busy()).toBe(false);
  });

  it('refuses a target that is not user@host', () => {
    const exec: ContainerExec = async () => ({ ok: false, reason: 'failed', hint: '' });
    expect(() => sshTicketSink({ exec, target: '-oProxyCommand=evil', dispatchDir: '/x' })).toThrow();
  });
});
