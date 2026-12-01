import { ensurePrivateDir } from '@midnite/studio-runtime';
import { failure, ok, type GitOpResult } from '@midnite/studio-shared';
import { z } from 'zod';

import { containerRuntimeFor, type ContainerRuntime } from './container-runtime';
import { failureText, succeeded, type ContainerExec } from './exec-port';
import { FORGE_IMAGES, imageReference } from './forge-images';
import {
  DEFAULT_FORGE_PORT,
  defaultForgeRoot,
  FORGE_ADMIN_LOGIN,
  FORGE_CONTAINER_NAME,
  forgeAccountKey,
  forgeDirectories,
  forgejoContainerSpec,
  forgeUrl,
} from './forgejo-config';
import { ensureForgejoSecrets, type ForgeHostVault } from './forgejo-secrets';
import {
  detectContainerRuntime,
  RuntimeDetectionSchema,
  type ContainerRuntimeKind,
  type RuntimeDetection,
} from './runtime-detect';

/**
 * The Forgejo supervisor (Phase 119 Theme B): detect a runtime, make sure the forge's keys exist in
 * the vault, pull the pinned image by digest, run it on 127.0.0.1 with its data under
 * `~/Midnite/Git/forge`, wait for `/api/healthz`, create the admin and its API token on first run,
 * and stop it again. Headless and main-side; every process goes through the injected exec port and
 * every HTTP request through the injected `fetch`, so it is tested with neither a runtime nor a
 * network.
 *
 * `start` and `stop` never throw and are serialised: a stop issued mid-start runs after the start
 * settles. The state is a zod-validated {@link ForgeHostStatus} a renderer can poll.
 */

export const ForgeHostStateSchema = z.enum([
  'idle',
  'detecting',
  'no-runtime',
  'vault-unavailable',
  'pulling',
  'starting',
  'bootstrapping',
  'running',
  'stopping',
  'stopped',
  'failed',
]);
export type ForgeHostState = z.infer<typeof ForgeHostStateSchema>;

export const ForgeHostStatusSchema = z.object({
  state: ForgeHostStateSchema,
  runtime: RuntimeDetectionSchema.nullable(),
  /** The forge's URL while it is running, else null. */
  url: z.string().nullable(),
  /** The digest reference this build runs. */
  image: z.string(),
  /** Why the forge is not running, in a sentence; null when there is nothing to explain. */
  message: z.string().nullable(),
  updatedAt: z.number(),
});
export type ForgeHostStatus = z.infer<typeof ForgeHostStatusSchema>;

export type HealthFetch = (url: string, init: { signal: AbortSignal }) => Promise<{ status: number }>;

export type ForgejoSupervisorOptions = {
  exec: ContainerExec;
  vault: ForgeHostVault;
  detect?: (exec: ContainerExec) => Promise<RuntimeDetection>;
  runtimeFor?: (kind: ContainerRuntimeKind, exec: ContainerExec) => ContainerRuntime;
  /** `mkdir -p` at 0700 — the runtime's private-files helper by default. */
  ensureDir?: (path: string) => Promise<void>;
  fetch?: HealthFetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  root?: string;
  port?: number;
  image?: string;
  /** How long a fresh start may take to answer `/api/healthz` (first boot migrates the database). */
  healthTimeoutMs?: number;
  healthIntervalMs?: number;
  /** One line per lifecycle step. Never receives a secret, a token or the CLI's stdout. */
  log?: (line: string) => void;
  onStatus?: (status: ForgeHostStatus) => void;
};

export interface ForgejoSupervisor {
  status(): ForgeHostStatus;
  start(): Promise<GitOpResult>;
  stop(): Promise<GitOpResult>;
  /** One `/api/healthz` probe of a running forge, for a periodic check. */
  checkHealth(): Promise<boolean>;
}

const HEALTH_REQUEST_TIMEOUT_MS = 5_000;
const LOG_TAIL_LINES = 40;

export function createForgejoSupervisor(options: ForgejoSupervisorOptions): ForgejoSupervisor {
  const exec = options.exec;
  const detect = options.detect ?? detectContainerRuntime;
  const runtimeFor = options.runtimeFor ?? containerRuntimeFor;
  const ensureDir = options.ensureDir ?? ensurePrivateDir;
  const fetchHealth: HealthFetch = options.fetch ?? ((url, init) => fetch(url, init));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  const root = options.root ?? defaultForgeRoot();
  const port = options.port ?? DEFAULT_FORGE_PORT;
  const image = options.image ?? imageReference(FORGE_IMAGES.forgejo);
  const healthTimeoutMs = options.healthTimeoutMs ?? 120_000;
  const healthIntervalMs = options.healthIntervalMs ?? 1_000;
  const log = options.log ?? (() => undefined);
  const healthUrl = `${forgeUrl(port)}api/healthz`;

  let status: ForgeHostStatus = { state: 'idle', runtime: null, url: null, image, message: null, updatedAt: now() };
  let runtime: ContainerRuntime | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const set = (patch: Partial<Omit<ForgeHostStatus, 'updatedAt' | 'image'>>): void => {
    status = ForgeHostStatusSchema.parse({ ...status, ...patch, updatedAt: now() });
    options.onStatus?.(status);
  };

  const fail = (state: ForgeHostState, message: string): GitOpResult => {
    log(`forge-host: ${state}: ${message}`);
    set({ state, url: null, message });
    return failure(message);
  };

  const serialise = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  async function healthy(): Promise<boolean> {
    try {
      const response = await fetchHealth(healthUrl, { signal: AbortSignal.timeout(HEALTH_REQUEST_TIMEOUT_MS) });
      return response.status === 200;
    } catch {
      return false;
    }
  }

  async function waitHealthy(): Promise<boolean> {
    const deadline = now() + healthTimeoutMs;
    for (;;) {
      if (await healthy()) return true;
      if (now() >= deadline) return false;
      await sleep(healthIntervalMs);
    }
  }

  /**
   * First run: the admin user and an API token for it, the token stored as an ordinary `forge`
   * account so the forge feature finds it the way it finds a GitHub token. The CLI's stdout carries
   * the token (and the random password), so it is read here and never logged.
   */
  async function bootstrapAdmin(rt: ContainerRuntime): Promise<GitOpResult> {
    const accountKey = forgeAccountKey(port);
    const existing = await options.vault.read('forge-accounts', accountKey);
    if (existing.ok) return ok();
    if (existing.kind !== 'absent') return failure(`The vault is ${existing.kind}; the forge account cannot be stored.`);

    const create = await rt.exec(FORGE_CONTAINER_NAME, [
      'forgejo',
      'admin',
      'user',
      'create',
      '--admin',
      '--username',
      FORGE_ADMIN_LOGIN,
      '--email',
      `${FORGE_ADMIN_LOGIN}@forge.localhost`,
      '--random-password',
      '--must-change-password=false',
    ]);
    // A second bootstrap after a lost vault entry finds the user already there; the token is what matters.
    if (!succeeded(create) && !/already exists/i.test(create.ok ? create.stderr + create.stdout : ''))
      return failure(`Creating the forge admin failed: ${failureText(create)}`);

    const token = await rt.exec(FORGE_CONTAINER_NAME, [
      'forgejo',
      'admin',
      'user',
      'generate-access-token',
      '--username',
      FORGE_ADMIN_LOGIN,
      '--token-name',
      `midnite-${now()}`,
      '--scopes',
      'all',
      '--raw',
    ]);
    const value = token.ok ? token.stdout.trim() : '';
    if (!succeeded(token) || !/^[0-9a-f]{40}$/.test(value))
      return failure(`Creating the forge API token failed: ${failureText(token)}`);
    await options.vault.set('forge-accounts', accountKey, value);
    return ok();
  }

  async function doStart(): Promise<GitOpResult> {
    if (status.state === 'running' && runtime && (await runtime.state(FORGE_CONTAINER_NAME)) === 'running') return ok();

    set({ state: 'detecting', message: null });
    const detection = await detect(exec);
    set({ runtime: detection });
    if (!detection.selected) {
      const reasons = detection.probes.map((p) => p.reason).filter(Boolean);
      return fail('no-runtime', `No container runtime is running. ${reasons.join(' ')}`.trim());
    }
    const rt = runtimeFor(detection.selected, exec);
    runtime = rt;

    const secrets = await ensureForgejoSecrets(options.vault);
    if (!secrets.ok) return fail('vault-unavailable', secrets.message);
    if (secrets.generated) log('forge-host: generated the forge keys into the vault');

    try {
      for (const dir of forgeDirectories(root)) await ensureDir(dir);
    } catch (error) {
      return fail('failed', `Could not create ${root}: ${error instanceof Error ? error.message : String(error)}`);
    }

    set({ state: 'pulling' });
    log(`forge-host: pulling ${image} with ${rt.kind}`);
    const pulled = await rt.pull(image);
    if (!pulled.ok) return fail('failed', pulled.kind === 'error' ? pulled.message : 'pull failed');

    set({ state: 'starting' });
    // A container left by a crash would hold the name (and the port); it is disposable by design.
    const cleared = await rt.remove(FORGE_CONTAINER_NAME);
    if (!cleared.ok) return fail('failed', cleared.kind === 'error' ? cleared.message : 'remove failed');
    const ran = await rt.run(forgejoContainerSpec({ image, root, port, secrets: secrets.secrets }));
    if (!ran.ok) return fail('failed', ran.kind === 'error' ? ran.message : 'run failed');

    if (!(await waitHealthy())) {
      const tail = await rt.logs(FORGE_CONTAINER_NAME, LOG_TAIL_LINES);
      await rt.stop(FORGE_CONTAINER_NAME);
      const last = tail.trim().split('\n').filter(Boolean).pop();
      return fail('failed', `The forge did not answer ${healthUrl} in time.${last ? ` Last log line: ${last}` : ''}`);
    }

    set({ state: 'bootstrapping' });
    const admin = await bootstrapAdmin(rt);
    if (!admin.ok) {
      await rt.stop(FORGE_CONTAINER_NAME);
      return fail('failed', admin.kind === 'error' ? admin.message : 'bootstrap failed');
    }

    log(`forge-host: running at ${forgeUrl(port)}`);
    set({ state: 'running', url: forgeUrl(port), message: null });
    return ok();
  }

  async function doStop(): Promise<GitOpResult> {
    if (!runtime) {
      set({ state: 'stopped', url: null });
      return ok();
    }
    const rt = runtime;
    set({ state: 'stopping' });
    if ((await rt.state(FORGE_CONTAINER_NAME)) !== 'absent') {
      const stopped = await rt.stop(FORGE_CONTAINER_NAME);
      if (!stopped.ok) return fail('failed', stopped.kind === 'error' ? stopped.message : 'stop failed');
    }
    log('forge-host: stopped');
    set({ state: 'stopped', url: null, message: null });
    return ok();
  }

  const guard = async (task: () => Promise<GitOpResult>): Promise<GitOpResult> => {
    try {
      return await task();
    } catch (error) {
      return fail('failed', error instanceof Error ? error.message : String(error));
    }
  };

  return {
    status: () => status,
    start: () => serialise(() => guard(doStart)),
    stop: () => serialise(() => guard(doStop)),
    checkHealth: healthy,
  };
}
