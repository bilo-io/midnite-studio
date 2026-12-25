import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRecordingContext } from '@midnite/studio-runtime';
import { CHANNELS, ForgeHostStatusSchema, type ForgeHostSettings } from '@midnite/studio-shared';

import { saveMirrorConfig, MirrorConfigSchema } from './mirror-config';
import { directoryBytes, forgeHostMain, mirrorsStatus, type ForgeHostForgePort, type ForgeHostServices } from './host-main';

const repo = (name: string) => ({ host: 'github.com', owner: 'bilo-io', repo: name, url: `https://github.com/bilo-io/${name}.git` });

let dir: string;
let configFile: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-host-main-'));
  configFile = join(dir, 'mirrors.json');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

// The answers are asserted structurally per op; a loose record keeps each assertion readable.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test-only: one shape per op
type Answer = Record<string, any>;

function mount(extra: Partial<ForgeHostServices> = {}) {
  const ctx = createRecordingContext();
  forgeHostMain.register(ctx, { configFile, home: dir, ...extra });
  return (payload: unknown) => ctx.invoke(CHANNELS.forgeHost, payload) as Promise<{ ok: boolean; value: Answer; message?: string }>;
}

describe('forgeHostMain', () => {
  it('registers exactly its declared channel', () => {
    const ctx = createRecordingContext();
    forgeHostMain.register(ctx, { configFile });
    expect(ctx.channels).toEqual([...forgeHostMain.channels]);
  });

  it('answers a bad payload with an error envelope, never a throw', async () => {
    const call = mount();
    expect(await call({ op: 'nope' })).toMatchObject({ ok: false });
    expect(await call({ op: 'saveSelection', repos: 'x' })).toMatchObject({ ok: false });
  });

  it('reports status on a fresh profile: stubs for B and D, zero mirrors, no storage yet', async () => {
    const res = await mount()({ op: 'status' });
    expect(res.ok).toBe(true);
    const status = ForgeHostStatusSchema.parse(res.value);
    expect(status.runtime).toEqual({ state: 'not-set-up', theme: 'B' });
    expect(status.forge).toEqual({ state: 'not-set-up', theme: 'B' });
    expect(status.runners).toEqual({ state: 'not-set-up', theme: 'D' });
    expect(status.mirrors).toMatchObject({ selected: 0, pending: 0, lastRunAt: null, interval: 'daily' });
    expect(status.storage.roots[0]).toEqual({ label: 'Mirrors', path: join(dir, 'Midnite', 'Git', 'mirrors'), bytes: null, truncated: false });
  });

  it('serves the runners row from the runner port and removes a runner through it', async () => {
    const remove = vi.fn(async () => ({ ok: true as const, value: undefined }));
    const runner = { id: 4, name: 'midnite-local', online: true };
    const call = mount({ runners: { row: async () => ({ state: 'online', count: 1, runners: [runner] }), remove } });
    const status = await call({ op: 'status' });
    expect(ForgeHostStatusSchema.parse(status.value).runners).toEqual({ state: 'online', count: 1, runners: [runner] });
    expect(await call({ op: 'removeRunner', id: 4 })).toMatchObject({ ok: true });
    expect(remove).toHaveBeenCalledWith(4);
    expect(await call({ op: 'removeRunner', id: -1 })).toMatchObject({ ok: false });
  });

  it('lists runs and downloads artefacts through the runner port, putting a count on the wire, not the manifest', async () => {
    const runs = vi.fn(async () => ({ ok: true as const, value: [{ id: 9, name: 'ci', status: 'success', sha: 'abc', branch: null, url: null }] }));
    const downloadArtifacts = vi.fn(async () => ({ ok: true as const, value: { dir: '/a/9', manifest: { files: [{}, {}] }, skippedExpired: 1 } }));
    const call = mount({ runners: { row: async () => ({ state: 'stopped' }), remove: async () => ({ ok: true as const, value: undefined }), runs, downloadArtifacts } });
    expect(await call({ op: 'runs', owner: 'me', repo: 'app' })).toMatchObject({ ok: true, value: [{ id: 9 }] });
    expect(runs).toHaveBeenCalledWith('me', 'app');
    expect(await call({ op: 'downloadArtifacts', owner: 'me', repo: 'app', runId: 9 })).toEqual({ ok: true, value: { dir: '/a/9', files: 2, skippedExpired: 1 } });
    expect(downloadArtifacts).toHaveBeenCalledWith('me', 'app', 9);
    // A path-like owner never reaches the port.
    expect(await call({ op: 'runs', owner: '../x', repo: 'app' })).toMatchObject({ ok: false });
    expect(await mount()({ op: 'runs', owner: 'me', repo: 'app' })).toMatchObject({ ok: false });
  });

  it('answers removeRunner with an error when no runner port is wired', async () => {
    expect(await mount()({ op: 'removeRunner', id: 1 })).toMatchObject({ ok: false });
  });

  it('reports an unreadable config on the mirrors row instead of failing the dashboard', async () => {
    await writeFile(configFile, '{not json');
    const res = await mount()({ op: 'status' });
    expect(res.ok).toBe(true);
    expect(res.value.mirrors.error).toBeTruthy();
  });

  it('saves a selection to mirrors.json, keeps state only for repos still chosen, and tells the host', async () => {
    await saveMirrorConfig(configFile, MirrorConfigSchema.parse({
      repos: [repo('a'), repo('b')],
      state: { 'github.com/bilo-io/a': { at: '2026-11-30T00:00:00Z', status: 'ok' }, 'github.com/bilo-io/b': { at: '2026-11-29T00:00:00Z', status: 'failed' } },
    }));
    let saved = 0;
    const call = mount({ onSelectionSaved: () => void (saved += 1) });
    const res = await call({ op: 'saveSelection', repos: [repo('a'), repo('c'), repo('a')], interval: 'weekly' });
    expect(res).toEqual({ ok: true, value: { selected: 2 } });
    expect(saved).toBe(1);
    const file = JSON.parse(await readFile(configFile, 'utf8'));
    expect(file.repos.map((r: { repo: string }) => r.repo)).toEqual(['a', 'c']);
    expect(file.picked).toBe(true);
    expect(file.interval).toBe('weekly');
    expect(Object.keys(file.state)).toEqual(['github.com/bilo-io/a']);
  });

  it('refuses a repo whose segments cannot be a mirror path, and writes nothing', async () => {
    const res = await mount()({ op: 'saveSelection', repos: [{ ...repo('a'), owner: '..' }] });
    expect(res.ok).toBe(false);
    await expect(readFile(configFile, 'utf8')).rejects.toThrow();
  });

  it('refuses a repo whose URL names a different repository than its key', async () => {
    const call = mount();
    for (const url of ['file:///Users/me/secret.git', 'https://evil.example/x/y.git', '/Users/me/secret']) {
      const res = await call({ op: 'saveSelection', repos: [{ ...repo('a'), url }] });
      expect(res.ok, url).toBe(false);
    }
    await expect(readFile(configFile, 'utf8')).rejects.toThrow();
  });

  it('accepts a URL it cannot parse only when the picker offers that exact row', async () => {
    const nested = { host: 'gitlab.com', owner: 'group', repo: 'proj', url: 'https://gitlab.com/group/sub/proj.git' };
    expect((await mount()({ op: 'saveSelection', repos: [nested] })).ok).toBe(false);
    const offered = mount({ candidates: async () => ({ open: [nested] }) });
    expect(await offered({ op: 'saveSelection', repos: [nested] })).toEqual({ ok: true, value: { selected: 1 } });
  });

  it('keeps run state written under a mixed-case host', async () => {
    await saveMirrorConfig(configFile, MirrorConfigSchema.parse({
      repos: [{ ...repo('a'), host: 'GitHub.com' }],
      state: { 'GitHub.com/bilo-io/a': { at: '2026-11-30T00:00:00Z', status: 'ok' } },
    }));
    await mount()({ op: 'saveSelection', repos: [repo('a')] });
    expect(Object.keys(JSON.parse(await readFile(configFile, 'utf8')).state)).toEqual(['github.com/bilo-io/a']);
  });

  it('lists picker rows from the config and the host candidates, surviving a failed listing', async () => {
    const call = mount({ candidates: async () => ({ open: [repo('open-one')] }) });
    const res = await call({ op: 'picker' });
    expect(res.value.rows.map((r: { key: string; selected: boolean }) => [r.key, r.selected])).toEqual([['github.com/bilo-io/open-one', true]]);
    expect(res.value.root).toBe(join(dir, 'Midnite', 'Git', 'mirrors'));
    const failing = mount({ candidates: async () => { throw new Error('offline'); } });
    expect((await failing({ op: 'picker' })).value.rows).toEqual([]);
  });

  it('parses an add-by-URL into a selected row, or a reason', async () => {
    const call = mount();
    expect((await call({ op: 'parseUrl', url: 'git@github.com:bilo-io/notes.git' })).value).toMatchObject({ reason: null, row: { key: 'github.com/bilo-io/notes', source: 'added', selected: true } });
    expect((await call({ op: 'parseUrl', url: '--upload-pack=x' })).value).toMatchObject({ row: null, reason: expect.any(String) });
  });
});

describe('forgeHostMain — the local forge (Theme B)', () => {
  function forgePort(over: Partial<ForgeHostForgePort> = {}): ForgeHostForgePort & { calls: string[] } {
    const calls: string[] = [];
    let settings: ForgeHostSettings = { startMode: 'manual' };
    return {
      calls,
      rows: async () => ({
        runtime: { state: 'detected', kind: 'docker', version: '29.8.2' },
        forge: { state: 'running', url: 'http://127.0.0.1:3939/', port: 3939, version: '15.0.12', owned: true },
      }),
      start: async () => (calls.push('start'), { ok: true }),
      stop: async () => (calls.push('stop'), { ok: true }),
      settings: async () => settings,
      saveSettings: async (s) => (settings = s),
      importMirrors: async (keys) => (calls.push(`import:${keys?.join(',') ?? 'all'}`), [{ key: 'github.com/a/b', ok: true, detail: 'http://127.0.0.1:3939/a/b.git' }]),
      ...over,
    };
  }

  it('serves the exposure rows only when the port reports exposure (Theme K)', async () => {
    const off = await mount({ forge: forgePort() })({ op: 'status' });
    expect(ForgeHostStatusSchema.parse(off.value).exposure).toBeUndefined();
    const exposure = { mode: 'lan' as const, url: 'https://m.local:3939/', sshUrl: null, advice: ['2fa'] };
    const on = await mount({ forge: forgePort({ exposure: async () => exposure }) })({ op: 'status' });
    expect(ForgeHostStatusSchema.parse(on.value).exposure).toEqual(exposure);
  });

  it('createForgeUser and remoteRunnerSetup reach the port, validated; a bad username never does', async () => {
    const createUser = vi.fn(async (username: string) => ({ ok: true as const, value: { username, password: 'pw', signInUrl: 'u' } }));
    const remoteRunnerSetup = vi.fn(async () => ({ ok: true as const, value: { instance: 'u', steps: ['s'] } }));
    const call = mount({ forge: forgePort({ createUser, remoteRunnerSetup }) });
    expect((await call({ op: 'createForgeUser', username: 'ada', email: 'a@x.io' })).ok).toBe(true);
    expect(createUser).toHaveBeenCalledWith('ada', 'a@x.io');
    expect((await call({ op: 'createForgeUser', username: '../x', email: 'a@x.io' })).ok).toBe(false);
    expect((await call({ op: 'remoteRunnerSetup', owner: 'me', repo: 'app' })).ok).toBe(true);
    expect(remoteRunnerSetup).toHaveBeenCalledWith('me', 'app');
  });

  it('Theme L: the host runner section reaches the status schema-valid, and hostRunnerSetup reaches the port', async () => {
    const hostRunner = vi.fn(async () => ({
      installed: false,
      trustedRepos: ['me/app'],
      guarantees: [{ id: 'egress', status: 'does-not-hold' as const, note: 'n' }],
      findings: [],
      refusals: [{ repo: 'me/app', runId: 1, job: 'gate-native', reason: 'fork-pr', message: 'm', at: '2026-12-03T00:00:00Z' }],
      recent: [],
    }));
    const hostRunnerSetup = vi.fn(async () => ({ ok: true as const, value: { staged: [], steps: [] } }));
    const call = mount({ forge: forgePort({ hostRunner, hostRunnerSetup }) });
    const res = await call({ op: 'status' });
    expect(ForgeHostStatusSchema.parse(res.value).hostRunner?.refusals[0]?.reason).toBe('fork-pr');
    expect((await call({ op: 'hostRunnerSetup' })).ok).toBe(true);
    expect(hostRunnerSetup).toHaveBeenCalledTimes(1);
    // A port without Theme L leaves the section out and answers the op as not available.
    const bare = mount({ forge: forgePort() });
    expect(ForgeHostStatusSchema.parse((await bare({ op: 'status' })).value).hostRunner).toBeUndefined();
    expect((await bare({ op: 'hostRunnerSetup' })).ok).toBe(false);
  });

  it('Theme E: the sandbox section reaches the status schema-valid; off, absent or unreadable, it is left out', async () => {
    const row = async () => ({ state: 'unregistered' as const });
    const remove = async () => ({ ok: true as const, value: undefined });
    const section = { state: 'pending' as const, guarantees: [{ id: 'disk', status: 'not-enforceable' as const, note: 'n' }] };
    const read = async (runners: object) => ForgeHostStatusSchema.parse((await mount({ forge: forgePort(), runners: { row, remove, ...runners } })({ op: 'status' })).value).runnerSandbox;
    expect(await read({ sandboxStatus: async () => section })).toEqual(section);
    expect(await read({ sandboxStatus: async () => undefined })).toBeUndefined();
    expect(await read({ sandboxStatus: async () => Promise.reject(new Error('boom')) })).toBeUndefined();
    expect(await read({})).toBeUndefined();
  });

  it('serves the runtime and forge rows from the port, schema-valid', async () => {
    const call = mount({ forge: forgePort() });
    const res = await call({ op: 'status' });
    expect(ForgeHostStatusSchema.parse(res.value)).toMatchObject({
      runtime: { state: 'detected', kind: 'docker' },
      forge: { state: 'running', port: 3939, owned: true },
    });
  });

  it('a failing rows read becomes an error on the forge row, not a failed dashboard', async () => {
    const call = mount({ forge: forgePort({ rows: async () => Promise.reject(new Error('boom')) }) });
    const res = await call({ op: 'status' });
    expect(res.ok).toBe(true);
    expect(res.value.forge).toEqual({ state: 'error', message: 'boom', retryAt: null });
  });

  it('routes start, stop, settings and import to the port', async () => {
    const port = forgePort();
    const call = mount({ forge: port });
    expect((await call({ op: 'forgeStart' })).ok).toBe(true);
    expect((await call({ op: 'forgeStop' })).ok).toBe(true);
    expect((await call({ op: 'saveSettings', settings: { startMode: 'always' } })).value).toEqual({ startMode: 'always' });
    expect((await call({ op: 'settings' })).value).toEqual({ startMode: 'always' });
    expect((await call({ op: 'importMirrors', keys: ['github.com/a/b'] })).value.results).toHaveLength(1);
    await call({ op: 'importMirrors' });
    expect(port.calls).toEqual(['start', 'stop', 'import:github.com/a/b', 'import:all']);
  });

  it('refuses an unknown start mode at the boundary', async () => {
    const call = mount({ forge: forgePort() });
    expect((await call({ op: 'saveSettings', settings: { startMode: 'sometimes' } })).ok).toBe(false);
  });

  it('without a forge, the ops answer an error and the rows stay not-set-up', async () => {
    const call = mount();
    expect(await call({ op: 'forgeStart' })).toMatchObject({ ok: false, message: 'This app runs no local forge.' });
    expect((await call({ op: 'status' })).value.forge).toEqual({ state: 'not-set-up', theme: 'B' });
  });
});

describe('forgeHostMain — deleting a mirror', () => {
  function mountWith(extra: Partial<ForgeHostServices> = {}) {
    const ctx = createRecordingContext();
    forgeHostMain.register(ctx, { configFile, home: dir, ...extra });
    return { ctx, call: (payload: unknown) => ctx.invoke(CHANNELS.forgeHost, payload) as Promise<{ ok: boolean; value: Answer; message?: string }> };
  }

  /** A real bare mirror with one commit on `main`, where the layout puts `github.com/bilo-io/<name>`. */
  async function realMirror(root: string, name: string): Promise<string> {
    const work = join(dir, `work-${name}`);
    await mkdir(work, { recursive: true });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: work, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
    git('init', '-q', '-b', 'main');
    await writeFile(join(work, 'a.txt'), 'a');
    git('add', '.');
    git('commit', '-q', '-m', 'a');
    git('tag', 'v1');
    const parent = join(root, 'github.com', 'bilo-io');
    await mkdir(parent, { recursive: true });
    execFileSync('git', ['clone', '-q', '--mirror', work, join(parent, `${name}.git`)], { stdio: 'ignore' });
    await mkdir(join(parent, `${name}.meta`));
    await writeFile(join(parent, `${name}.meta`, 'issues.ndjson'), '{}\n');
    return parent;
  }

  it('counts the refs and bytes a delete would lose, and says when nothing is on disk', async () => {
    const root = join(dir, 'Midnite', 'Git', 'mirrors');
    await realMirror(root, 'a');
    const { call } = mountWith();
    const radius = await call({ op: 'mirrorBlastRadius', key: 'github.com/bilo-io/a' });
    expect(radius.value).toMatchObject({ key: 'github.com/bilo-io/a', exists: true, refs: 2 });
    expect(radius.value.bytes).toBeGreaterThan(0);
    expect((await call({ op: 'mirrorBlastRadius', key: 'github.com/bilo-io/none' })).value).toEqual({ key: 'github.com/bilo-io/none', exists: false, refs: 0, bytes: 0 });
  });

  it('marks picker rows with a mirror on disk', async () => {
    const root = join(dir, 'Midnite', 'Git', 'mirrors');
    await realMirror(root, 'a');
    await saveMirrorConfig(configFile, MirrorConfigSchema.parse({ repos: [repo('a'), repo('b')], picked: true }));
    const rows = (await mountWith().call({ op: 'picker' })).value.rows as Answer[];
    expect(Object.fromEntries(rows.map((r) => [r.key, r.onDisk]))).toEqual({ 'github.com/bilo-io/a': true, 'github.com/bilo-io/b': false });
  });

  it('carries each repo\'s last run state into its picker row', async () => {
    await saveMirrorConfig(
      configFile,
      MirrorConfigSchema.parse({ repos: [repo('a'), repo('b')], picked: true, state: { 'github.com/bilo-io/a': { at: '2026-12-01T00:00:00Z', status: 'degraded', reason: 'fsck failed' } } }),
    );
    const rows = (await mountWith().call({ op: 'picker' })).value.rows as { key: string; state?: unknown }[];
    expect(Object.fromEntries(rows.map((r) => [r.key, r.state]))).toEqual({
      'github.com/bilo-io/a': { at: '2026-12-01T00:00:00Z', status: 'degraded', reason: 'fsck failed' },
      'github.com/bilo-io/b': undefined,
    });
  });

  it('de-selects the repo, moves its bare repo and metadata to the Trash, and tells the host', async () => {
    const root = join(dir, 'Midnite', 'Git', 'mirrors');
    const parent = await realMirror(root, 'a');
    await saveMirrorConfig(
      configFile,
      MirrorConfigSchema.parse({ repos: [repo('a'), repo('b')], picked: true, state: { 'github.com/bilo-io/a': { at: '2026-12-01T00:00:00Z', status: 'ok' } } }),
    );
    let told = 0;
    const { ctx, call } = mountWith({ onSelectionSaved: () => (told += 1) });
    const res = await call({ op: 'deleteMirror', key: 'github.com/bilo-io/a' });
    expect(res.value).toEqual({ key: 'github.com/bilo-io/a', trashed: 2, selected: 1 });
    expect(ctx.trashed).toEqual([join(parent, 'a.git'), join(parent, 'a.meta')]);
    const saved = JSON.parse(await readFile(configFile, 'utf8'));
    expect(saved.repos.map((r: { repo: string }) => r.repo)).toEqual(['b']);
    expect(saved.state).toEqual({});
    expect(told).toBe(1);
  });

  it('refuses a key that is not host/owner/repo or would escape the mirror root', async () => {
    const { ctx, call } = mountWith();
    for (const key of ['github.com/bilo-io', 'github.com/../x', 'github.com/a/b/c', '../../etc/passwd/x']) {
      expect(await call({ op: 'deleteMirror', key })).toMatchObject({ ok: false });
    }
    expect(ctx.trashed).toEqual([]);
  });

  it('names the app holding the mirror lease on the status row', async () => {
    const lockFile = join(dir, 'mirrors.lock');
    const { call } = mountWith({ lockFile });
    expect((await call({ op: 'status' })).value.mirrors.scheduledBy).toBeNull();
    await writeFile(lockFile, JSON.stringify({ owner: 'studio', pid: process.pid, at: new Date().toISOString() }));
    expect((await call({ op: 'status' })).value.mirrors.scheduledBy).toBe('studio');
  });
});

describe('mirrorsStatus', () => {
  it('counts each selected repo by its last outcome and finds the newest run', () => {
    const config = MirrorConfigSchema.parse({
      repos: [repo('a'), repo('b'), repo('c'), repo('d')],
      state: {
        'github.com/bilo-io/a': { at: '2026-11-30T00:00:00Z', status: 'ok' },
        'github.com/bilo-io/b': { at: '2026-12-01T00:00:00Z', status: 'degraded', reason: 'fsck' },
        'github.com/bilo-io/c': { at: '2026-11-01T00:00:00Z', status: 'failed' },
      },
    });
    expect(mirrorsStatus(config)).toEqual({ selected: 4, ok: 1, degraded: 1, failed: 1, pending: 1, lastRunAt: '2026-12-01T00:00:00Z', interval: 'daily' });
  });
});

describe('directoryBytes', () => {
  it('sums file sizes under a root, and is null for a missing one', async () => {
    await mkdir(join(dir, 'm', 'x'), { recursive: true });
    await writeFile(join(dir, 'm', 'a'), '12345');
    await writeFile(join(dir, 'm', 'x', 'b'), '123');
    expect(await directoryBytes(join(dir, 'm'))).toEqual({ bytes: 8, truncated: false });
    expect(await directoryBytes(join(dir, 'missing'))).toBeNull();
  });
});
