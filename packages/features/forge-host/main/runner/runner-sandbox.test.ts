import { describe, expect, it } from 'vitest';

import { isDigestReference, validateSpec, type ContainerSpec } from '../container/container-runtime';
import { FORGE_IMAGES, imageReference } from '../container/forge-images';
import { artifactQuarantineValue, artifactRunDir, quarantineRunArtifacts } from './artifact-quarantine';
import { SANDBOX_RUNNER_LABELS as RUNNER_LABELS, runnerRunSpec, sandboxRepoRunnerLabels } from './runner-config';
import {
  egressPolicyAllows,
  egressPolicyNormalize,
  egressProxyDecision,
  egressRepoGrants,
  egressRepoId,
  md5Crypt,
  SANDBOX_EGRESS_LABEL,
  SANDBOX_PROXY_PASSWD,
  sandboxProxyEnv,
  sandboxProxyPasswd,
  sandboxRepoRunnerName,
  sandboxRepoRunnerRoot,
  type EgressRepoGrant,
  SANDBOX_DEFAULT_CAPS,
  SANDBOX_DEFAULT_EGRESS_ALLOWLIST,
  SANDBOX_NETWORK,
  sandboxCapsResolve,
  sandboxChoiceFromSettings,
  sandboxJobOptions,
  sandboxExecutorSpec,
  sandboxGuarantees,
  sandboxHardeningResolve,
  SANDBOX_EXECUTOR_VOLUMES,
  sandboxProxySpec,
  sandboxRedactLog,
  sandboxRunnerConfig,
  sandboxSquidConfig,
} from './runner-sandbox';

/**
 * The sandbox test (Phase 119 Theme E acceptance, automatable half): reads the specs and config the runner
 * supervisor emits and asserts the boundary. No container is started; the live half (a job curling an unlisted
 * host, a 1-minute cap killing `sleep 120`) needs a runtime and is checked by hand.
 */

const root = '/Users/me/Midnite/Git/forge/runner';
const runnerImage = imageReference(FORGE_IMAGES.runner);
const runner = runnerRunSpec({ image: runnerImage, root, forgeUrl: 'http://host.docker.internal:3939/', registrationToken: 'tok', sandboxed: true });
const executor = sandboxExecutorSpec({ image: imageReference(FORGE_IMAGES.executor), runnerRoot: root, caps: SANDBOX_DEFAULT_CAPS });
const proxy = sandboxProxySpec({ image: imageReference(FORGE_IMAGES.egressProxy), runnerRoot: root });
const all: ContainerSpec[] = [runner, executor, proxy];
const config = sandboxRunnerConfig(SANDBOX_DEFAULT_CAPS, RUNNER_LABELS);

describe('sandbox: the emitted run specs', () => {
  it('every spec is valid and digest-pinned, and publishes no port', () => {
    for (const spec of all) {
      expect(validateSpec(spec)).toBeNull();
      expect(isDigestReference(spec.image)).toBe(true);
      expect(spec.ports).toEqual([]);
    }
  });
  it('mounts no runtime socket anywhere', () => {
    for (const spec of all) {
      for (const m of spec.mounts) expect(m.hostPath + m.containerPath).not.toMatch(/docker\.sock|\.sock$/);
      expect(spec.env['DOCKER_HOST'] ?? '').not.toMatch(/^unix:/);
    }
  });
  it('mounts nothing beyond the runner folder, and only read-only into the proxy', () => {
    for (const spec of all) for (const m of spec.mounts) expect(m.hostPath.startsWith(root) || m.containerPath === '/etc/midnite-ca/ca.pem').toBe(true);
    expect(proxy.mounts.every((m) => m.readOnly)).toBe(true);
    expect(runner.mounts.find((m) => m.containerPath === '/certs/client')?.readOnly).toBe(true);
  });
  it('puts the runner and executor on the internal network; only the executor is privileged', () => {
    expect(runner.network).toBe(SANDBOX_NETWORK);
    expect(executor.network).toBe(SANDBOX_NETWORK);
    expect(proxy.network).toBeUndefined(); // the default bridge: the one way out, joined to the internal network after start
    expect(runner.privileged).toBeUndefined();
    expect(proxy.privileged).toBeUndefined();
    expect(executor.privileged).toBe(true);
  });
  it('the runner reaches the executor over TLS, and everything else through the proxy', () => {
    expect(runner.env['DOCKER_HOST']).toBe('tcp://midnite-runner-executor:2376');
    expect(runner.env['DOCKER_TLS_VERIFY']).toBe('1');
    for (const spec of [runner, executor]) {
      expect(spec.env['HTTPS_PROXY']).toBe('http://midnite-runner-egress:3128');
      expect(spec.env['https_proxy']).toBe('http://midnite-runner-egress:3128');
    }
  });
  it('caps the executor at one job’s CPU and a little over its memory', () => {
    expect(executor.cpus).toBe(2);
    expect(executor.memory).toBe('4608m');
  });
  it('pins every job image by digest', () => {
    for (const label of RUNNER_LABELS) expect(label).toMatch(/^ubuntu-[\w.]+:docker:\/\/[a-z0-9./-]+@sha256:[a-f0-9]{64}$/);
  });
});

describe('sandbox: the runner config.yaml', () => {
  it('gives jobs no socket, no volumes, no privilege, and the caps', () => {
    expect(config).toContain('  docker_host: "-"');
    expect(config).toContain('  valid_volumes: []');
    expect(config).toContain('  privileged: false');
    expect(config).toContain('  timeout: 60m');
    expect(config).toContain('  capacity: 1');
    expect(config).toContain('--cpus=2 --memory=4096m --memory-swap=4096m --pids-limit=4096 --cap-drop=ALL --security-opt=no-new-privileges');
  });
  it('sets the pinned labels in the config, so they win over an older registration', () => {
    for (const label of RUNNER_LABELS) expect(config).toContain(`    - "${label}"`);
  });
  it('hands jobs the proxy and no credential', () => {
    expect(config).toContain('    HTTPS_PROXY: "http://midnite-runner-egress:3128"');
    expect(config).not.toMatch(/TOKEN|SECRET|PASSWORD|KEY/i);
  });
  it('honours other caps', () => {
    expect(sandboxRunnerConfig({ ...SANDBOX_DEFAULT_CAPS, timeoutMinutes: 1, cpus: 1 }, RUNNER_LABELS)).toMatch(/timeout: 1m[\s\S]*--cpus=1 /);
  });
});

describe('sandbox: egress policy', () => {
  it('default-denies, allows the list and the forge on its port only', () => {
    const conf = sandboxSquidConfig({ allowlist: ['registry.npmjs.org', '.pypi.org'], forgeHost: 'host.docker.internal', forgePort: 3939 });
    const access = conf.split('\n').filter((l) => l.startsWith('http_access'));
    expect(access.at(-1)).toBe('http_access deny all');
    expect(access).toContain('http_access allow sandbox_forge sandbox_forge_port');
    expect(access).toContain('http_access deny CONNECT !sandbox_tls_port');
    expect(conf).toContain('acl sandbox_allowed dstdomain -n registry.npmjs.org .pypi.org');
    expect(conf).toContain('acl sandbox_forge dstdomain -n host.docker.internal');
    expect(conf).toContain('acl sandbox_forge_port port 3939');
    // A listed name that resolves inside the Mac, the VM or the LAN is refused; only the forge rule comes before it.
    const at = (l: string) => access.indexOf(l);
    expect(at('http_access deny sandbox_private')).toBe(at('http_access allow sandbox_forge sandbox_forge_port') + 1);
    expect(at('http_access deny sandbox_private')).toBeLessThan(at('http_access allow sandbox_allowed'));
    expect(conf).toMatch(/^acl sandbox_private dst 10\.0\.0\.0\/8 .*127\.0\.0\.0\/8 169\.254\.0\.0\/16/m);
  });
  it('refuses a forge host or port that could inject config', () => {
    expect(() => sandboxSquidConfig({ allowlist: [], forgeHost: 'x\nhttp_access allow all', forgePort: 3939 })).toThrow();
    expect(() => sandboxSquidConfig({ allowlist: [], forgeHost: 'host.docker.internal', forgePort: 0 })).toThrow();
  });
  it('an empty allowlist still parses and denies everything but the forge', () => {
    const conf = sandboxSquidConfig({ allowlist: [], forgeHost: 'host.docker.internal', forgePort: 3939 });
    expect(conf).not.toContain('sandbox_allowed');
    expect(conf).toContain('http_access deny all');
  });
  it('normalises the list and refuses an injected host', () => {
    expect(egressPolicyNormalize([' GitHub.com ', '.example.org', 'www.example.org', 'example.org'])).toEqual({
      ok: true,
      hosts: ['.example.org', 'github.com'],
    });
    expect(egressPolicyNormalize(['evil.com\nhttp_access allow all']).ok).toBe(false);
    expect(egressPolicyNormalize(['all']).ok).toBe(false);
    expect(egressPolicyNormalize(SANDBOX_DEFAULT_EGRESS_ALLOWLIST).ok).toBe(true);
  });
  it('matches hosts the way Squid does', () => {
    expect(egressPolicyAllows('registry.npmjs.org', SANDBOX_DEFAULT_EGRESS_ALLOWLIST)).toBe(true);
    expect(egressPolicyAllows('evil.example', SANDBOX_DEFAULT_EGRESS_ALLOWLIST)).toBe(false);
    expect(egressPolicyAllows('a.b.example.org', ['.example.org'])).toBe(true);
    expect(egressPolicyAllows('notexample.org', ['.example.org'])).toBe(false);
  });
});

describe('sandbox: guarantees, logs, artefacts', () => {
  it('states what holds per runtime', () => {
    const egress = (k: Parameters<typeof sandboxGuarantees>[0]) => sandboxGuarantees(k).find((g) => g.id === 'egress')?.status;
    expect(egress('colima')).toBe('enforced');
    expect(egress('docker')).toBe('advisory');
    expect(sandboxGuarantees('apple-container')[0]?.status).toBe('not-enforceable');
    expect(sandboxGuarantees('colima').find((g) => g.id === 'disk')?.status).toBe('not-enforceable');
  });
  it('redacts runner log lines', () => {
    const line = sandboxRedactLog('cloning https://user:ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/o/r', '/Users/me');
    expect(line).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
  });
  it('quarantines artefacts with a SHA-256 manifest', async () => {
    const calls: string[][] = [];
    const written = new Map<string, string>();
    const r = await quarantineRunArtifacts(
      { dir: '/a/42', run: '42', files: ['b.tgz', 'a.txt'] },
      {
        platform: 'darwin',
        exec: async (file, args) => (calls.push([file, ...args]), { code: 0 }),
        sha256File: async (p) => `sha-${p}`,
        writeFile: async (p, c) => void written.set(p, c),
        now: () => 1_700_000_000_000,
      },
    );
    expect(r.ok && r.manifest.files.map((f) => f.name)).toEqual(['a.txt', 'b.tgz']);
    expect(calls.every((c) => c[0] === '/usr/bin/xattr' && c[2] === 'com.apple.quarantine')).toBe(true);
    expect(JSON.parse(written.get('/a/42/manifest.json') ?? '{}').files[0]).toEqual({ name: 'a.txt', sha256: 'sha-/a/42/a.txt', quarantined: true });
    expect(artifactQuarantineValue(1_700_000_000_000, 'U')).toBe('0083;6553f100;Midnite Git;U');
  });
  it('refuses unsafe run ids and file names', async () => {
    expect(artifactRunDir('/a', '../x')).toBeNull();
    expect(artifactRunDir('/a', '42')).toBe('/a/42');
    const deps = { platform: 'darwin', exec: async () => ({ code: 0 }), sha256File: async () => '', writeFile: async () => undefined, now: () => 0 };
    expect((await quarantineRunArtifacts({ dir: '/a/1', run: '1', files: ['../etc'] }, deps)).ok).toBe(false);
    expect((await quarantineRunArtifacts({ dir: '/a/1', run: '1', files: ['manifest.json'] }, deps)).ok).toBe(false);
  });
});

describe('sandbox: per-repo egress allowlist', () => {
  it('off, or on with no repo hosts, tells the supervisor exactly what part 1 did', () => {
    expect(sandboxChoiceFromSettings({})).toEqual({ enabled: false });
    expect(sandboxChoiceFromSettings({ runnerSandbox: false, runnerEgress: [{ repo: 'me/app', hosts: ['example.org'] }] })).toEqual({ enabled: false });
    expect(sandboxChoiceFromSettings({ runnerSandbox: true })).toEqual({ enabled: true });
    expect(sandboxChoiceFromSettings({ runnerSandbox: true, runnerEgress: [{ repo: 'me/app', hosts: [] }] })).toEqual({ enabled: true });
  });
  it('on with repo hosts: hands the supervisor those repos, not a merged list', () => {
    const choice = sandboxChoiceFromSettings({
      runnerSandbox: true,
      runnerEgress: [
        { repo: 'me/app', hosts: ['crates.io', '.static.crates.io'] },
        { repo: 'me/empty', hosts: [] },
      ],
    });
    expect(choice).toEqual({ enabled: true, repos: [{ repo: 'me/app', hosts: ['crates.io', '.static.crates.io'] }] });
  });
  it('refuses IP literals and wildcards at normalisation too', () => {
    for (const bad of ['host.docker.internal', '.nip.io', '.github.io', '10.0.0.1', '.1.2.3.4', '*.example.org', 'example.org:443', 'http://example.org', 'exa mple.org', 'localhost'])
      expect(egressPolicyNormalize([bad]).ok).toBe(false);
  });
});

describe('sandbox: caps from settings', () => {
  it('the defaults are 2 cores, 4 GB, 60 minutes, one job at a time', () => {
    expect(sandboxCapsResolve(undefined)).toEqual(SANDBOX_DEFAULT_CAPS);
    expect(SANDBOX_DEFAULT_CAPS).toMatchObject({ cpus: 2, memoryMb: 4096, timeoutMinutes: 60, capacity: 1 });
  });
  it('off, or on with no caps set, tells the supervisor exactly what it did before', () => {
    expect(sandboxChoiceFromSettings({ runnerSandbox: false, runnerCaps: { timeoutMinutes: 1 } })).toEqual({ enabled: false });
    expect(sandboxChoiceFromSettings({ runnerSandbox: true, runnerCaps: {} })).toEqual({ enabled: true });
  });
  it('on with caps: they reach the emitted config.yaml and job options (a 1-minute cap for the sleep-120 check)', () => {
    const choice = sandboxChoiceFromSettings({ runnerSandbox: true, runnerCaps: { timeoutMinutes: 1, cpus: 4, memoryMb: 8192, capacity: 2 } });
    expect(choice).toEqual({ enabled: true, caps: { timeoutMinutes: 1, cpus: 4, memoryMb: 8192, capacity: 2 } });
    const caps = sandboxCapsResolve(choice.caps);
    const yaml = sandboxRunnerConfig(caps, RUNNER_LABELS);
    expect(yaml).toContain('  timeout: 1m');
    expect(yaml).toContain('  capacity: 2');
    expect(yaml).toContain('--cpus=4 --memory=8192m --memory-swap=8192m ');
    const exec = sandboxExecutorSpec({ image: imageReference(FORGE_IMAGES.executor), runnerRoot: root, caps });
    expect(exec.cpus).toBe(4);
    expect(exec.memory).toBe('8704m');
    expect(exec.noSwap).toBe(true);
  });
  it('keeps caps and per-repo hosts together', () => {
    const choice = sandboxChoiceFromSettings({ runnerSandbox: true, runnerEgress: [{ repo: 'me/app', hosts: ['crates.io'] }], runnerCaps: { diskMb: 4096 } });
    expect(choice.caps).toEqual({ diskMb: 4096 });
    expect(choice.repos).toEqual([{ repo: 'me/app', hosts: ['crates.io'] }]);
  });
  it('falls back to the default for any cap that is not a whole number in bounds', () => {
    const bad = { cpus: 0, memoryMb: 1.5, timeoutMinutes: Number.NaN, capacity: 99, diskMb: -1, pids: 10 } as Partial<typeof SANDBOX_DEFAULT_CAPS>;
    expect(sandboxCapsResolve(bad)).toEqual(SANDBOX_DEFAULT_CAPS);
    expect(sandboxCapsResolve({ pids: 512 }).pids).toBe(512);
  });
});

describe('sandbox: the job boundary, as emitted', () => {
  it('no job option mounts, adds env, joins a network, publishes a port or widens privilege', () => {
    for (const caps of [SANDBOX_DEFAULT_CAPS, sandboxCapsResolve({ cpus: 16, memoryMb: 65_536, timeoutMinutes: 360, capacity: 8 })]) {
      const opts = sandboxJobOptions(caps).split(' ');
      for (const o of opts) expect(o).toMatch(/^--(cpus|memory|memory-swap|pids-limit|cap-drop|security-opt)=/);
      expect(opts).toContain('--cap-drop=ALL');
      expect(opts).toContain('--security-opt=no-new-privileges');
    }
  });
  it('the registration token reaches the runner only, never the config jobs read', () => {
    expect(runner.env['RUNNER_REGISTRATION_TOKEN']).toBe('tok');
    expect(config).not.toContain('tok"');
    const envBlock = config.slice(config.indexOf('  envs:'), config.indexOf('container:'));
    expect(Object.keys(Object.fromEntries(envBlock.split('\n').slice(1).filter(Boolean).map((l) => [l.trim().split(':')[0], 1])))).toEqual([
      'HTTPS_PROXY',
      'HTTP_PROXY',
      'NO_PROXY',
      'http_proxy',
      'https_proxy',
      'no_proxy',
    ]);
  });
});

/**
 * Evaluates the emitted squid.conf the way Squid does for the parts it uses: `dstdomain -n` and `proxy_auth` ACLs,
 * and `http_access` lines read top to bottom, first full match wins. The request is a CONNECT to `host:443` from
 * a job (a private source address) to a public address; `user` is the proxy user the job's env carries.
 */
function squidAllows(conf: string, host: string, user: string | null): boolean {
  const acls = new Map<string, (h: string, u: string | null) => boolean>([
    ['sandbox_src', () => true],
    ['sandbox_private', () => false],
    ['sandbox_web_port', () => true],
    ['sandbox_tls_port', () => true],
    ['sandbox_forge_port', () => false],
    ['CONNECT', () => true],
    ['all', () => true],
  ]);
  for (const line of conf.split('\n')) {
    const p = line.split(' ');
    if (p[0] !== 'acl') continue;
    const name = p[1] as string;
    if (p[2] === 'dstdomain') {
      const hosts = p.slice(4);
      acls.set(name, (h) => egressPolicyAllows(h, hosts));
    } else if (p[2] === 'proxy_auth') {
      const allowed = p.slice(3);
      acls.set(name, (_h, u) => u !== null && allowed.includes(u));
    }
  }
  for (const line of conf.split('\n')) {
    const p = line.split(' ');
    if (p[0] !== 'http_access') continue;
    const matches = p.slice(2).every((term) => {
      const neg = term.startsWith('!');
      const fn = acls.get(neg ? term.slice(1) : term);
      if (!fn) throw new Error(`unknown acl ${term}`);
      return fn(host, user) !== neg;
    });
    if (matches) return p[1] === 'allow';
  }
  return false;
}

describe('sandbox: egress per repo (repo A is refused repo B\'s host)', () => {
  const secrets = ['a'.repeat(48), 'b'.repeat(48)];
  const minted = egressRepoGrants(
    [
      { repo: 'acme/app', hosts: ['crates.io'] },
      { repo: 'acme/site', hosts: ['.pages.example.org', 'CDN.example.net'] },
    ],
    () => secrets.shift() as string,
  );
  if (!minted.ok) throw new Error('grants');
  const [a, b] = minted.grants as [EgressRepoGrant, EgressRepoGrant];
  const conf = sandboxSquidConfig({ allowlist: SANDBOX_DEFAULT_EGRESS_ALLOWLIST, forgeHost: 'host.docker.internal', forgePort: 3939, repos: [a, b] });
  const policy = { allowlist: SANDBOX_DEFAULT_EGRESS_ALLOWLIST, grants: [a, b] };

  it('mints one stable user per repo, normalising its hosts', () => {
    expect(a).toMatchObject({ repo: 'acme/app', id: egressRepoId('acme/app'), user: `egress-${egressRepoId('acme/app')}`, hosts: ['crates.io'] });
    expect(b.hosts).toEqual(['.pages.example.org', 'cdn.example.net']);
    expect(a.id).toMatch(/^[a-f0-9]{12}$/);
    expect(a.id).not.toBe(b.id);
    expect(a.secret).not.toBe(b.secret);
    expect(egressRepoGrants([{ repo: 'acme/app', hosts: ['evil\nhttp_access allow all'] }]).ok).toBe(false);
    expect(egressRepoGrants([{ repo: 'acme/app', hosts: [] }])).toEqual({ ok: true, grants: [] });
    expect(egressRepoGrants(undefined)).toEqual({ ok: true, grants: [] });
    const merged = egressRepoGrants([{ repo: 'acme/app', hosts: ['crates.io'] }, { repo: 'acme/app', hosts: ['pkg.go.dev'] }], () => 's');
    expect(merged.ok && merged.grants.map((g) => g.hosts)).toEqual([['crates.io', 'pkg.go.dev']]);
  });

  it('the proxy decision: each repo gets the defaults plus its own hosts, and nothing of the other repo', () => {
    for (const decide of [(h: string, u: string | null) => egressProxyDecision(h, u, policy), (h: string, u: string | null) => squidAllows(conf, h, u)]) {
      // Repo A: its own host, never B's.
      expect(decide('crates.io', a.user)).toBe(true);
      expect(decide('cdn.example.net', a.user)).toBe(false);
      expect(decide('docs.pages.example.org', a.user)).toBe(false);
      // Repo B: its own hosts, never A's.
      expect(decide('docs.pages.example.org', b.user)).toBe(true);
      expect(decide('cdn.example.net', b.user)).toBe(true);
      expect(decide('crates.io', b.user)).toBe(false);
      // The shared runner (no credential): the defaults only.
      expect(decide('registry.npmjs.org', null)).toBe(true);
      expect(decide('crates.io', null)).toBe(false);
      expect(decide('cdn.example.net', null)).toBe(false);
      // Everyone keeps the defaults; an unknown user gets nothing extra.
      expect(decide('registry.npmjs.org', a.user)).toBe(true);
      expect(decide('crates.io', 'egress-000000000000')).toBe(false);
      expect(decide('evil.example', a.user)).toBe(false);
    }
  });

  it('squid.conf: basic auth from the mounted passwd file, each host list behind its own user', () => {
    const lines = conf.split('\n');
    expect(lines).toContain(`auth_param basic program /usr/lib/squid/basic_ncsa_auth ${SANDBOX_PROXY_PASSWD}`);
    expect(lines).toContain(`acl egress_user_${a.id} proxy_auth ${a.user}`);
    expect(lines).toContain(`acl egress_hosts_${a.id} dstdomain -n crates.io`);
    expect(lines).toContain(`http_access allow egress_hosts_${a.id} egress_user_${a.id}`);
    // The per-repo lines come after the defaults and before the final deny.
    const at = (l: string) => lines.indexOf(l);
    expect(at('http_access allow sandbox_allowed')).toBeLessThan(at(`http_access allow egress_hosts_${a.id} egress_user_${a.id}`));
    expect(at(`http_access allow egress_hosts_${b.id} egress_user_${b.id}`)).toBeLessThan(at('http_access deny all'));
    // No secret is ever written into squid.conf.
    expect(conf).not.toContain(a.secret);
    expect(() => sandboxSquidConfig({ allowlist: [], forgeHost: 'host.docker.internal', forgePort: 3939, repos: [{ ...a, user: 'all' }] })).toThrow();
  });

  it('no repo hosts: squid.conf, the proxy spec and the shared env are exactly what they were', () => {
    const base = { allowlist: SANDBOX_DEFAULT_EGRESS_ALLOWLIST, forgeHost: 'host.docker.internal', forgePort: 3939 };
    expect(sandboxSquidConfig({ ...base, repos: [] })).toBe(sandboxSquidConfig(base));
    expect(sandboxSquidConfig(base)).not.toContain('auth_param');
    expect(sandboxSquidConfig(base)).not.toContain('proxy_auth');
    expect(proxy.mounts).toHaveLength(1);
    expect(sandboxProxyEnv()['HTTPS_PROXY']).toBe('http://midnite-runner-egress:3128');
  });

  it('the passwd file holds an md5-crypt line per repo and no secret in the clear', () => {
    const passwd = sandboxProxyPasswd([a, b], () => 'saltsalt');
    expect(passwd).toBe(`${a.user}:${md5Crypt(a.secret, 'saltsalt')}\n${b.user}:${md5Crypt(b.secret, 'saltsalt')}\n`);
    expect(passwd).not.toContain(a.secret);
    const withPasswd = sandboxProxySpec({ image: imageReference(FORGE_IMAGES.egressProxy), runnerRoot: root, withPasswd: true });
    expect(withPasswd.mounts).toContainEqual({ hostPath: `${root}/egress/passwd`, containerPath: SANDBOX_PROXY_PASSWD, readOnly: true });
    expect(validateSpec(withPasswd)).toBeNull();
  });

  it('md5Crypt matches openssl passwd -1', () => {
    expect(md5Crypt('secret-pass-0123', 'abcdefgh')).toBe('$1$abcdefgh$DdbqwVwyQqg45ICCupQsh.');
    expect(md5Crypt('p', 'Xy')).toBe('$1$Xy$JcJnX07XsYTlttzNfnfJw/');
  });

  it("repo A's runner: hands its jobs A's credential only, registers under its own name, serves the egress label", () => {
    const yamlA = sandboxRunnerConfig(SANDBOX_DEFAULT_CAPS, sandboxRepoRunnerLabels(), a);
    expect(yamlA).toContain(`    HTTPS_PROXY: "http://${a.user}:${a.secret}@midnite-runner-egress:3128"`);
    expect(yamlA).not.toContain(b.secret);
    expect(yamlA).not.toContain(b.user);
    expect(yamlA).toContain(`    - "${SANDBOX_EGRESS_LABEL}:docker://catthehacker/ubuntu@sha256:`);
    // Its jobs use its own cache server, reached directly, so no repo shares another's cache.
    expect(yamlA).toContain(`  host: "midnite-runner-egress-${a.id}"`);
    expect(yamlA).toContain(`    NO_PROXY: "localhost,127.0.0.1,midnite-runner-executor,midnite-runner-egress-${a.id}"`);
    expect(config).toContain('  host: "midnite-forgejo-runner"');
    // The shared runner's jobs carry no credential at all.
    expect(config).not.toContain('egress-');
    expect(config).not.toContain(SANDBOX_EGRESS_LABEL);

    const name = sandboxRepoRunnerName(a);
    const spec = runnerRunSpec({
      image: runnerImage,
      root: sandboxRepoRunnerRoot(root, a),
      forgeUrl: 'http://host.docker.internal:3939/',
      registrationToken: 'repo-tok',
      sandboxed: true,
      repoRunner: { containerName: name, runnerName: name, labels: sandboxRepoRunnerLabels(), certsRoot: root },
    });
    expect(validateSpec(spec)).toBeNull();
    expect(spec.name).toBe(`midnite-runner-egress-${a.id}`);
    expect(spec.env['RUNNER_NAME']).toBe(name);
    expect(spec.env['NO_PROXY']).toBe(`localhost,127.0.0.1,midnite-runner-executor,${name}`);
    expect(spec.env['RUNNER_LABELS']?.split(',')).toContain(sandboxRepoRunnerLabels().at(-1));
    // The runner process itself goes out uncredentialed; only its jobs (config.yaml envs) carry the secret.
    expect(JSON.stringify(spec)).not.toContain(a.secret);
    expect(spec.mounts).toEqual([
      { hostPath: `${root}/repos/${a.id}`, containerPath: '/data' },
      { hostPath: `${root}/executor-certs/client`, containerPath: '/certs/client', readOnly: true },
    ]);
    expect(spec.network).toBe(SANDBOX_NETWORK);
  });
});

describe('sandbox: job hardening (item 1: non-root user, tmpfs workspace, read-only root filesystem)', () => {
  const executorImage = imageReference(FORGE_IMAGES.executor);
  it('off by default: the job options, config.yaml and executor are byte-for-byte what they were', () => {
    expect(sandboxChoiceFromSettings({ runnerSandbox: true, runnerHardening: {} })).toEqual({ enabled: true });
    expect(sandboxChoiceFromSettings({ runnerSandbox: false, runnerHardening: { jobUid: 1001 } })).toEqual({ enabled: false });
    expect(sandboxJobOptions(SANDBOX_DEFAULT_CAPS, {})).toBe(sandboxJobOptions(SANDBOX_DEFAULT_CAPS));
    expect(sandboxJobOptions(SANDBOX_DEFAULT_CAPS)).not.toMatch(/--user|--cap-add|--read-only|--tmpfs/);
    expect(sandboxRunnerConfig(SANDBOX_DEFAULT_CAPS, RUNNER_LABELS, undefined, {})).toBe(config);
    expect(sandboxExecutorSpec({ image: executorImage, runnerRoot: root, caps: SANDBOX_DEFAULT_CAPS, hardening: {} })).toEqual(executor);
    expect(executor.tmpfs).toBeUndefined();
  });
  it('a job user: --user uid:uid and CHOWN back for act, every other capability still dropped, no escalation', () => {
    const choice = sandboxChoiceFromSettings({ runnerSandbox: true, runnerHardening: { jobUid: 1001 } });
    expect(choice).toEqual({ enabled: true, hardening: { jobUid: 1001 } });
    const opts = sandboxJobOptions(SANDBOX_DEFAULT_CAPS, choice.hardening).split(' ');
    expect(opts).toContain('--user=1001:1001');
    expect(opts).toContain('--cap-drop=ALL');
    expect(opts).toContain('--security-opt=no-new-privileges');
    expect(opts.filter((o) => o.startsWith('--cap-add'))).toEqual(['--cap-add=CHOWN']);
    expect(opts.some((o) => /privileged|--volume|-v=|--network|--publish|--env/.test(o))).toBe(false);
    expect(sandboxRunnerConfig(SANDBOX_DEFAULT_CAPS, RUNNER_LABELS, undefined, choice.hardening)).toContain('--cap-add=CHOWN --user=1001:1001 --security-opt=no-new-privileges');
  });
  it("a repo runner's jobs get the same job user as the shared runner's", () => {
    const grant = { id: 'abcdefabcdef', user: 'egress-abcdefabcdef', secret: 's3cret' };
    expect(sandboxRunnerConfig(SANDBOX_DEFAULT_CAPS, RUNNER_LABELS, grant, { jobUid: 2000 })).toContain('--user=2000:2000');
  });
  it('a tmpfs workspace: the executor volume store is an exec tmpfs of that size, and its memory grows by it', () => {
    const choice = sandboxChoiceFromSettings({ runnerSandbox: true, runnerHardening: { workspaceTmpfsMb: 8192 } });
    const spec = sandboxExecutorSpec({ image: executorImage, runnerRoot: root, caps: SANDBOX_DEFAULT_CAPS, ...(choice.hardening ? { hardening: choice.hardening } : {}) });
    expect(spec.tmpfs).toEqual([{ path: SANDBOX_EXECUTOR_VOLUMES, sizeMb: 8192, exec: true }]);
    expect(SANDBOX_EXECUTOR_VOLUMES).toBe('/var/lib/docker/volumes');
    expect(spec.memory).toBe(`${4096 + 512 + 8192}m`);
    expect(spec.noSwap).toBe(true);
    expect(validateSpec(spec)).toBeNull();
    // The jobs themselves are unchanged: the tmpfs is under their volumes, not a flag on them.
    expect(sandboxJobOptions(SANDBOX_DEFAULT_CAPS, choice.hardening)).toBe(sandboxJobOptions(SANDBOX_DEFAULT_CAPS));
  });
  it('drops any hardening value that is not a whole number in bounds, so it stays off', () => {
    expect(sandboxHardeningResolve({ jobUid: 0, workspaceTmpfsMb: 100 })).toEqual({});
    expect(sandboxHardeningResolve({ jobUid: 1.5, workspaceTmpfsMb: Number.NaN })).toEqual({});
    expect(sandboxHardeningResolve({ jobUid: 65_535, workspaceTmpfsMb: 70_000 })).toEqual({});
    expect(sandboxJobOptions(SANDBOX_DEFAULT_CAPS, { jobUid: 0 })).not.toContain('--user');
    expect(sandboxHardeningResolve({ jobUid: 1001, workspaceTmpfsMb: 512 })).toEqual({ jobUid: 1001, workspaceTmpfsMb: 512 });
  });
  it('reports each honestly: off by default, advisory when on, read-only root filesystem not enforceable', () => {
    const status = (h?: Parameters<typeof sandboxGuarantees>[1]) => Object.fromEntries(sandboxGuarantees('colima', h).map((g) => [g.id, g.status]));
    expect(status()).toMatchObject({ 'job-user': 'off', 'workspace-tmpfs': 'off', 'read-only-rootfs': 'not-enforceable' });
    expect(status({ jobUid: 1001, workspaceTmpfsMb: 4096 })).toMatchObject({ 'job-user': 'advisory', 'workspace-tmpfs': 'advisory', 'read-only-rootfs': 'not-enforceable' });
    for (const kind of ['colima', 'docker'] as const) {
      const opts = sandboxJobOptions(SANDBOX_DEFAULT_CAPS, { jobUid: 1001, workspaceTmpfsMb: 4096 });
      expect(opts).not.toContain('--read-only');
      expect(sandboxGuarantees(kind).find((g) => g.id === 'read-only-rootfs')?.note).toMatch(/extracting at \//);
    }
  });
});
