import { join } from 'node:path';

import {
  FORGE_HOST_EGRESS_DEFAULT_HOSTS,
  FORGE_HOST_RUNNER_CAP_BOUNDS,
  forgeHostEgressHostValid,
  redactRecord,
  type ForgeHostRepoEgress,
  type ForgeHostRunnerCaps,
  type ForgeHostSettings,
} from '@midnite/studio-shared';

import type { ContainerSpec } from '../container/container-runtime';
import { RUNNER_CONTAINER_NAME_SANDBOX } from './runner-names';
import type { ContainerRuntimeKind } from '../container/runtime-detect';

/**
 * The runner's sandbox (Phase 119 Theme E): what a workflow job is allowed to touch, as data. Every spec and
 * config file the runner supervisor starts is built here, so the sandbox test (`runner-sandbox.test.ts`) reads
 * the whole boundary from one module.
 *
 * Shape on Docker / Colima — three containers, one internal network with no route off the runtime's VM:
 *
 *  - **the egress proxy** (Squid, pinned) — the only container with a second leg on the default bridge. Every
 *    job request leaves through it, and its config denies any host not on the allowlist;
 *  - **the executor** (Docker-in-Docker, pinned) — a dedicated daemon on the internal network that the runner
 *    dials over mutual TLS. Job containers live inside it, so the host runtime's socket is mounted nowhere;
 *  - **the runner** (Forgejo's, pinned) — on the internal network only, reaching the forge through the proxy.
 *
 * What this does NOT give, stated plainly (and in `docs/MIDNITE_GIT.md`):
 *
 *  - the executor runs `--privileged` (a nested daemon needs it). Job containers are not privileged, but a job
 *    that breaks out of its container into the executor holds root on the runtime's VM;
 *  - egress is enforced at the network (internal network + proxy), not by convention, but Docker Desktop is
 *    marked "advisory" until it is tested live (phase decision 7). DNS lookups use Docker's embedded resolver,
 *    which stops forwarding for internal networks from Docker Engine 26: on an older engine a job can still
 *    leak data through DNS queries;
 *  - the disk cap is not enforced: Docker on a macOS VM has no per-container quota, so a job can fill the
 *    executor's volume (the VM's disk), and the cap is reported as such;
 *  - Apple `container` cannot host the runner at all (no Docker API), so none of this applies there.
 */

export const SANDBOX_NETWORK = 'midnite-runner-sandbox';
export const SANDBOX_PROXY_NAME = 'midnite-runner-egress';
export const SANDBOX_EXECUTOR_NAME = 'midnite-runner-executor';
export const SANDBOX_PROXY_PORT = 3128;
/** dind's TLS port: the executor serves its API only with a client certificate the runner alone holds. */
export const SANDBOX_EXECUTOR_PORT = 2376;
/** Where dind writes its CA, server and client certificates (`DOCKER_TLS_CERTDIR`). */
export const SANDBOX_EXECUTOR_CERTS = '/certs';
/** The runner's config file, generated into its data folder and passed to `forgejo-runner daemon --config`. */
export const SANDBOX_RUNNER_CONFIG = 'config.yaml';

export type SandboxCaps = {
  /** CPU cores per job. */
  cpus: number;
  memoryMb: number;
  /** Wall-clock per job; the runner kills a job over it and writes the reason to its log. */
  timeoutMinutes: number;
  /** Processes per job container: a fork bomb stops here. */
  pids: number;
  /** Jobs at once (the queue cap): one by default, so the caps above are the whole machine budget for CI. */
  capacity: number;
  /** Intended disk cap per workspace, in MB. Recorded, NOT enforced (see the module header). */
  diskMb: number;
};

export const SANDBOX_DEFAULT_CAPS: SandboxCaps = {
  cpus: 2,
  memoryMb: 4096,
  timeoutMinutes: 60,
  pids: 4096,
  capacity: 1,
  diskMb: 20_480,
};

/**
 * The default egress allowlist: package registries, GitHub (for `uses:` actions and clones), Forgejo's action
 * mirror, and Docker Hub (the executor pulls job images through the same proxy). The local forge is always
 * allowed on its own port and is not listed here. A leading `.` allows a domain and every subdomain (Squid's
 * `dstdomain` form).
 */
export const SANDBOX_DEFAULT_EGRESS_ALLOWLIST: readonly string[] = FORGE_HOST_EGRESS_DEFAULT_HOSTS;

const HOST = /^\.?(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * Lower-cases, validates and de-duplicates an allowlist. An entry already covered by a `.domain` entry is
 * dropped (Squid refuses a config that lists both). Returns the hosts, or the first invalid entry.
 */
export function egressPolicyNormalize(hosts: readonly string[]): { ok: true; hosts: string[] } | { ok: false; invalid: string } {
  const out = new Set<string>();
  for (const raw of hosts) {
    const host = raw.trim().toLowerCase();
    if (host === '') continue;
    if (!forgeHostEgressHostValid(host)) return { ok: false, invalid: raw };
    out.add(host);
  }
  const suffixes = [...out].filter((h) => h.startsWith('.'));
  const kept = [...out].filter((h) => !suffixes.some((s) => s !== h && (h === s.slice(1) || h.endsWith(s))));
  return { ok: true, hosts: kept.sort() };
}

/**
 * The list the proxy enforces: the default list plus every repo's own hosts (Theme E). The proxy sees every job
 * as the executor's one address, so it cannot apply one repo's list to that repo alone; the union is the honest
 * shape until each repo gets its own proxy. No repo entries: exactly the default list.
 */
export function egressPolicyEffective(repos: readonly ForgeHostRepoEgress[] | undefined): readonly string[] {
  const extra = (repos ?? []).flatMap((r) => r.hosts);
  return extra.length === 0 ? SANDBOX_DEFAULT_EGRESS_ALLOWLIST : [...SANDBOX_DEFAULT_EGRESS_ALLOWLIST, ...extra];
}

/**
 * The caps a start uses: the defaults, with each settable cap the user chose that is a whole number within its
 * bounds. Anything else (absent, out of range, not an integer) falls back to the default, so a hand-edited
 * settings file can never hand the runner `--cpus=0` or `timeout: NaNm`.
 */
export function sandboxCapsResolve(chosen: Partial<SandboxCaps> | undefined): SandboxCaps {
  const caps: SandboxCaps = { ...SANDBOX_DEFAULT_CAPS };
  // `pids` is not a setting; it is bounded here for callers (and tests) that pass it directly.
  const bounds: Record<keyof SandboxCaps, { min: number; max: number }> = { ...FORGE_HOST_RUNNER_CAP_BOUNDS, pids: { min: 64, max: 65_536 } };
  for (const key of Object.keys(bounds) as (keyof SandboxCaps)[]) {
    const v = chosen?.[key];
    const b = bounds[key];
    if (typeof v === 'number' && Number.isInteger(v) && v >= b.min && v <= b.max) caps[key] = v;
  }
  return caps;
}

/** The caps the user set, as stored; `undefined` when none is set. */
function capsFromSettings(caps: ForgeHostRunnerCaps | undefined): Partial<SandboxCaps> | undefined {
  if (!caps) return undefined;
  const set = Object.fromEntries(Object.entries(caps).filter(([, v]) => typeof v === 'number')) as Partial<SandboxCaps>;
  return Object.keys(set).length > 0 ? set : undefined;
}

/**
 * What the supervisor is told at each start, from the settings file. Off, or on with no per-repo hosts and no
 * caps: exactly `{ enabled }`, which is what Theme E part 1 passed, so the runner (and its defaults) is unchanged.
 */
export function sandboxChoiceFromSettings(settings: Pick<ForgeHostSettings, 'runnerSandbox' | 'runnerEgress' | 'runnerCaps'>): {
  enabled: boolean;
  allowlist?: readonly string[];
  caps?: Partial<SandboxCaps>;
} {
  const enabled = settings.runnerSandbox === true;
  if (!enabled) return { enabled };
  const caps = capsFromSettings(settings.runnerCaps);
  return {
    enabled,
    ...((settings.runnerEgress ?? []).some((r) => r.hosts.length > 0) ? { allowlist: egressPolicyEffective(settings.runnerEgress) } : {}),
    ...(caps ? { caps } : {}),
  };
}

/** Would the proxy let a request to `host` through? (The same rule Squid applies, for the UI and the test.) */
export function egressPolicyAllows(host: string, allowlist: readonly string[]): boolean {
  const h = host.trim().toLowerCase().replace(/\.$/, '');
  return allowlist.some((a) => (a.startsWith('.') ? h === a.slice(1) || h.endsWith(a) : h === a));
}

const proxyUrl = `http://${SANDBOX_PROXY_NAME}:${SANDBOX_PROXY_PORT}`;
/** Names reached directly on the internal network, never through the proxy. */
const NO_PROXY = `localhost,127.0.0.1,${SANDBOX_EXECUTOR_NAME},${RUNNER_CONTAINER_NAME_SANDBOX}`;

/** The proxy variables, both spellings (curl reads only the lower-case `http_proxy`). */
export function sandboxProxyEnv(): Record<string, string> {
  return {
    HTTP_PROXY: proxyUrl,
    HTTPS_PROXY: proxyUrl,
    NO_PROXY,
    http_proxy: proxyUrl,
    https_proxy: proxyUrl,
    no_proxy: NO_PROXY,
  };
}

/** The Squid config: default deny, the allowlist, the forge on its own port, TLS only on 443, no cache. */
export function sandboxSquidConfig(options: { allowlist: readonly string[]; forgeHost: string; forgePort: number }): string {
  if (!HOST.test(options.forgeHost) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(options.forgeHost)) throw new Error(`invalid forge host: ${options.forgeHost}`);
  if (!Number.isInteger(options.forgePort) || options.forgePort <= 0 || options.forgePort > 65_535) throw new Error('invalid forge port');
  // `-n`: never reverse-resolve an IP-literal request, so a PTR record cannot make an arbitrary IP match the list.
  const lines = [
    '# Generated by Midnite Studio (Phase 119 Theme E) at each runner start; edits here are overwritten.',
    `http_port ${SANDBOX_PROXY_PORT}`,
    'acl sandbox_src src 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16',
    `acl sandbox_forge dstdomain -n ${options.forgeHost}`,
    `acl sandbox_forge_port port ${options.forgePort}`,
    'acl sandbox_web_port port 80 443',
    'acl sandbox_tls_port port 443',
    'acl CONNECT method CONNECT',
    ...(options.allowlist.length > 0 ? [`acl sandbox_allowed dstdomain -n ${options.allowlist.join(' ')}`] : []),
    'http_access deny !sandbox_src',
    // Squid resolves an allowed name and connects to what it gets: a name that resolves to a private, loopback or
    // link-local address (the Mac, the runtime VM, the LAN) is refused whatever the list holds. The forge is above.
    'acl sandbox_private dst 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 127.0.0.0/8 169.254.0.0/16 100.64.0.0/10 ::1 fc00::/7 fe80::/10',
    'http_access allow sandbox_forge sandbox_forge_port',
    'http_access deny sandbox_private',
    'http_access deny !sandbox_web_port',
    'http_access deny CONNECT !sandbox_tls_port',
    ...(options.allowlist.length > 0 ? ['http_access allow sandbox_allowed'] : []),
    'http_access deny all',
    'cache deny all',
    // The access log names every denied host (TCP_DENIED/403 <host>), which is where "fails with the host named" is read.
    'access_log stdio:/dev/stdout',
    'cache_log stdio:/dev/stderr',
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * The options string every job container is created with: the caps, every capability dropped, no escalation.
 * `--memory-swap` equal to `--memory` means no swap on top: Docker's default lets a job use its memory cap again
 * in swap, so a "4 GB" job could hold 8.
 */
export function sandboxJobOptions(caps: SandboxCaps): string {
  return [
    `--cpus=${caps.cpus}`,
    `--memory=${caps.memoryMb}m`,
    `--memory-swap=${caps.memoryMb}m`,
    `--pids-limit=${caps.pids}`,
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
  ].join(' ');
}

const yamlString = (s: string): string => JSON.stringify(s);

/**
 * forgejo-runner's `config.yaml`. The job-facing half of the sandbox: job containers on the executor's own
 * network namespace (whose only way out is the proxy), no volumes, not privileged, no runtime socket
 * (`docker_host: "-"`), the caps, and no credential of any kind — the per-job token Forgejo mints is the only
 * one a job sees.
 */
export function sandboxRunnerConfig(caps: SandboxCaps, labels: readonly string[]): string {
  const env = sandboxProxyEnv();
  return [
    '# Generated by Midnite Studio (Phase 119 Theme E) at each runner start; edits here are overwritten.',
    'log:',
    '  level: info',
    'runner:',
    '  file: .runner',
    `  capacity: ${caps.capacity}`,
    `  timeout: ${caps.timeoutMinutes}m`,
    '  insecure: false',
    // Set here, the labels win over the ones in `.runner`, so a runner registered before Theme E gets the pinned images too.
    '  labels:',
    ...labels.map((l) => `    - ${yamlString(l)}`),
    '  envs:',
    ...Object.keys(env)
      .sort()
      .map((k) => `    ${k}: ${yamlString(env[k] as string)}`),
    'container:',
    // "host" is the executor's network namespace, not the Mac's: the executor sits on the internal network.
    '  network: host',
    '  privileged: false',
    `  options: ${yamlString(sandboxJobOptions(caps))}`,
    '  valid_volumes: []',
    '  docker_host: "-"',
    '  force_pull: false',
    // The cache server is reached directly on the internal network (the runner is in NO_PROXY), never through the proxy.
    'cache:',
    '  enabled: true',
    `  host: ${yamlString(RUNNER_CONTAINER_NAME_SANDBOX)}`,
    '',
  ].join('\n');
}

export const sandboxCertsDir = (runnerRoot: string): string => join(runnerRoot, 'executor-certs');
export const sandboxClientCertFile = (runnerRoot: string): string => join(sandboxCertsDir(runnerRoot), 'client', 'cert.pem');
export const sandboxSquidConfigFile = (runnerRoot: string): string => join(runnerRoot, 'egress', 'squid.conf');
export const sandboxRunnerConfigFile = (runnerRoot: string): string => join(runnerRoot, SANDBOX_RUNNER_CONFIG);

/** The proxy: default bridge at start (its way out), then connected to the internal network by the supervisor. */
export function sandboxProxySpec(options: { image: string; runnerRoot: string }): ContainerSpec {
  return {
    name: SANDBOX_PROXY_NAME,
    image: options.image,
    ports: [],
    mounts: [{ hostPath: sandboxSquidConfigFile(options.runnerRoot), containerPath: '/etc/squid/squid.conf', readOnly: true }],
    env: {},
    memory: '256m',
    pidsLimit: 256,
    noNewPrivileges: true,
  };
}

/**
 * The executor: dind on the internal network only, serving its API on TLS with client certificates written to a
 * folder only the runner mounts. Its own CPU and memory are capped a little above one job's, so the caps hold
 * for everything a job starts inside it, `services:` included.
 */
export function sandboxExecutorSpec(options: { image: string; runnerRoot: string; caps: SandboxCaps }): ContainerSpec {
  return {
    name: SANDBOX_EXECUTOR_NAME,
    image: options.image,
    ports: [],
    mounts: [{ hostPath: sandboxCertsDir(options.runnerRoot), containerPath: SANDBOX_EXECUTOR_CERTS }],
    env: {
      DOCKER_TLS_CERTDIR: SANDBOX_EXECUTOR_CERTS,
      // The server certificate must name the host the runner dials, not the container's random hostname.
      DOCKER_TLS_SAN: `DNS:${SANDBOX_EXECUTOR_NAME}`,
      ...sandboxProxyEnv(),
    },
    network: SANDBOX_NETWORK,
    cpus: options.caps.cpus,
    memory: `${options.caps.memoryMb + 512}m`,
    // The executor is the hard ceiling even if a workflow's container.options widens a job's own flags: no swap here either.
    noSwap: true,
    pidsLimit: options.caps.pids * 2,
    // A nested daemon cannot run unprivileged; this is the one privileged container, and it runs no job directly.
    privileged: true,
  };
}

export type SandboxGuaranteeStatus = 'enforced' | 'advisory' | 'not-enforceable';
export type SandboxGuarantee = { id: string; status: SandboxGuaranteeStatus; note: string };

/** What holds on a given runtime, for the log at each start and the docs. */
export function sandboxGuarantees(kind: ContainerRuntimeKind): SandboxGuarantee[] {
  if (kind === 'apple-container')
    return [{ id: 'runner', status: 'not-enforceable', note: 'Apple container has no Docker API; the runner does not run here.' }];
  const egress: SandboxGuarantee =
    kind === 'colima'
      ? { id: 'egress', status: 'enforced', note: 'internal network + allowlist proxy' }
      : { id: 'egress', status: 'advisory', note: 'internal network + allowlist proxy; untested on Docker Desktop' };
  return [
    { id: 'no-runtime-socket', status: 'enforced', note: 'jobs run in a dedicated executor; no socket is mounted into the runner or a job' },
    { id: 'no-host-mounts', status: 'enforced', note: 'jobs get no volumes (valid_volumes: [])' },
    egress,
    {
      id: 'caps',
      status: 'enforced',
      note: 'the executor caps CPU, memory and processes for everything a job starts; per-job flags and the wall-clock are set too, but a workflow container.options may override the per-job flags (untested)',
    },
    { id: 'disk', status: 'not-enforceable', note: 'no per-container disk quota on a macOS runtime VM' },
    { id: 'executor', status: 'advisory', note: 'the executor is privileged: a job escape reaches the runtime VM' },
  ];
}

/** Every runner log line goes through `redactRecord` before it is stored or shown (tokens, home paths, URL credentials). */
export function sandboxRedactLog(text: string, homeDir?: string): string {
  return redactRecord({ text }, homeDir).text;
}
