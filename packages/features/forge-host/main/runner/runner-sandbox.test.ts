import { describe, expect, it } from 'vitest';

import { isDigestReference, validateSpec, type ContainerSpec } from '../container/container-runtime';
import { FORGE_IMAGES, imageReference } from '../container/forge-images';
import { artifactQuarantineValue, artifactRunDir, quarantineRunArtifacts } from './artifact-quarantine';
import { SANDBOX_RUNNER_LABELS as RUNNER_LABELS, runnerRunSpec } from './runner-config';
import {
  egressPolicyAllows,
  egressPolicyEffective,
  egressPolicyNormalize,
  SANDBOX_DEFAULT_CAPS,
  SANDBOX_DEFAULT_EGRESS_ALLOWLIST,
  SANDBOX_NETWORK,
  sandboxCapsResolve,
  sandboxChoiceFromSettings,
  sandboxJobOptions,
  sandboxExecutorSpec,
  sandboxGuarantees,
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
  it('on with repo hosts: the default list plus every repo, normalised into squid.conf', () => {
    const choice = sandboxChoiceFromSettings({
      runnerSandbox: true,
      runnerEgress: [
        { repo: 'me/app', hosts: ['crates.io', '.static.crates.io'] },
        { repo: 'me/site', hosts: ['github.com'] },
      ],
    });
    expect(choice.enabled).toBe(true);
    const list = egressPolicyNormalize(choice.allowlist ?? []);
    expect(list.ok).toBe(true);
    const hosts = list.ok ? list.hosts : [];
    for (const h of SANDBOX_DEFAULT_EGRESS_ALLOWLIST) expect(hosts).toContain(h);
    expect(hosts).toContain('crates.io');
    expect(hosts).toContain('.static.crates.io');
    expect(hosts.filter((h) => h === 'github.com')).toHaveLength(1);
    const conf = sandboxSquidConfig({ allowlist: hosts, forgeHost: 'host.docker.internal', forgePort: 3939 });
    const acl = conf.split('\n').find((l) => l.startsWith('acl sandbox_allowed '));
    expect(acl).toBeDefined();
    expect(acl?.split(' ').slice(4)).toEqual(hosts);
  });
  it('no repo hosts: the effective list is the default list itself', () => {
    expect(egressPolicyEffective(undefined)).toBe(SANDBOX_DEFAULT_EGRESS_ALLOWLIST);
    expect(egressPolicyEffective([])).toBe(SANDBOX_DEFAULT_EGRESS_ALLOWLIST);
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
    expect(choice.allowlist).toContain('crates.io');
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
