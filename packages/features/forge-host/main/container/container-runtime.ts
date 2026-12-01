import { failure, ok, type GitOpResult } from '@midnite/studio-shared';

import { failureText, succeeded, type ContainerExec, type ContainerExecResult } from './exec-port';
import type { ContainerRuntimeKind } from './runtime-detect';

/**
 * One structural port over a container runtime (Phase 119 Theme B), with two thin implementations:
 * Apple's `container` CLI, and the Docker CLI (which Colima and Docker share). Every call goes through
 * the injected {@link ContainerExec}; nothing here spawns a process itself.
 *
 * The spec is narrow on purpose. A published port is always bound to `127.0.0.1` — the type admits
 * no other address — and an image must be a digest reference, so the runtime verifies the content
 * it pulls against the pin rather than trusting a mutable tag.
 */

/** `registry/repo@sha256:<64 hex>` — the only image reference the port accepts. */
const DIGEST_REF = /^[a-z0-9.-]+(?::\d+)?\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/;

export function isDigestReference(ref: string): boolean {
  return DIGEST_REF.test(ref);
}

export type PortBinding = { host: '127.0.0.1'; hostPort: number; containerPort: number };
/**
 * A publish on another interface (Phase 119 Theme K). The default stays {@link PortBinding}: it is only ever
 * accepted when the spec also carries a matching {@link ContainerExposure} grant, so nothing reaches a LAN
 * address by accident.
 */
export type ExposedPortBinding = { host: string; hostPort: number; containerPort: number; exposed: true };
/** The explicit, typed permission for a spec to publish on non-loopback addresses: exactly these, nothing else. */
export type ContainerExposure = { bindHosts: readonly string[] };
export type VolumeMount = { hostPath: string; containerPath: string };

export type ContainerSpec = {
  name: string;
  /** A digest reference ({@link isDigestReference}). */
  image: string;
  ports: readonly (PortBinding | ExposedPortBinding)[];
  /** Absent (the default): every port must be a loopback {@link PortBinding}. */
  exposure?: ContainerExposure;
  mounts: readonly VolumeMount[];
  /**
   * Passed to the CLI as `-e NAME` with the value in the CLI's own environment, so a secret is never
   * in an argument vector. Both CLIs inherit a bare name from their environment.
   */
  env: Readonly<Record<string, string>>;
  /** Replaces the image's default command (after the image name). Never carries a secret: use `env`. */
  command?: readonly string[];
};

export type ContainerState = 'running' | 'stopped' | 'absent';

export interface ContainerRuntime {
  readonly kind: ContainerRuntimeKind;
  pull(image: string): Promise<GitOpResult>;
  /** Detached, removed when it stops (`--rm`): the container is disposable, its data is the mount. */
  run(spec: ContainerSpec): Promise<GitOpResult>;
  stop(name: string): Promise<GitOpResult>;
  /** Removes a leftover container; absent is success. */
  remove(name: string): Promise<GitOpResult>;
  state(name: string): Promise<ContainerState>;
  /** The last `tail` lines of output, or '' when unreadable. */
  logs(name: string, tail: number): Promise<string>;
  exec(name: string, args: readonly string[]): Promise<ContainerExecResult>;
}

/** A pull of a few hundred MB on a slow link. */
const PULL_TIMEOUT_MS = 15 * 60_000;
/** `run` returns once the container is created; `stop` waits out the container's own grace period. */
const LIFECYCLE_TIMEOUT_MS = 2 * 60_000;

const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Everything a malformed spec could smuggle into an argument vector, refused before any spawn. */
export function validateSpec(spec: ContainerSpec): string | null {
  if (!NAME.test(spec.name)) return `invalid container name: ${spec.name}`;
  if (!isDigestReference(spec.image)) return `image must be pinned by digest: ${spec.image}`;
  for (const p of spec.ports) {
    if (p.host !== '127.0.0.1') {
      if (!('exposed' in p) || p.exposed !== true || !spec.exposure?.bindHosts.includes(p.host)) return 'ports must bind to 127.0.0.1';
      if (!isExposableAddress(p.host)) return `cannot publish on ${p.host}`;
    }
    if (!validPort(p.hostPort) || !validPort(p.containerPort)) return 'invalid port';
  }
  for (const m of spec.mounts) {
    if (!m.hostPath.startsWith('/') || !m.containerPath.startsWith('/')) return 'mount paths must be absolute';
    if (m.hostPath.includes(':') || m.containerPath.includes(':') || m.hostPath.includes(','))
      return 'mount paths may not contain ":" or ","';
  }
  if (spec.command?.some((c) => c === '' || c.includes('\0'))) return 'invalid command';
  for (const key of Object.keys(spec.env)) if (!ENV_NAME.test(key)) return `invalid environment name: ${key}`;
  return null;
}

/** A specific, routable IPv4 address: never a wildcard, loopback or link-local one. */
export function isExposableAddress(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const parts = m.slice(1);
  const [a = 0, b = 0] = parts.map(Number);
  if (parts.some((x) => Number(x) > 255 || (x.length > 1 && x.startsWith('0')))) return false;
  return !(a === 0 || a === 127 || a >= 224 || (a === 169 && b === 254));
}

const validPort = (n: number): boolean => Number.isInteger(n) && n > 0 && n < 65_536;

function result(r: ContainerExecResult, what: string): GitOpResult {
  return succeeded(r) ? ok() : failure(`${what} failed: ${failureText(r)}`, r.ok ? r.stderr : undefined);
}

/** The flags both CLIs read the same way: `--name`, `-p host:port:port`, `-v host:ctr`, `-e NAME`. */
function runArgs(spec: ContainerSpec): string[] {
  const args = ['--detach', '--rm', '--name', spec.name];
  for (const p of spec.ports) args.push('--publish', `${p.host}:${p.hostPort}:${p.containerPort}`);
  for (const m of spec.mounts) args.push('--volume', `${m.hostPath}:${m.containerPath}`);
  for (const key of Object.keys(spec.env).sort()) args.push('--env', key);
  args.push(spec.image, ...(spec.command ?? []));
  return args;
}

/** Docker CLI — Docker itself, and Colima (which runs a Docker daemon in its VM). */
export function createDockerCliRuntime(
  exec: ContainerExec,
  kind: Extract<ContainerRuntimeKind, 'docker' | 'colima'> = 'docker',
): ContainerRuntime {
  const runtime: ContainerRuntime = {
    kind,
    async pull(image) {
      if (!isDigestReference(image)) return failure(`image must be pinned by digest: ${image}`);
      return result(await exec('docker', ['pull', image], { timeoutMs: PULL_TIMEOUT_MS }), 'pull');
    },
    async run(spec) {
      const invalid = validateSpec(spec);
      if (invalid) return failure(invalid);
      return result(
        await exec('docker', ['run', ...runArgs(spec)], { env: spec.env, timeoutMs: LIFECYCLE_TIMEOUT_MS }),
        'run',
      );
    },
    async stop(name) {
      return result(await exec('docker', ['stop', name], { timeoutMs: LIFECYCLE_TIMEOUT_MS }), 'stop');
    },
    async remove(name) {
      if ((await runtime.state(name)) === 'absent') return ok();
      return result(await exec('docker', ['rm', '--force', name], { timeoutMs: LIFECYCLE_TIMEOUT_MS }), 'remove');
    },
    async state(name) {
      const r = await exec('docker', ['inspect', '--format', '{{.State.Status}}', name]);
      if (!r.ok || r.exitCode !== 0) return 'absent';
      return r.stdout.trim() === 'running' ? 'running' : 'stopped';
    },
    async logs(name, tail) {
      const r = await exec('docker', ['logs', '--tail', String(tail), name]);
      // Docker writes the container's stderr to its own; Forgejo logs on both.
      return r.ok ? `${r.stdout}${r.stderr}` : '';
    },
    exec: (name, args) => exec('docker', ['exec', name, ...args], { timeoutMs: LIFECYCLE_TIMEOUT_MS }),
  };
  return runtime;
}

/** Apple's `container` CLI (macOS 26+, Apple silicon). Flags mirror Docker's; a few verbs differ. */
export function createAppleContainerRuntime(exec: ContainerExec): ContainerRuntime {
  const runtime: ContainerRuntime = {
    kind: 'apple-container',
    async pull(image) {
      if (!isDigestReference(image)) return failure(`image must be pinned by digest: ${image}`);
      return result(await exec('container', ['image', 'pull', image], { timeoutMs: PULL_TIMEOUT_MS }), 'pull');
    },
    async run(spec) {
      const invalid = validateSpec(spec);
      if (invalid) return failure(invalid);
      return result(
        await exec('container', ['run', ...runArgs(spec)], { env: spec.env, timeoutMs: LIFECYCLE_TIMEOUT_MS }),
        'run',
      );
    },
    async stop(name) {
      return result(await exec('container', ['stop', name], { timeoutMs: LIFECYCLE_TIMEOUT_MS }), 'stop');
    },
    async remove(name) {
      if ((await runtime.state(name)) === 'absent') return ok();
      return result(await exec('container', ['delete', '--force', name], { timeoutMs: LIFECYCLE_TIMEOUT_MS }), 'remove');
    },
    async state(name) {
      const r = await exec('container', ['inspect', name]);
      if (!r.ok || r.exitCode !== 0) return 'absent';
      return parseAppleInspectStatus(r.stdout);
    },
    async logs(name, tail) {
      const r = await exec('container', ['logs', '-n', String(tail), name]);
      return r.ok ? `${r.stdout}${r.stderr}` : '';
    },
    exec: (name, args) => exec('container', ['exec', name, ...args], { timeoutMs: LIFECYCLE_TIMEOUT_MS }),
  };
  return runtime;
}

/** `container inspect` prints a JSON array of snapshots; an empty one means no such container. */
export function parseAppleInspectStatus(stdout: string): ContainerState {
  try {
    const parsed: unknown = JSON.parse(stdout);
    const first = Array.isArray(parsed) ? (parsed[0] as { status?: unknown } | undefined) : undefined;
    if (!first) return 'absent';
    return first.status === 'running' ? 'running' : 'stopped';
  } catch {
    return 'absent';
  }
}

/** The implementation for a detected runtime. */
export function containerRuntimeFor(kind: ContainerRuntimeKind, exec: ContainerExec): ContainerRuntime {
  return kind === 'apple-container' ? createAppleContainerRuntime(exec) : createDockerCliRuntime(exec, kind);
}
