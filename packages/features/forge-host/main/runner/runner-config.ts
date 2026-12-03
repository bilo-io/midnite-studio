import { join } from 'node:path';

import type { ContainerSpec } from '../container/container-runtime';
import { RUNNER_CA_FILE } from '../expose/local-trust';
import { RUNNER_CONTAINER_NAME_SANDBOX } from './runner-names';
import {
  SANDBOX_EGRESS_LABEL,
  SANDBOX_EXECUTOR_NAME,
  SANDBOX_EXECUTOR_PORT,
  SANDBOX_NETWORK,
  SANDBOX_RUNNER_CONFIG,
  sandboxCertsDir,
  sandboxProxyEnv,
} from './runner-sandbox';

/**
 * The Forgejo Actions runner, configured (Phase 119 Theme D, sandboxed in Theme E).
 *
 * {@link runnerRunSpec} is the ONE place the runner container's spec is built. The sandbox (Theme E) is OPT-IN
 * for now (`Settings ▸ Midnite Git ▸ Sandbox the Actions runner`, default off) until its live checks pass:
 *
 *  - off (the default): exactly the Theme D runner — it drives job containers through the host runtime's Docker
 *    socket, jobs get the runtime's default network (full egress) and no limits, and run in the
 *    {@link RUNNER_LABELS} images pulled by tag;
 *  - on: no runtime socket — the runner drives a dedicated executor over mutual TLS on an internal network whose
 *    only way out is the allowlist proxy, and every job image is pinned by digest ({@link SANDBOX_RUNNER_LABELS}).
 *    The proxy, the executor and the runner's `config.yaml` are built in `runner-sandbox.ts`.
 *
 * The runner publishes no port: it dials the forge (outbound, through the proxy), so the 127.0.0.1-only rule on
 * `ContainerSpec.ports` holds trivially.
 */

export const RUNNER_CONTAINER_NAME = RUNNER_CONTAINER_NAME_SANDBOX;
export const RUNNER_NAME = 'midnite-local';
/** The runner's persistent state (its `.runner` registration file) inside the container. */
export const RUNNER_DATA_DIR = '/data';
/** The runtime socket the unsandboxed runner drives to start job containers. */
export const RUNNER_DOCKER_SOCKET = '/var/run/docker.sock';
/** Where the executor's client certificate is mounted (read-only) in the sandboxed runner: its only key to it. */
export const RUNNER_EXECUTOR_CERTS = '/certs/client';

/**
 * Which `runs-on:` labels the unsandboxed runner (and a remote one) takes, and the container image each runs in.
 * Linux only: a `macos-*` label is deliberately absent, so a macOS job stays queued for Theme L's host runner
 * rather than being claimed and failing here.
 */
export const RUNNER_LABELS = [
  'ubuntu-latest:docker://catthehacker/ubuntu:act-latest',
  'ubuntu-24.04:docker://catthehacker/ubuntu:act-24.04',
  'ubuntu-22.04:docker://catthehacker/ubuntu:act-22.04',
] as const;

/**
 * The sandboxed runner's labels: the same images pinned by digest (Theme E; the multi-arch indexes of
 * `catthehacker/ubuntu:act-latest`, `act-24.04` and `act-22.04` as served by Docker Hub on 2026-12-02).
 */
export const SANDBOX_RUNNER_LABELS = [
  'ubuntu-latest:docker://catthehacker/ubuntu@sha256:ce282bb6fcc8e8e41f46e4bbec8ebfeb522766d6d89d818340ec1373f68e310f',
  'ubuntu-24.04:docker://catthehacker/ubuntu@sha256:ff299bad5405fdd19a8246375a7818db4d19d2487b6c91147ec629338aece732',
  'ubuntu-22.04:docker://catthehacker/ubuntu@sha256:eabae41ffc1a3321ac6a428a00eb03cac6b776065e67806c8d3c630bdca65ebc',
] as const;

/**
 * A repo's own runner (Theme E, per-repo egress): the sandbox images, plus {@link SANDBOX_EGRESS_LABEL} on the
 * `ubuntu-latest` image so a job that needs its repo's hosts asks for this runner by name. forgejo-runner picks a
 * job's image from the first `runs-on` label it knows, so `[ubuntu-22.04, midnite-egress]` still runs 22.04.
 */
export const sandboxRepoRunnerLabels = (): string[] => [
  ...SANDBOX_RUNNER_LABELS,
  `${SANDBOX_EGRESS_LABEL}:${(SANDBOX_RUNNER_LABELS[0] as string).slice('ubuntu-latest:'.length)}`,
];

export const defaultRunnerRoot = (forgeRoot: string): string => join(forgeRoot, 'runner');
/** The file `forgejo-runner register` writes: its presence means this runner is registered with the forge. */
export const runnerRegistrationFile = (runnerRoot: string): string => join(runnerRoot, '.runner');

/**
 * Where a job container (not the runner) reaches the forge from. A container cannot use the host's
 * `127.0.0.1`; `host.docker.internal` is what Docker Desktop and Colima both resolve to the host.
 */
export const runnerForgeUrl = (port: number): string => `http://host.docker.internal:${port}/`;

/** Registers on first run (no `.runner` yet), then serves jobs. The token comes from the environment, never an argument. */
const runnerScript = (sandboxed: boolean): string => [
  'set -e',
  `cd ${RUNNER_DATA_DIR}`,
  'if [ ! -f .runner ]; then',
  '  forgejo-runner register --no-interactive --instance "$FORGE_INSTANCE" --token "$RUNNER_REGISTRATION_TOKEN" --name "$RUNNER_NAME" --labels "$RUNNER_LABELS"',
  'fi',
  sandboxed ? `exec forgejo-runner daemon --config ${RUNNER_DATA_DIR}/${SANDBOX_RUNNER_CONFIG}` : 'exec forgejo-runner daemon',
].join('\n');

export function runnerRunSpec(options: {
  image: string;
  /** Host directory mounted as the runner's `/data`. */
  root: string;
  /** The forge's URL as the runner container reaches it. */
  forgeUrl: string;
  /** A registration token; omitted when the runner is already registered. */
  registrationToken?: string;
  /**
   * LAN mode (Theme K.6): the forge serves HTTPS from the local CA, so the runner is handed that CA (read-only) and
   * told to trust only it. Absent, the spec is exactly what it was.
   */
  trust?: { caCertPath: string };
  /** Theme E, opt-in: absent or false builds exactly the Theme D spec. */
  sandboxed?: boolean;
  /**
   * Theme E, sandboxed only: a repo's own runner (per-repo egress). `root` is then that repo's data folder, the
   * executor's client certificate still comes from the main runner root, and the runner registers under its own
   * name with its own labels. Absent: the shared runner, exactly as before.
   */
  repoRunner?: { containerName: string; runnerName: string; labels: readonly string[]; certsRoot: string };
}): ContainerSpec {
  if (!options.sandboxed) {
    return {
      name: RUNNER_CONTAINER_NAME,
      image: options.image,
      ports: [],
      mounts: [
        { hostPath: options.root, containerPath: RUNNER_DATA_DIR },
        { hostPath: RUNNER_DOCKER_SOCKET, containerPath: RUNNER_DOCKER_SOCKET },
        ...(options.trust ? [{ hostPath: options.trust.caCertPath, containerPath: RUNNER_CA_FILE }] : []),
      ],
      env: {
        FORGE_INSTANCE: options.forgeUrl,
        RUNNER_NAME,
        RUNNER_LABELS: RUNNER_LABELS.join(','),
        DOCKER_HOST: `unix://${RUNNER_DOCKER_SOCKET}`,
        ...(options.trust ? { SSL_CERT_FILE: RUNNER_CA_FILE } : {}),
        ...(options.registrationToken ? { RUNNER_REGISTRATION_TOKEN: options.registrationToken } : {}),
      },
      command: ['sh', '-c', runnerScript(false)],
    };
  }
  const repo = options.repoRunner;
  return {
    name: repo?.containerName ?? RUNNER_CONTAINER_NAME,
    image: options.image,
    ports: [],
    mounts: [
      { hostPath: options.root, containerPath: RUNNER_DATA_DIR },
      { hostPath: join(sandboxCertsDir(repo?.certsRoot ?? options.root), 'client'), containerPath: RUNNER_EXECUTOR_CERTS, readOnly: true },
      ...(options.trust ? [{ hostPath: options.trust.caCertPath, containerPath: RUNNER_CA_FILE, readOnly: true }] : []),
    ],
    env: {
      FORGE_INSTANCE: options.forgeUrl,
      RUNNER_NAME: repo?.runnerName ?? RUNNER_NAME,
      RUNNER_LABELS: (repo?.labels ?? SANDBOX_RUNNER_LABELS).join(','),
      DOCKER_HOST: `tcp://${SANDBOX_EXECUTOR_NAME}:${SANDBOX_EXECUTOR_PORT}`,
      DOCKER_TLS_VERIFY: '1',
      DOCKER_CERT_PATH: RUNNER_EXECUTOR_CERTS,
      // The runner's own traffic (registration, polling, action clones) goes out uncredentialed: the default list.
      ...sandboxProxyEnv(undefined, repo?.containerName),
      ...(options.trust ? { SSL_CERT_FILE: RUNNER_CA_FILE } : {}),
      ...(options.registrationToken ? { RUNNER_REGISTRATION_TOKEN: options.registrationToken } : {}),
    },
    command: ['sh', '-c', runnerScript(true)],
    network: SANDBOX_NETWORK,
    noNewPrivileges: true,
  };
}
