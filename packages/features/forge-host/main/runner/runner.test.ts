import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import type { ContainerRuntime, ContainerSpec } from '../container/container-runtime';
import { isDigestReference, validateSpec } from '../container/container-runtime';
import { FORGE_IMAGES, imageReference } from '../container/forge-images';
import { forgejoEnvironment, forgeAccountKey } from '../container/forgejo-config';
import { fakeVault } from '../container/fake-vault.test-helper';
import type { ForgejoStatus } from '../container/forgejo-supervisor';
import { createForgejoAdminApi, type AdminFetch } from './forgejo-admin-api';
import { runnerRunSpec, RUNNER_CONTAINER_NAME, RUNNER_LABELS } from './runner-config';
import { egressRepoId, sandboxClientCertFile } from './runner-sandbox';
import { createRunnerSupervisor } from './runner-supervisor';

const image = imageReference(FORGE_IMAGES.runner);

describe('runner pin and spec', () => {
  it('is pinned by digest, beside Forgejo', () => {
    expect(isDigestReference(image)).toBe(true);
    expect(image).toMatch(/^code\.forgejo\.org\/forgejo\/runner@sha256:/);
  });
  it('builds a spec the runtime accepts: no ports, token in env only, Linux labels only', () => {
    const spec = runnerRunSpec({ image, root: '/r/runner', forgeUrl: 'http://host.docker.internal:3939/', registrationToken: 'tok-9f3a' });
    expect(validateSpec(spec)).toBeNull();
    expect(spec.ports).toEqual([]);
    expect(spec.env['RUNNER_REGISTRATION_TOKEN']).toBe('tok-9f3a');
    expect(JSON.stringify(spec.command)).not.toContain('tok-9f3a');
    expect(RUNNER_LABELS.every((l) => l.startsWith('ubuntu-'))).toBe(true);
  });
  it('LAN mode mounts the CA read-only-by-path and trusts only it; absent, the spec is unchanged', () => {
    const plain = runnerRunSpec({ image, root: '/r', forgeUrl: 'http://x/' });
    const trusted = runnerRunSpec({ image, root: '/r', forgeUrl: 'https://host.docker.internal:3939/', trust: { caCertPath: '/t/ca.pem' }, sandboxed: true });
    expect(validateSpec(trusted)).toBeNull();
    expect(trusted.mounts).toContainEqual({ hostPath: '/t/ca.pem', containerPath: '/etc/midnite-ca/ca.pem', readOnly: true });
    expect(trusted.env['SSL_CERT_FILE']).toBe('/etc/midnite-ca/ca.pem');
    expect(plain.env['SSL_CERT_FILE']).toBeUndefined();
    expect(plain.mounts).toHaveLength(2);
  });
  it('with the sandbox off (the default), builds exactly the pre-Theme E spec', () => {
    // A snapshot of what runnerRunSpec emitted before #1800 (origin/main at 7a75bf562), written out by hand.
    const PRE_E_SCRIPT = [
      'set -e',
      'cd /data',
      'if [ ! -f .runner ]; then',
      '  forgejo-runner register --no-interactive --instance "$FORGE_INSTANCE" --token "$RUNNER_REGISTRATION_TOKEN" --name "$RUNNER_NAME" --labels "$RUNNER_LABELS"',
      'fi',
      'exec forgejo-runner daemon',
    ].join('\n');
    const PRE_E_LABELS =
      'ubuntu-latest:docker://catthehacker/ubuntu:act-latest,ubuntu-24.04:docker://catthehacker/ubuntu:act-24.04,ubuntu-22.04:docker://catthehacker/ubuntu:act-22.04';
    const opts = { image, root: '/r/runner', forgeUrl: 'https://host.docker.internal:3939/', registrationToken: 'tok', trust: { caCertPath: '/t/ca.pem' } };
    const expected = {
      name: 'midnite-forgejo-runner',
      image,
      ports: [],
      mounts: [
        { hostPath: '/r/runner', containerPath: '/data' },
        { hostPath: '/var/run/docker.sock', containerPath: '/var/run/docker.sock' },
        { hostPath: '/t/ca.pem', containerPath: '/etc/midnite-ca/ca.pem' },
      ],
      env: {
        FORGE_INSTANCE: 'https://host.docker.internal:3939/',
        RUNNER_NAME: 'midnite-local',
        RUNNER_LABELS: PRE_E_LABELS,
        DOCKER_HOST: 'unix:///var/run/docker.sock',
        SSL_CERT_FILE: '/etc/midnite-ca/ca.pem',
        RUNNER_REGISTRATION_TOKEN: 'tok',
      },
      command: ['sh', '-c', PRE_E_SCRIPT],
    };
    expect(JSON.stringify(runnerRunSpec(opts))).toBe(JSON.stringify(expected));
    expect(JSON.stringify(runnerRunSpec({ ...opts, sandboxed: false }))).toBe(JSON.stringify(expected));
    // And the runtime port accepts it unchanged (the argv for a spec with no sandbox field is pinned in container-runtime.test.ts).
    expect(validateSpec(runnerRunSpec(opts))).toBeNull();
  });
  it('omits the token for an already-registered runner', () => {
    expect(runnerRunSpec({ image, root: '/r', forgeUrl: 'http://x/' }).env['RUNNER_REGISTRATION_TOKEN']).toBeUndefined();
  });
  it('enables Actions on the forge', () => {
    const env = forgejoEnvironment({ port: 3939, secrets: { secretKey: 'a', internalToken: 'b', jwtSecret: 'c' } });
    expect(env['FORGEJO__actions__ENABLED']).toBe('true');
  });
});

const res = (status: number, body: unknown) => ({ status, json: async () => body });

describe('forgejo admin api', () => {
  const api = (fetch: AdminFetch) => createForgejoAdminApi({ baseUrl: 'http://127.0.0.1:3939', token: 'T', fetch });
  it('fetches a registration token, sending the admin token, falling back to the older path', async () => {
    const urls: string[] = [];
    const fetch: AdminFetch = vi.fn(async (url, init) => {
      urls.push(url);
      expect(init.headers['Authorization']).toBe('token T');
      return url.includes('/admin/actions/') ? res(404, {}) : res(200, { token: 'REG' });
    });
    expect(await api(fetch).registrationToken()).toEqual({ ok: true, value: 'REG' });
    expect(urls).toEqual([
      'http://127.0.0.1:3939/api/v1/admin/actions/runners/registration-token',
      'http://127.0.0.1:3939/api/v1/admin/runners/registration-token',
    ]);
  });
  it('fetches a registration token scoped to one repository, and refuses a smuggling path', async () => {
    const urls: string[] = [];
    const fetch: AdminFetch = async (url) => (urls.push(url), res(200, { token: 'REPO-TOK' }));
    expect(await api(fetch).repoRegistrationToken('me', 'app')).toEqual({ ok: true, value: 'REPO-TOK' });
    expect(urls).toEqual(['http://127.0.0.1:3939/api/v1/repos/me/app/actions/runners/registration-token']);
    expect((await api(fetch).repoRegistrationToken('me/../x', 'app')).ok).toBe(false);
    expect((await api(async () => res(404, {})).repoRegistrationToken('me', 'gone')).ok).toBe(false);
  });
  it('creates a non-admin account that must change its password, and maps a refusal', async () => {
    let sent: unknown;
    const ok201: AdminFetch = async (_u, init) => ((sent = JSON.parse(init.body ?? '{}')), res(201, {}));
    expect((await api(ok201).createUser({ username: 'ada', email: 'a@x.io', password: 'pw' })).ok).toBe(true);
    expect(sent).toMatchObject({ username: 'ada', must_change_password: true, send_notify: false });
    expect(sent).not.toHaveProperty('admin');
    expect((await api(async () => res(422, {})).createUser({ username: 'ada', email: 'a@x.io', password: 'pw' })).ok).toBe(false);
  });
  it('lists runners from either response shape', async () => {
    const list = [{ id: 1, name: 'a', status: 'idle' }, { id: 2, name: 'b', status: 'offline' }, { nope: true }];
    for (const body of [list, { runners: list }]) {
      expect(await api(async () => res(200, body)).listRunners()).toEqual({
        ok: true,
        value: [{ id: 1, name: 'a', online: true, busy: false }, { id: 2, name: 'b', online: false, busy: false }],
      });
    }
  });
  it("reads a runner's busy flag from Forgejo's status or Gitea's busy, and leaves it out when neither is said", async () => {
    const list = [{ id: 1, name: 'a', status: 'active' }, { id: 2, name: 'b', busy: true }, { id: 3, name: 'c' }];
    expect(await api(async () => res(200, list)).listRunners()).toEqual({
      ok: true,
      value: [{ id: 1, name: 'a', online: true, busy: true }, { id: 2, name: 'b', online: false, busy: true }, { id: 3, name: 'c', online: false }],
    });
  });
  it('counts queued jobs, and a forge without the listing is null, not zero', async () => {
    expect(await api(async () => res(200, [{ id: 1, status: 'waiting' }, { id: 2, status: 'running' }, { id: 3 }, { id: 4, status: 'blocked' }])).queuedJobs!()).toEqual({ ok: true, value: 2 });
    expect(await api(async () => res(404, {})).queuedJobs!()).toEqual({ ok: true, value: null });
    expect((await api(async () => res(500, {})).queuedJobs!()).ok).toBe(false);
  });
  it('treats a delete of an absent runner as done, and a refusal as an error', async () => {
    expect((await api(async () => res(404, {})).deleteRunner(3)).ok).toBe(true);
    expect((await api(async () => res(500, {})).deleteRunner(3)).ok).toBe(false);
    expect((await api(async () => res(200, {})).deleteRunner(-1)).ok).toBe(false);
  });
  it('answers a failed request as an error, never a throw; rejects a path-smuggling repo', async () => {
    expect((await api(async () => { throw new Error('refused'); }).listRunners()).ok).toBe(false);
    expect((await api(async () => res(200, {})).recentRuns('a/../b', 'c')).ok).toBe(false);
  });
  it('maps recent runs', async () => {
    const r = await api(async () => res(200, { workflow_runs: [{ id: 9, name: 'CI', status: 'success', head_sha: 'abc', head_branch: 'main' }] })).recentRuns('o', 'r');
    expect(r).toEqual({ ok: true, value: [{ id: 9, name: 'CI', status: 'success', sha: 'abc', branch: 'main', url: null }] });
  });

  // Checked against Forgejo v15.0.12's source (modules/structs/action.go): its ActionRunJob has no run_id; 16 added it.
  it('lists a Forgejo 15 waiting job with no run id as runId null, instead of dropping it', async () => {
    const body = [{ id: 7, handle: 'h7', name: 'gate-native', runs_on: ['macos-15'], status: 'waiting' }, { id: 8, run_id: 3, handle: 'h8', name: 'e2e', runs_on: [], status: 'waiting' }];
    const r = await api(async () => res(200, body)).waitingJobs!('bilo', 'repo', []);
    expect(r).toEqual({ ok: true, value: [expect.objectContaining({ id: 7, runId: null }), expect.objectContaining({ id: 8, runId: 3 })] });
  });
  it('reads a workflow file at a commit from the first directory Forgejo reads that has it', async () => {
    const urls: string[] = [];
    const fetch: AdminFetch = async (url) => {
      urls.push(url);
      return url.includes('/.gitea/') ? { status: 200, json: async () => null, text: async () => 'jobs:\n' } : res(404, null);
    };
    expect(await api(fetch).workflowText!('bilo', 'repo', 'ci.yml', 'abc123')).toEqual({ ok: true, value: 'jobs:\n' });
    expect(urls).toEqual([
      'http://127.0.0.1:3939/api/v1/repos/bilo/repo/raw/.forgejo/workflows/ci.yml?ref=abc123',
      'http://127.0.0.1:3939/api/v1/repos/bilo/repo/raw/.gitea/workflows/ci.yml?ref=abc123',
    ]);
    expect(await api(async () => res(404, null)).workflowText!('bilo', 'repo', 'ci.yml', 'abc')).toEqual({ ok: true, value: null });
    expect(await api(fetch).workflowText!('bilo', 'repo', '../x.yml', 'abc')).toMatchObject({ ok: false });
    expect(await api(fetch).workflowText!('bilo', 'repo', 'ci.yml', 'a..b')).toMatchObject({ ok: false });
  });
});

const FORGE_RUNNING: ForgejoStatus = {
  state: 'running',
  runtime: { probes: [], selected: 'docker' },
  url: 'http://127.0.0.1:3939/',
  image: 'x',
  version: '15.0.12',
  port: 3939,
  owned: true,
  message: null,
  updatedAt: 0,
};

/** A scripted runtime: records every call, answers from `containers`. */
function fakeRuntime(initial: 'running' | 'absent' = 'absent') {
  const calls: string[] = [];
  const specs: ContainerSpec[] = [];
  const states = new Map<string, 'running' | 'absent' | 'stopped'>([[RUNNER_CONTAINER_NAME, initial]]);
  const rt: ContainerRuntime = {
    kind: 'docker',
    pull: async (i) => (calls.push(`pull ${i}`), { ok: true, value: undefined }),
    run: async (s) => (calls.push(`run ${s.name}`), specs.push(s), states.set(s.name, 'running'), { ok: true, value: undefined }),
    stop: async (n) => (calls.push(`stop ${n}`), states.set(n, 'absent'), { ok: true, value: undefined }),
    remove: async (n) => (calls.push(`remove ${n}`), states.set(n, 'absent'), { ok: true, value: undefined }),
    state: async (n) => states.get(n) ?? 'absent',
    ensureNetwork: async (n, o) => (calls.push(`network ${n}${o?.internal ? ' internal' : ''}`), { ok: true, value: undefined }),
    connectNetwork: async (n, c) => (calls.push(`connect ${n} ${c}`), { ok: true, value: undefined }),
    removeNetwork: async (n) => (calls.push(`network rm ${n}`), { ok: true, value: undefined }),
    logs: async () => '',
    exec: async () => ({ ok: true, stdout: '', stderr: '', exitCode: 0 }),
  };
  return { rt, calls, specs, states };
}

function setup(over: { forge?: ForgejoStatus; registered?: boolean; runners?: { id: number; name: string; online: boolean }[]; token?: boolean; allowlist?: string[]; sandbox?: boolean; caps?: Record<string, number>; repos?: { repo: string; hosts: string[] }[]; root?: string } = {}) {
  let sandboxOn = over.sandbox === true;
  const root = over.root ?? '/runner';
  const vault = fakeVault();
  if (over.token !== false) vault.entries.set(`forge-accounts:${forgeAccountKey(3939)}`, 'ADMIN');
  const rt = fakeRuntime();
  const files = new Set<string>([sandboxClientCertFile(root), ...(over.registered ? ['/runner/.runner'] : [])]);
  // The executor writes its client certificate when it starts (unless a test says it never does).
  let executorWritesCerts = true;
  const run = rt.rt.run;
  rt.rt.run = async (s) => {
    if (s.name === 'midnite-runner-executor' && executorWritesCerts) files.add(sandboxClientCertFile(root));
    return run(s);
  };
  const written = new Map<string, string>();
  const api = {
    registrationToken: vi.fn(async () => ({ ok: true as const, value: 'REG' })),
    listRunners: vi.fn(async () => ({ ok: true as const, value: over.runners ?? [] })),
    deleteRunner: vi.fn(async () => ({ ok: true as const, value: undefined })),
    recentRuns: vi.fn(async () => ({ ok: true as const, value: [] })),
    repoRegistrationToken: vi.fn(async () => ({ ok: true as const, value: 'repo-token' })),
    createUser: vi.fn(async () => ({ ok: true as const, value: undefined })),
  };
  let forge = over.forge ?? FORGE_RUNNING;
  // A second call is the app relaunched: a new supervisor over the same containers, files and settings.
  const launch = () => createRunnerSupervisor({
    exec: async () => ({ ok: true, stdout: '', stderr: '', exitCode: 0 }),
    vault,
    forgeStatus: () => forge,
    runtimeFor: () => rt.rt,
    adminApi: () => api,
    ensureDir: async () => undefined,
    fileExists: async (p) => files.has(p),
    removeFile: async (p) => void (files.delete(p), written.delete(p)),
    writeFile: async (p, c) => void written.set(p, c),
    readFile: async (p) => written.get(p) ?? null,
    sleep: async () => undefined,
    sandbox: async () => ({
      enabled: sandboxOn,
      ...(over.allowlist ? { allowlist: over.allowlist } : {}),
      ...(over.caps ? { caps: over.caps } : {}),
      ...(over.repos ? { repos: over.repos } : {}),
    }),
    // A moved storage root is only known by asking (Theme J); the plain setup passes the folder directly.
    ...(over.root ? { resolveRoot: async () => root } : { root }),
    image,
  });
  const sup = launch();
  return { sup, launch, over, rt, api, files, written, noCerts: () => (executorWritesCerts = false), setSandbox: (on: boolean) => (sandboxOn = on), setForge: (f: ForgejoStatus) => (forge = f) };
}

describe('runner supervisor', () => {
  it('registers a first run: fetches a token, pulls, runs with the token in env', async () => {
    const { sup, rt, api } = setup();
    expect(await sup.start()).toEqual({ ok: true, value: undefined });
    expect(api.registrationToken).toHaveBeenCalledOnce();
    // Off (the default): exactly the Theme D sequence, no sandbox container and no network.
    expect(rt.calls.filter((c) => !c.startsWith('state'))).toEqual([`pull ${image}`, `remove ${RUNNER_CONTAINER_NAME}`, `run ${RUNNER_CONTAINER_NAME}`]);
    expect(rt.specs.at(-1)!.mounts).toContainEqual({ hostPath: '/var/run/docker.sock', containerPath: '/var/run/docker.sock' });
    expect(rt.specs.at(-1)!.env['RUNNER_REGISTRATION_TOKEN']).toBe('REG');
    expect(sup.status().state).toBe('running');
  });
  it('asks for no token when the runner is already registered', async () => {
    const { sup, rt, api } = setup({ registered: true });
    await sup.start();
    expect(api.registrationToken).not.toHaveBeenCalled();
    expect(rt.specs.at(-1)!.env['RUNNER_REGISTRATION_TOKEN']).toBeUndefined();
  });
  it('does nothing while the forge is not running, and refuses Apple container', async () => {
    const down = setup({ forge: { ...FORGE_RUNNING, state: 'stopped' } });
    expect((await down.sup.start()).ok).toBe(false);
    expect(down.rt.calls).toEqual([]);
    const apple = setup({ forge: { ...FORGE_RUNNING, runtime: { probes: [], selected: 'apple-container' } } });
    expect((await apple.sup.start()).ok).toBe(false);
    expect(apple.sup.status().state).toBe('unsupported');
  });
  it('fails soft without an admin token', async () => {
    const { sup, rt } = setup({ token: false });
    expect((await sup.start()).ok).toBe(false);
    expect(rt.calls).toEqual([]);
    expect(sup.status().state).toBe('failed');
  });
  it('follows the forge: running starts it, stopped stops it', async () => {
    const { sup, rt } = setup();
    sup.syncWithForge(FORGE_RUNNING);
    await vi.waitFor(() => expect(sup.status().state).toBe('running'));
    sup.syncWithForge({ ...FORGE_RUNNING, state: 'stopping' });
    await vi.waitFor(() => expect(sup.status().state).toBe('stopped'));
    expect(rt.calls).toContain(`stop ${RUNNER_CONTAINER_NAME}`);
  });
  it('starts the sandbox before the runner: internal network, proxy (then joined), executor, generated config', async () => {
    const { sup, rt, written } = setup({ sandbox: true });
    expect((await sup.start()).ok).toBe(true);
    const order = rt.calls.filter((c) => c.startsWith('network') || c.startsWith('connect') || c.startsWith('run'));
    expect(order).toEqual([
      'network midnite-runner-sandbox internal',
      'run midnite-runner-egress',
      'connect midnite-runner-sandbox midnite-runner-egress',
      'run midnite-runner-executor',
      `run ${RUNNER_CONTAINER_NAME}`,
    ]);
    expect(written.get('/runner/egress/squid.conf')).toContain('acl sandbox_forge dstdomain -n host.docker.internal');
    expect(written.get('/runner/config.yaml')).toContain('docker_host: "-"');
  });
  it('per-repo egress: no repo hosts starts no repo runner and writes no passwd file', async () => {
    const { sup, rt, written } = setup({ sandbox: true, repos: [{ repo: 'me/app', hosts: [] }] });
    expect((await sup.start()).ok).toBe(true);
    expect(rt.calls.filter((c) => c.startsWith('run '))).toEqual(['run midnite-runner-egress', 'run midnite-runner-executor', `run ${RUNNER_CONTAINER_NAME}`]);
    expect(written.has('/runner/egress/passwd')).toBe(false);
    expect(written.get('/runner/egress/squid.conf')).not.toContain('auth_param');
  });
  it('per-repo egress: each repo with hosts gets its own repo-scoped runner, credential and squid user', async () => {
    const { sup, rt, api, written } = setup({ sandbox: true, repos: [{ repo: 'me/app', hosts: ['crates.io'] }, { repo: 'me/site', hosts: ['cdn.example.net'] }] });
    expect((await sup.start()).ok).toBe(true);
    const idA = egressRepoId('me/app');
    const idB = egressRepoId('me/site');
    expect(rt.calls.filter((c) => c.startsWith('run '))).toEqual([
      'run midnite-runner-egress',
      'run midnite-runner-executor',
      `run ${RUNNER_CONTAINER_NAME}`,
      `run midnite-runner-egress-${idA}`,
      `run midnite-runner-egress-${idB}`,
    ]);
    expect(api.repoRegistrationToken.mock.calls).toEqual([['me', 'app'], ['me', 'site']]);
    expect(rt.specs.find((s) => s.name === 'midnite-runner-egress')?.mounts.map((m) => m.containerPath)).toContain('/etc/squid/egress-passwd');
    const squid = written.get('/runner/egress/squid.conf') ?? '';
    expect(squid).toContain(`acl egress_hosts_${idA} dstdomain -n crates.io`);
    expect(squid).toContain(`acl egress_hosts_${idB} dstdomain -n cdn.example.net`);
    const yamlA = written.get(`/runner/repos/${idA}/config.yaml`) ?? '';
    const yamlB = written.get(`/runner/repos/${idB}/config.yaml`) ?? '';
    const credA = /HTTPS_PROXY: "http:\/\/(egress-[a-f0-9]{12}):([a-f0-9]{48})@/.exec(yamlA);
    const credB = /HTTPS_PROXY: "http:\/\/(egress-[a-f0-9]{12}):([a-f0-9]{48})@/.exec(yamlB);
    expect(credA?.[1]).toBe(`egress-${idA}`);
    expect(credB?.[1]).toBe(`egress-${idB}`);
    expect(yamlA).not.toContain(credB?.[2] ?? 'x');
    expect(yamlB).not.toContain(credA?.[2] ?? 'x');
    expect(written.get('/runner/config.yaml')).not.toContain('egress-');
    expect(JSON.parse(written.get('/runner/egress/repo-runners.json') ?? '[]')).toEqual([`midnite-runner-egress-${idA}`, `midnite-runner-egress-${idB}`]);
    // Stopping stops the repo runners first, then the shared runner and the sandbox.
    expect((await sup.stop()).ok).toBe(true);
    expect(rt.calls.filter((c) => c.startsWith('stop '))).toEqual([
      `stop midnite-runner-egress-${idA}`,
      `stop midnite-runner-egress-${idB}`,
      `stop ${RUNNER_CONTAINER_NAME}`,
      'stop midnite-runner-executor',
      'stop midnite-runner-egress',
    ]);
  });
  it('per-repo egress: a repo the forge will not register is skipped, and the rest still serve', async () => {
    const { sup, rt, api } = setup({ sandbox: true, repos: [{ repo: 'me/gone', hosts: ['crates.io'] }, { repo: 'me/app', hosts: ['cdn.example.net'] }] });
    api.repoRegistrationToken.mockResolvedValueOnce({ ok: false, kind: 'error', message: 'no such repo' } as never);
    expect((await sup.start()).ok).toBe(true);
    expect(sup.status().state).toBe('running');
    expect(rt.calls).not.toContain(`run midnite-runner-egress-${egressRepoId('me/gone')}`);
    expect(rt.calls).toContain(`run midnite-runner-egress-${egressRepoId('me/app')}`);
  });
  it('per-repo egress: a repo runner whose repo was removed is stopped on the next start', async () => {
    const { sup, rt, written } = setup({ sandbox: true });
    const stray = `midnite-runner-egress-${egressRepoId('me/old')}`;
    expect((await sup.start()).ok).toBe(true);
    written.set('/runner/egress/repo-runners.json', JSON.stringify([stray]));
    rt.states.set(stray, 'running');
    rt.calls.length = 0;
    expect((await sup.start()).ok).toBe(true);
    expect(rt.calls).toContain(`stop ${stray}`);
    expect(rt.calls).toContain('run midnite-runner-egress');
    expect(JSON.parse(written.get('/runner/egress/repo-runners.json') ?? 'null')).toEqual([]);
  });
  it('per-repo egress: a repo runner that is down rebuilds the sandbox on the next start', async () => {
    const { sup, rt } = setup({ sandbox: true, repos: [{ repo: 'me/app', hosts: ['crates.io'] }] });
    expect((await sup.start()).ok).toBe(true);
    rt.states.set(`midnite-runner-egress-${egressRepoId('me/app')}`, 'absent');
    rt.calls.length = 0;
    expect((await sup.start()).ok).toBe(true);
    expect(rt.calls).toContain('run midnite-runner-egress');
    expect(rt.calls).toContain(`run midnite-runner-egress-${egressRepoId('me/app')}`);
  });
  it('writes the caps the setting chose into config.yaml and the executor, and logs them', async () => {
    const { sup, rt, written } = setup({ sandbox: true, caps: { timeoutMinutes: 1, memoryMb: 2048, cpus: 0 } });
    expect((await sup.start()).ok).toBe(true);
    const yaml = written.get('/runner/config.yaml') ?? '';
    expect(yaml).toContain('  timeout: 1m');
    // An out-of-range cap (0 cores) falls back to the default rather than reaching docker.
    expect(yaml).toContain('--cpus=2 --memory=2048m --memory-swap=2048m ');
    expect(rt.specs.find((s) => s.name === 'midnite-runner-executor')?.memory).toBe('2560m');
  });
  it('passes run listings through redactRecord before they reach Studio', async () => {
    const { sup, api } = setup();
    const sha = 'a'.repeat(40);
    api.recentRuns.mockResolvedValueOnce({
      ok: true as const,
      value: [{ id: 3, name: 'fix: leaked ghp_abcdefghijklmnopqrstuvwxyz0123', status: 'success', sha, branch: 'main', url: null }] as never[],
    });
    const r = await sup.runs('me', 'app');
    expect(r.ok).toBe(true);
    const run = r.ok ? (r.value[0] as unknown as { name: string; sha: string; id: number }) : null;
    expect(run?.name).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123');
    expect(run?.sha).toBe(sha);
    expect(run?.id).toBe(3);
  });
  it('rebuilds a runner left running outside the sandbox, and leaves a whole sandbox alone', async () => {
    const old = setup({ sandbox: true });
    await old.rt.rt.run({ name: RUNNER_CONTAINER_NAME } as ContainerSpec); // a pre-sandbox runner still up
    expect((await old.sup.start()).ok).toBe(true);
    expect(old.rt.calls).toContain('run midnite-runner-executor');
    expect(old.rt.calls).toContain(`remove ${RUNNER_CONTAINER_NAME}`);

    // Up from the settings it still has: left alone, by this launch and by the next one.
    const whole = setup({ sandbox: true, caps: { timeoutMinutes: 5 }, repos: [{ repo: 'me/app', hosts: ['crates.io'] }] });
    expect((await whole.sup.start()).ok).toBe(true);
    const before = whole.rt.calls.length;
    expect((await whole.sup.start()).ok).toBe(true);
    expect((await whole.launch().start()).ok).toBe(true);
    expect(whole.rt.calls.slice(before)).toEqual([]);
  });
  it('rebuilds a sandbox left up by an earlier launch when its caps or hosts have changed since', async () => {
    const { rt, sup, launch, over, written } = setup({ sandbox: true, repos: [{ repo: 'me/app', hosts: ['crates.io', 'cdn.example.net'] }] });
    expect((await sup.start()).ok).toBe(true);
    expect(written.get('/runner/config.yaml')).toContain('  timeout: 60m');

    // The 60-minute runner outlived the app (start mode `always`); the user has since asked for one minute.
    over.caps = { timeoutMinutes: 1 };
    rt.calls.length = 0;
    expect((await launch().start()).ok).toBe(true);
    expect(rt.calls).toContain(`stop ${RUNNER_CONTAINER_NAME}`);
    expect(rt.calls).toContain(`run ${RUNNER_CONTAINER_NAME}`);
    expect(written.get('/runner/config.yaml')).toContain('  timeout: 1m');

    // A host removed from a repo that keeps others: the same runners are wanted, but the old proxy would still allow it.
    over.repos = [{ repo: 'me/app', hosts: ['crates.io'] }];
    rt.calls.length = 0;
    expect((await launch().start()).ok).toBe(true);
    expect(rt.calls).toContain('run midnite-runner-egress');
    expect(written.get('/runner/egress/squid.conf')).not.toContain('cdn.example.net');
  });
  it('rebuilds a sandbox it has no record of, and records nothing for a start that failed', async () => {
    const { rt, sup, written, noCerts } = setup({ sandbox: true });
    for (const n of [RUNNER_CONTAINER_NAME, 'midnite-runner-executor', 'midnite-runner-egress']) await rt.rt.run({ name: n } as ContainerSpec);
    noCerts();
    written.set('/runner/egress/applied.sha256', 'stale');
    expect((await sup.start()).ok).toBe(false);
    expect(rt.calls).toContain(`stop ${RUNNER_CONTAINER_NAME}`);
    expect(written.has('/runner/egress/applied.sha256')).toBe(false);
  });
  it('the record of the applied sandbox holds no secret and does not change between identical starts', async () => {
    const { sup, written } = setup({ sandbox: true, repos: [{ repo: 'me/app', hosts: ['crates.io'] }] });
    await sup.start();
    const first = written.get('/runner/egress/applied.sha256');
    expect(first).toMatch(/^[a-f0-9]{64}\n$/);
    await sup.stop();
    await sup.start(); // fresh proxy secrets, same settings
    expect(written.get('/runner/egress/applied.sha256')).toBe(first);
  });
  it('on a moved storage root, a relaunch still finds and stops the repo runners the last one left', async () => {
    const repoRunner = `midnite-runner-egress-${egressRepoId('me/app')}`;
    const at = { sandbox: true, root: '/Volumes/Ext/runner', repos: [{ repo: 'me/app', hosts: ['crates.io'] }] };
    const stopped = setup(at);
    expect((await stopped.sup.start()).ok).toBe(true);
    expect((await stopped.launch().stop()).ok).toBe(true);
    expect(stopped.rt.calls).toContain(`stop ${repoRunner}`);

    const removed = setup(at);
    expect((await removed.sup.start()).ok).toBe(true);
    removed.over.repos = [];
    expect((await removed.launch().start()).ok).toBe(true);
    expect(removed.rt.calls).toContain(`stop ${repoRunner}`);
  });
  it('reports what the sandbox enforces, and says when the running runner has earlier settings', async () => {
    expect(await setup().sup.sandboxStatus()).toBeUndefined();

    const { sup, launch, over } = setup({ sandbox: true });
    expect((await sup.sandboxStatus())?.state).toBe('not-running');
    await sup.start();
    const applied = await sup.sandboxStatus();
    expect(applied?.state).toBe('applied');
    // A cap this runtime cannot enforce is said to be so.
    expect(applied?.guarantees.find((g) => g.id === 'disk')?.status).toBe('not-enforceable');
    expect(applied?.guarantees.find((g) => g.id === 'read-only-rootfs')?.status).toBe('not-enforceable');
    over.caps = { timeoutMinutes: 1 };
    expect((await sup.sandboxStatus())?.state).toBe('pending');
    expect((await launch().sandboxStatus())?.state).toBe('pending'); // an adopted forge: this launch started no runner
    await sup.start();
    expect((await sup.sandboxStatus())?.state).toBe('applied');

    // The plain runner still up after the sandbox was switched on is not a sandbox.
    const plain = setup();
    await plain.sup.start();
    plain.setSandbox(true);
    expect((await plain.sup.sandboxStatus())?.state).toBe('pending');
  });
  it('Apple container: the sandbox section says the runner cannot run there', async () => {
    const { sup } = setup({ sandbox: true, forge: { ...FORGE_RUNNING, runtime: { probes: [], selected: 'apple-container' } } });
    expect(await sup.sandboxStatus()).toMatchObject({ state: 'not-running', guarantees: [{ id: 'runner', status: 'not-enforceable' }] });
  });
  it('switching the sandbox off tears it down and rebuilds the plain runner on the next start', async () => {
    const { sup, rt, setSandbox, written } = setup({ sandbox: true });
    expect((await sup.start()).ok).toBe(true);
    setSandbox(false);
    written.clear();
    const before = rt.calls.length;
    expect((await sup.start()).ok).toBe(true);
    const after = rt.calls.slice(before).filter((c) => !c.startsWith('state'));
    expect(after).toEqual([
      `stop ${RUNNER_CONTAINER_NAME}`,
      'stop midnite-runner-executor',
      'stop midnite-runner-egress',
      'network rm midnite-runner-sandbox',
      `pull ${image}`,
      `remove ${RUNNER_CONTAINER_NAME}`,
      `run ${RUNNER_CONTAINER_NAME}`,
    ]);
    expect(rt.specs.at(-1)!.network).toBeUndefined();
    expect(written.size).toBe(0);
  });
  it('switching it off also removes the sandbox network', async () => {
    const { sup, rt, setSandbox } = setup({ sandbox: true });
    await sup.start();
    setSandbox(false);
    await sup.start();
    expect(rt.calls).toContain('network rm midnite-runner-sandbox');
  });
  it('switching it on stops the plain runner first, so a failed sandbox start leaves nothing serving', async () => {
    const { sup, rt, setSandbox } = setup();
    expect((await sup.start()).ok).toBe(true);
    setSandbox(true);
    const pull = rt.rt.pull;
    rt.rt.pull = async (i) => (i.includes('docker@') || i.includes('/docker@') ? { ok: false, kind: 'error', message: 'pull failed: offline' } : pull(i));
    expect((await sup.start()).ok).toBe(false);
    expect(rt.states.get(RUNNER_CONTAINER_NAME)).toBe('absent');
    expect(rt.states.get('midnite-runner-egress')).toBe('absent'); // started, then stopped with the error
    expect(rt.calls.filter((c) => c === `run ${RUNNER_CONTAINER_NAME}`)).toHaveLength(1); // only the first, plain start
  });
  it('a sandbox that never gets ready is stopped, not left half-built', async () => {
    const { sup, rt, noCerts } = setup({ sandbox: true });
    noCerts();
    expect((await sup.start()).ok).toBe(false);
    for (const n of ['midnite-runner-egress', 'midnite-runner-executor', RUNNER_CONTAINER_NAME]) expect(rt.states.get(n) ?? 'absent').toBe('absent');
  });
  it('stop after an app restart still stops what the last launch left running', async () => {
    const { sup, rt } = setup({ sandbox: true });
    for (const n of [RUNNER_CONTAINER_NAME, 'midnite-runner-executor', 'midnite-runner-egress']) await rt.rt.run({ name: n } as ContainerSpec);
    expect((await sup.stop()).ok).toBe(true);
    expect(rt.calls.filter((c) => c.startsWith('stop'))).toEqual([
      `stop ${RUNNER_CONTAINER_NAME}`,
      'stop midnite-runner-executor',
      'stop midnite-runner-egress',
    ]);
    expect(sup.status().state).toBe('stopped');
  });
  it('switching it on rebuilds a plain runner inside the sandbox', async () => {
    const { sup, rt, setSandbox } = setup();
    expect((await sup.start()).ok).toBe(true);
    setSandbox(true);
    expect((await sup.start()).ok).toBe(true);
    expect(rt.calls).toContain('run midnite-runner-executor');
    expect(rt.specs.at(-1)!.network).toBe('midnite-runner-sandbox');
  });
  it('stops the whole sandbox with the forge', async () => {
    const { sup, rt } = setup({ sandbox: true });
    await sup.start();
    expect((await sup.stop()).ok).toBe(true);
    expect(rt.calls.filter((c) => c.startsWith('stop'))).toEqual([
      `stop ${RUNNER_CONTAINER_NAME}`,
      'stop midnite-runner-executor',
      'stop midnite-runner-egress',
    ]);
  });
  it('refuses an invalid allowlist before starting anything', async () => {
    const { sup, rt } = setup({ sandbox: true, allowlist: ['bad host'] });
    expect((await sup.start()).ok).toBe(false);
    expect(rt.calls.some((c) => c.startsWith('run'))).toBe(false);
  });
  it('fails when the executor never writes its certificates (a stale one from the last start does not count)', async () => {
    const { sup, rt, noCerts } = setup({ sandbox: true });
    noCerts();
    expect((await sup.start()).ok).toBe(false);
    expect(rt.calls).not.toContain(`run ${RUNNER_CONTAINER_NAME}`);
  });
  it('reports the runners row from the forge', async () => {
    expect(await setup({ forge: { ...FORGE_RUNNING, state: 'stopped' } }).sup.row()).toEqual({ state: 'stopped' });
    expect(await setup().sup.row()).toEqual({ state: 'unregistered' });
    const r = { id: 1, name: 'midnite-local', online: true };
    expect(await setup({ runners: [r] }).sup.row()).toEqual({ state: 'online', count: 1, runners: [r] });
    const queued = setup({ runners: [r] });
    (queued.api as { queuedJobs?: () => Promise<unknown> }).queuedJobs = async () => ({ ok: true, value: 3 });
    expect(await queued.sup.row()).toEqual({ state: 'online', count: 1, runners: [r], queued: 3 });
    expect(await setup({ runners: [{ ...r, online: false }] }).sup.row()).toMatchObject({ state: 'offline', count: 1 });
    expect(await setup({ token: false }).sup.row()).toMatchObject({ state: 'error' });
  });
  it('removes the local runner: deletes it from the forge, stops the container, forgets the registration', async () => {
    const { sup, rt, api, files } = setup({ registered: true, runners: [{ id: 7, name: 'midnite-local', online: true }] });
    await rt.rt.run({ name: RUNNER_CONTAINER_NAME } as ContainerSpec); // a runner container left running by a previous launch
    expect(await sup.remove(7)).toEqual({ ok: true, value: undefined });
    expect(api.deleteRunner).toHaveBeenCalledWith(7);
    expect(rt.calls).toContain(`stop ${RUNNER_CONTAINER_NAME}`);
    expect(files.has('/runner/.runner')).toBe(false);
    expect(sup.status().state).toBe('stopped');
  });
});

describe('runner supervisor: run artefacts (Theme E)', () => {
  it('downloads into <artifacts>/<run>/ with the admin token and quarantines; no token is an envelope, not a throw', async () => {
    const root = await mkdtemp(join(tmpdir(), 'midnite-artifacts-'));
    try {
      const vault = fakeVault();
      const seen: string[] = [];
      const make = () =>
        createRunnerSupervisor({
          exec: async () => ({ ok: true, stdout: '', stderr: '', exitCode: 0 }),
          vault,
          forgeStatus: () => FORGE_RUNNING,
          root: '/runner',
          image,
          resolveArtifactsRoot: async () => root,
          artifactHttp: async (url, init) => {
            seen.push(`${url} ${init.headers['Authorization'] ?? '-'}`);
            if (url.endsWith('/runs/9/artifacts')) return { status: 200, json: async () => ({ artifacts: [{ id: 1, name: 'dist', size_in_bytes: 3 }] }) };
            if (url.endsWith('/artifacts/1/zip')) return { status: 200, json: async () => null, bytes: async () => new Uint8Array([1, 2, 3]) };
            return { status: 404, json: async () => null };
          },
          artifactQuarantine: { platform: 'linux', exec: async () => ({ code: 0 }), sha256File: async () => 'h', writeFile: (p, c) => writeFile(p, c), now: () => 0 },
        });
      expect(await make().downloadArtifacts('me', 'app', 9)).toMatchObject({ ok: false, message: 'The forge has no admin token yet.' });
      vault.entries.set(`forge-accounts:${forgeAccountKey(3939)}`, 'ADMIN');
      const r = await make().downloadArtifacts('me', 'app', 9);
      expect(r.ok).toBe(true);
      expect(seen[0]).toBe('http://127.0.0.1:3939/api/v1/repos/me/app/actions/runs/9/artifacts token ADMIN');
      expect([...(await readFile(join(root, '9', '1-dist.zip')))]).toEqual([1, 2, 3]);
      expect(JSON.parse(await readFile(join(root, '9', 'manifest.json'), 'utf8'))).toMatchObject({ run: '9', files: [{ name: '1-dist.zip', sha256: 'h', quarantined: false }] });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
