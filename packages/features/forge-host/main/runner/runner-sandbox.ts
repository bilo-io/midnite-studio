import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';

import {
  FORGE_HOST_EGRESS_DEFAULT_HOSTS,
  FORGE_HOST_EGRESS_RUNNER_LABEL,
  FORGE_HOST_RUNNER_CAP_BOUNDS,
  FORGE_HOST_RUNNER_HARDENING_BOUNDS,
  forgeHostEgressHostValid,
  redactRecord,
  type ForgeHostRepoEgress,
  type ForgeHostRunnerCaps,
  type ForgeHostRunnerHardening,
  type ForgeHostRunnerSandboxStatus,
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
 *  - the disk cap is not enforced: `--storage-opt size=` needs overlay2 on xfs with `pquota` (or btrfs, zfs,
 *    devicemapper), and Colima's and Docker Desktop's VMs keep `/var/lib/docker` on ext4 (Docker Desktop's
 *    containerd image store refuses the option outright). Jobs also run inside the executor, whose own
 *    `/var/lib/docker` sits on that same ext4 disk. So a job can fill the executor's volume (the VM's disk), and
 *    the cap is reported as such;
 *  - Apple `container` cannot host the runner at all (no Docker API), so none of this applies there.
 *
 * Job hardening beyond that (item 1 of the theme), decided against forgejo-runner 13.2.2's own source, since none
 * of it can be tried here without a live runtime:
 *
 *  - **a read-only root filesystem is not achievable.** act copies every action's code into the job container with
 *    Docker's archive API, and its `CopyTarStream` / `copyDir` extract at `/` (`act/container/docker/run.go`).
 *    The daemon refuses an extraction outside a volume on a read-only root filesystem ("container rootfs is
 *    marked read-only", moby `daemon/archive_unix.go` `checkWritablePath`), so `--read-only` would fail every job
 *    that `uses:` an action, `actions/checkout` included. A workflow cannot ask for it either: `--read-only` is not
 *    among the job options forgejo-runner merges;
 *  - **a non-root job user is opt-in** ({@link SandboxHardening.jobUid}, off by default). act reads the job
 *    container's `id -u` and, for a non-root one, `chown`s the workspace to it as uid 0. That needs CAP_CHOWN,
 *    which `--cap-drop=ALL` removes, so the option adds that one capability back: only uid 0 holds it, and the
 *    job's own processes are not uid 0 and cannot become it (`no-new-privileges`). Off by default because the same
 *    options reach `services:` containers (postgres, say, starts as root and steps down), images without the uid
 *    have no home, and a workflow's own `container.options: --user` wins over it;
 *  - **a tmpfs workspace is opt-in** ({@link SandboxHardening.workspaceTmpfsMb}, off by default). A job's
 *    workspace is a per-job named volume at `/workspace/<owner>/<repo>` (plus one at `/var/run/act`), so a
 *    `--tmpfs` in the job options is shadowed by it. The tmpfs goes one level down instead: the executor's
 *    `/var/lib/docker/volumes`, where every job volume lives. The size is then a hard cap on the workspaces and the
 *    volumes vanish with the executor at each start. Off by default because the RAM is charged to the executor on
 *    top of the memory cap, and a checkout that fits on disk today would fail with "no space left" over the size.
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

/** Opt-in job hardening (see the module header): absent fields are off, which is the runner as it was. */
export type SandboxHardening = {
  /** Run jobs (and their services) as `uid:uid`. */
  jobUid?: number;
  /** Size of the tmpfs holding every job volume in the executor, in MB. */
  workspaceTmpfsMb?: number;
};

/** Where the executor's daemon keeps named volumes, and so every job's workspace. */
export const SANDBOX_EXECUTOR_VOLUMES = '/var/lib/docker/volumes';

/** The hardening a start uses: each field that is a whole number within its bounds; anything else is off. */
export function sandboxHardeningResolve(chosen: SandboxHardening | undefined): SandboxHardening {
  const out: SandboxHardening = {};
  for (const key of Object.keys(FORGE_HOST_RUNNER_HARDENING_BOUNDS) as (keyof SandboxHardening)[]) {
    const v = chosen?.[key];
    const b = FORGE_HOST_RUNNER_HARDENING_BOUNDS[key];
    if (typeof v === 'number' && Number.isInteger(v) && v >= b.min && v <= b.max) out[key] = v;
  }
  return out;
}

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
 * Per-repo egress (Theme E). Every job leaves the executor from one address, and the shared runner hands every job
 * the same environment, so the proxy cannot tell one repo's job from another's by anything it sees. What it can
 * check is a credential: a repo with its own hosts gets its own runner, registered on that repo alone (Forgejo
 * gives a repo-scoped runner that repo's jobs and no other), whose jobs carry that repo's proxy user and a secret
 * minted at each start. The proxy allows a user its own repo's hosts; a request with no credential (the shared
 * runner) gets the default list. Repo B's job never holds repo A's secret, so it never reaches A's hosts.
 */

/** The label only a repo's own runner serves: `runs-on: [ubuntu-latest, midnite-egress]` lands on it for sure. */
export const SANDBOX_EGRESS_LABEL = FORGE_HOST_EGRESS_RUNNER_LABEL;
/** Prefix of a repo runner's container and its Forgejo registration name. */
export const SANDBOX_REPO_RUNNER_PREFIX = 'midnite-runner-egress-';

/** A short, stable id for a repo: safe in a container name, a Squid ACL name and a proxy user. */
export function egressRepoId(repo: string): string {
  return createHash('sha256').update(repo).digest('hex').slice(0, 12);
}

/** One repo's grant: its proxy user, this start's secret and its own hosts (normalised). */
export type EgressRepoGrant = { repo: string; id: string; user: string; secret: string; hosts: string[] };

/**
 * The grants for every repo that has hosts of its own, each with a fresh secret. An invalid host fails the whole
 * list, as the shared list does. No repo with hosts: an empty list, and the sandbox is built exactly as before.
 */
export function egressRepoGrants(
  repos: readonly ForgeHostRepoEgress[] | undefined,
  mintSecret: () => string = () => randomBytes(24).toString('hex'),
): { ok: true; grants: EgressRepoGrant[] } | { ok: false; invalid: string } {
  // Two entries for one repo add up: one grant, both entries' hosts.
  const byRepo = new Map<string, string[]>();
  for (const entry of repos ?? []) byRepo.set(entry.repo, [...(byRepo.get(entry.repo) ?? []), ...entry.hosts]);
  const grants: EgressRepoGrant[] = [];
  for (const [repo, raw] of byRepo) {
    const hosts = egressPolicyNormalize(raw);
    if (!hosts.ok) return hosts;
    if (hosts.hosts.length === 0) continue;
    const id = egressRepoId(repo);
    grants.push({ repo, id, user: `egress-${id}`, secret: mintSecret(), hosts: hosts.hosts });
  }
  return { ok: true, grants };
}

/** The container (and registration) name of a repo's own runner. */
export const sandboxRepoRunnerName = (grant: Pick<EgressRepoGrant, 'id'>): string => `${SANDBOX_REPO_RUNNER_PREFIX}${grant.id}`;

/**
 * The proxy's decision for a job, the same rule squid.conf encodes: the default list for anyone, plus the hosts of
 * the repo whose credential the request carries. `user` is the proxy user the job's runner handed it (`null` for
 * the shared runner, which hands none).
 */
export function egressProxyDecision(
  host: string,
  user: string | null,
  policy: { allowlist: readonly string[]; grants: readonly Pick<EgressRepoGrant, 'user' | 'hosts'>[] },
): boolean {
  if (egressPolicyAllows(host, policy.allowlist)) return true;
  const grant = user === null ? undefined : policy.grants.find((g) => g.user === user);
  return grant !== undefined && egressPolicyAllows(host, grant.hosts);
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

/** The hardening the user turned on, as stored; `undefined` when none is. */
function hardeningFromSettings(hardening: ForgeHostRunnerHardening | undefined): SandboxHardening | undefined {
  if (!hardening) return undefined;
  const set = Object.fromEntries(Object.entries(hardening).filter(([, v]) => typeof v === 'number')) as SandboxHardening;
  return Object.keys(set).length > 0 ? set : undefined;
}

/**
 * What the supervisor is told at each start, from the settings file. Off, or on with no per-repo hosts, no caps
 * and no hardening: exactly `{ enabled }`, which is what Theme E part 1 passed, so the runner (and its defaults) is
 * unchanged.
 */
export function sandboxChoiceFromSettings(settings: Pick<ForgeHostSettings, 'runnerSandbox' | 'runnerEgress' | 'runnerCaps' | 'runnerHardening'>): {
  enabled: boolean;
  repos?: readonly ForgeHostRepoEgress[];
  caps?: Partial<SandboxCaps>;
  hardening?: SandboxHardening;
} {
  const enabled = settings.runnerSandbox === true;
  if (!enabled) return { enabled };
  const caps = capsFromSettings(settings.runnerCaps);
  const hardening = hardeningFromSettings(settings.runnerHardening);
  const repos = (settings.runnerEgress ?? []).filter((r) => r.hosts.length > 0);
  return { enabled, ...(repos.length > 0 ? { repos } : {}), ...(caps ? { caps } : {}), ...(hardening ? { hardening } : {}) };
}

/** Would the proxy let a request to `host` through? (The same rule Squid applies, for the UI and the test.) */
export function egressPolicyAllows(host: string, allowlist: readonly string[]): boolean {
  const h = host.trim().toLowerCase().replace(/\.$/, '');
  return allowlist.some((a) => (a.startsWith('.') ? h === a.slice(1) || h.endsWith(a) : h === a));
}

const proxyUrl = (credential?: { user: string; secret: string }): string =>
  credential ? `http://${credential.user}:${credential.secret}@${SANDBOX_PROXY_NAME}:${SANDBOX_PROXY_PORT}` : `http://${SANDBOX_PROXY_NAME}:${SANDBOX_PROXY_PORT}`;
/** Names reached directly on the internal network, never through the proxy. */
const noProxy = (runnerHost: string): string => `localhost,127.0.0.1,${SANDBOX_EXECUTOR_NAME},${runnerHost}`;

/**
 * The proxy variables, both spellings (curl reads only the lower-case `http_proxy`). With a credential (a repo's
 * own runner), the URL carries that repo's proxy user and secret; without one, exactly the shared URL. `runnerHost`
 * is the runner whose cache server its jobs reach directly (a repo runner serves its own, never the shared one).
 */
export function sandboxProxyEnv(credential?: { user: string; secret: string }, runnerHost: string = RUNNER_CONTAINER_NAME_SANDBOX): Record<string, string> {
  const url = proxyUrl(credential);
  const NO_PROXY = noProxy(runnerHost);
  return {
    HTTP_PROXY: url,
    HTTPS_PROXY: url,
    NO_PROXY,
    http_proxy: url,
    https_proxy: url,
    no_proxy: NO_PROXY,
  };
}

/** Where squid.conf finds the repo users' password file inside the proxy container. */
export const SANDBOX_PROXY_PASSWD = '/etc/squid/egress-passwd';

const MD5_CRYPT_ALPHABET = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * md5-crypt (`$1$salt$hash`), the scheme both glibc's `crypt()` and Squid's own `crypt_md5` read, so
 * `basic_ncsa_auth` accepts it on the pinned Ubuntu image. The secret it hashes is 24 random bytes minted at each
 * start, so the scheme's age costs nothing here; the file never leaves the runner root.
 */
export function md5Crypt(password: string, salt: string): string {
  const magic = '$1$';
  const pw = Buffer.from(password, 'utf8');
  const sl = Buffer.from(salt.slice(0, 8), 'utf8');
  const md5 = (...parts: Buffer[]): Buffer => {
    const h = createHash('md5');
    for (const p of parts) h.update(p);
    return h.digest();
  };
  const alt = md5(pw, sl, pw);
  const ctx = createHash('md5');
  ctx.update(pw);
  ctx.update(magic);
  ctx.update(sl);
  for (let left = pw.length; left > 0; left -= 16) ctx.update(alt.subarray(0, Math.min(16, left)));
  for (let i = pw.length; i > 0; i >>= 1) ctx.update(i & 1 ? Buffer.from([0]) : pw.subarray(0, 1));
  let final: Buffer = ctx.digest();
  for (let i = 0; i < 1000; i++) {
    const parts: Buffer[] = [i & 1 ? pw : final];
    if (i % 3) parts.push(sl);
    if (i % 7) parts.push(pw);
    parts.push(i & 1 ? final : pw);
    final = md5(...parts);
  }
  const to64 = (v: number, n: number): string => {
    let out = '';
    for (let k = 0; k < n; k++, v >>= 6) out += MD5_CRYPT_ALPHABET[v & 0x3f];
    return out;
  };
  const b = (i: number): number => final[i] as number;
  const hash =
    to64((b(0) << 16) | (b(6) << 8) | b(12), 4) +
    to64((b(1) << 16) | (b(7) << 8) | b(13), 4) +
    to64((b(2) << 16) | (b(8) << 8) | b(14), 4) +
    to64((b(3) << 16) | (b(9) << 8) | b(15), 4) +
    to64((b(4) << 16) | (b(10) << 8) | b(5), 4) +
    to64(b(11), 2);
  return `${magic}${sl.toString('utf8')}$${hash}`;
}

/** The proxy's password file: one `user:$1$…` line per repo grant. */
export function sandboxProxyPasswd(
  grants: readonly Pick<EgressRepoGrant, 'user' | 'secret'>[],
  mintSalt: () => string = () => Array.from(randomBytes(8), (x) => MD5_CRYPT_ALPHABET[x & 0x3f]).join(''),
): string {
  return grants.map((g) => `${g.user}:${md5Crypt(g.secret, mintSalt())}\n`).join('');
}

/** The Squid config: default deny, the allowlist, the forge on its own port, TLS only on 443, no cache. */
export function sandboxSquidConfig(options: {
  allowlist: readonly string[];
  forgeHost: string;
  forgePort: number;
  /** Per-repo hosts, each behind its repo's proxy user. Absent or empty: no auth lines at all, exactly as before. */
  repos?: readonly Pick<EgressRepoGrant, 'id' | 'user' | 'hosts'>[];
}): string {
  if (!HOST.test(options.forgeHost) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(options.forgeHost)) throw new Error(`invalid forge host: ${options.forgeHost}`);
  if (!Number.isInteger(options.forgePort) || options.forgePort <= 0 || options.forgePort > 65_535) throw new Error('invalid forge port');
  const repos = (options.repos ?? []).filter((r) => r.hosts.length > 0);
  for (const r of repos) if (!/^[a-f0-9]{12}$/.test(r.id) || r.user !== `egress-${r.id}`) throw new Error(`invalid egress grant: ${r.user}`);
  // `-n`: never reverse-resolve an IP-literal request, so a PTR record cannot make an arbitrary IP match the list.
  const lines = [
    '# Generated by Midnite Studio (Phase 119 Theme E) at each runner start; edits here are overwritten.',
    `http_port ${SANDBOX_PROXY_PORT}`,
    // Per-repo hosts: a repo's own runner hands its jobs that repo's proxy user; the shared runner hands none.
    ...(repos.length > 0
      ? [
          `auth_param basic program /usr/lib/squid/basic_ncsa_auth ${SANDBOX_PROXY_PASSWD}`,
          'auth_param basic children 4',
          'auth_param basic realm midnite-runner-egress',
        ]
      : []),
    'acl sandbox_src src 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16',
    `acl sandbox_forge dstdomain -n ${options.forgeHost}`,
    `acl sandbox_forge_port port ${options.forgePort}`,
    'acl sandbox_web_port port 80 443',
    'acl sandbox_tls_port port 443',
    'acl CONNECT method CONNECT',
    ...(options.allowlist.length > 0 ? [`acl sandbox_allowed dstdomain -n ${options.allowlist.join(' ')}`] : []),
    ...repos.flatMap((r) => [`acl egress_user_${r.id} proxy_auth ${r.user}`, `acl egress_hosts_${r.id} dstdomain -n ${r.hosts.join(' ')}`]),
    'http_access deny !sandbox_src',
    // Squid resolves an allowed name and connects to what it gets: a name that resolves to a private, loopback or
    // link-local address (the Mac, the runtime VM, the LAN) is refused whatever the list holds. The forge is above.
    'acl sandbox_private dst 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 127.0.0.0/8 169.254.0.0/16 100.64.0.0/10 ::1 fc00::/7 fe80::/10',
    'http_access allow sandbox_forge sandbox_forge_port',
    'http_access deny sandbox_private',
    'http_access deny !sandbox_web_port',
    'http_access deny CONNECT !sandbox_tls_port',
    ...(options.allowlist.length > 0 ? ['http_access allow sandbox_allowed'] : []),
    // Host first, user last: a request for a repo's host with no credential gets a 407 and retries with one; a
    // credential for another repo fails this line and falls through to `deny all`.
    ...repos.map((r) => `http_access allow egress_hosts_${r.id} egress_user_${r.id}`),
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
 * in swap, so a "4 GB" job could hold 8. With a job user (opt-in), `--user` and CAP_CHOWN back for act's own
 * uid-0 `chown` of the workspace (see the module header); without one, exactly the flags it always had.
 */
export function sandboxJobOptions(caps: SandboxCaps, hardening: SandboxHardening = {}): string {
  const { jobUid } = sandboxHardeningResolve(hardening);
  return [
    `--cpus=${caps.cpus}`,
    `--memory=${caps.memoryMb}m`,
    `--memory-swap=${caps.memoryMb}m`,
    `--pids-limit=${caps.pids}`,
    '--cap-drop=ALL',
    ...(jobUid === undefined ? [] : ['--cap-add=CHOWN', `--user=${jobUid}:${jobUid}`]),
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
export function sandboxRunnerConfig(
  caps: SandboxCaps,
  labels: readonly string[],
  credential?: Pick<EgressRepoGrant, 'id' | 'user' | 'secret'>,
  hardening: SandboxHardening = {},
): string {
  // A repo runner's jobs use that runner's own cache server, so one repo's cache is never another's.
  const runnerHost = credential ? sandboxRepoRunnerName(credential) : RUNNER_CONTAINER_NAME_SANDBOX;
  const env = sandboxProxyEnv(credential, runnerHost);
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
    `  options: ${yamlString(sandboxJobOptions(caps, hardening))}`,
    '  valid_volumes: []',
    '  docker_host: "-"',
    '  force_pull: false',
    // The cache server is reached directly on the internal network (the runner is in NO_PROXY), never through the proxy.
    'cache:',
    '  enabled: true',
    `  host: ${yamlString(runnerHost)}`,
    '',
  ].join('\n');
}

export const sandboxCertsDir = (runnerRoot: string): string => join(runnerRoot, 'executor-certs');
export const sandboxClientCertFile = (runnerRoot: string): string => join(sandboxCertsDir(runnerRoot), 'client', 'cert.pem');
export const sandboxSquidConfigFile = (runnerRoot: string): string => join(runnerRoot, 'egress', 'squid.conf');
export const sandboxProxyPasswdFile = (runnerRoot: string): string => join(runnerRoot, 'egress', 'passwd');
/** The repo runners the last start ran, so a stop (or a later start) finds one whose repo has since been removed. */
export const sandboxRepoRunnersFile = (runnerRoot: string): string => join(runnerRoot, 'egress', 'repo-runners.json');
/** The fingerprint of the sandbox that is up, written once a start has finished (Theme E). */
export const sandboxFingerprintFile = (runnerRoot: string): string => join(runnerRoot, 'egress', 'applied.sha256');
/** A repo runner's own data folder: its `.runner` registration and its `config.yaml`. */
export const sandboxRepoRunnerRoot = (runnerRoot: string, grant: Pick<EgressRepoGrant, 'id'>): string => join(runnerRoot, 'repos', grant.id);
export const sandboxRunnerConfigFile = (runnerRoot: string): string => join(runnerRoot, SANDBOX_RUNNER_CONFIG);

/** The proxy: default bridge at start (its way out), then connected to the internal network by the supervisor. */
export function sandboxProxySpec(options: { image: string; runnerRoot: string; withPasswd?: boolean }): ContainerSpec {
  return {
    name: SANDBOX_PROXY_NAME,
    image: options.image,
    ports: [],
    mounts: [
      { hostPath: sandboxSquidConfigFile(options.runnerRoot), containerPath: '/etc/squid/squid.conf', readOnly: true },
      ...(options.withPasswd ? [{ hostPath: sandboxProxyPasswdFile(options.runnerRoot), containerPath: SANDBOX_PROXY_PASSWD, readOnly: true }] : []),
    ],
    env: {},
    memory: '256m',
    pidsLimit: 256,
    noNewPrivileges: true,
  };
}

/**
 * The executor: dind on the internal network only, serving its API on TLS with client certificates written to a
 * folder only the runner mounts. Its own CPU and memory are capped a little above one job's, so the caps hold
 * for everything a job starts inside it, `services:` included. With a tmpfs workspace (opt-in), its volume store
 * is that tmpfs (`exec`, so a job can run what it builds there), and its memory cap grows by the tmpfs size,
 * because tmpfs pages are charged to it.
 */
export function sandboxExecutorSpec(options: { image: string; runnerRoot: string; caps: SandboxCaps; hardening?: SandboxHardening }): ContainerSpec {
  const { workspaceTmpfsMb } = sandboxHardeningResolve(options.hardening);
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
    memory: `${options.caps.memoryMb + 512 + (workspaceTmpfsMb ?? 0)}m`,
    ...(workspaceTmpfsMb === undefined ? {} : { tmpfs: [{ path: SANDBOX_EXECUTOR_VOLUMES, sizeMb: workspaceTmpfsMb, exec: true }] }),
    // The executor is the hard ceiling even if a workflow's container.options widens a job's own flags: no swap here either.
    noSwap: true,
    pidsLimit: options.caps.pids * 2,
    // A nested daemon cannot run unprivileged; this is the one privileged container, and it runs no job directly.
    privileged: true,
  };
}

export type SandboxGuarantee = ForgeHostRunnerSandboxStatus['guarantees'][number];

/** What holds on a given runtime, for the log at each start, the dashboard and the docs. */
export function sandboxGuarantees(kind: ContainerRuntimeKind, chosen: SandboxHardening = {}): SandboxGuarantee[] {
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
      note: "the executor caps CPU, memory and processes for everything a job starts; per-job flags and the wall-clock are set too, and a workflow's container.options can lower the memory flag but not raise it or touch the others (forgejo-runner 13.2.2 merges a fixed list of job options)",
    },
    { id: 'disk', status: 'not-enforceable', note: 'no per-container disk quota on a macOS runtime VM (ext4; --storage-opt size= needs xfs with pquota)' },
    { id: 'executor', status: 'advisory', note: 'the executor is privileged: a job escape reaches the runtime VM' },
    ...sandboxHardeningGuarantees(chosen),
  ];
}

/** Item 1's job hardening: the two opt-ins as set, and the read-only root filesystem, which act's copies rule out. */
function sandboxHardeningGuarantees(chosen: SandboxHardening): SandboxGuarantee[] {
  const { jobUid, workspaceTmpfsMb } = sandboxHardeningResolve(chosen);
  return [
    jobUid === undefined
      ? { id: 'job-user', status: 'off', note: "jobs run as the image's user (root on the pinned images); opt-in, off by default because services and images that expect root break" }
      : {
          id: 'job-user',
          status: 'advisory',
          note: `jobs and services run as ${jobUid}:${jobUid} with CAP_CHOWN for act's workspace chown; a workflow's container.options --user overrides it; untested live`,
        },
    workspaceTmpfsMb === undefined
      ? { id: 'workspace-tmpfs', status: 'off', note: 'workspaces are volumes on the executor disk; opt-in, off by default because it costs RAM on top of the memory cap' }
      : {
          id: 'workspace-tmpfs',
          status: 'advisory',
          note: `every job volume lives in a ${workspaceTmpfsMb} MB tmpfs in the executor, wiped at each start; a workspace over it fails with no space left; untested live`,
        },
    {
      id: 'read-only-rootfs',
      status: 'not-enforceable',
      note: "forgejo-runner copies action code into each job by extracting at /, which Docker refuses on a read-only root filesystem",
    },
  ];
}

/** Every runner log line goes through `redactRecord` before it is stored or shown (tokens, home paths, URL credentials). */
export function sandboxRedactLog(text: string, homeDir?: string): string {
  return redactRecord({ text }, homeDir).text;
}
