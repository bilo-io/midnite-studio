import { ensurePrivateDir, guardedFetch } from '@midnite/studio-runtime';
import { failure, ok, type GitOpResult } from '@midnite/studio-shared';
import { z } from 'zod';

import type { ExposurePlan, ExposureResolution } from '../expose/expose-plan';
import { containerRuntimeFor, type ContainerRuntime } from './container-runtime';
import { failureText, succeeded, type ContainerExec } from './exec-port';
import { FORGE_IMAGES, imageReference, type PinnedImage } from './forge-images';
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
import {
  ensureForgejoLfsSecret,
  ensureForgejoSecrets,
  type ForgeHostVault,
} from './forgejo-secrets';
import {
  backupForgejoDatabase,
  hasForgejoDatabase,
  forgejoImageVersion,
  planForgejoUpgrade,
  readForgejoImageRecord,
  writeForgejoImageRecord,
  type ForgejoImageRecord,
} from './forgejo-upgrade';
import {
  detectForgeRuntime,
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
 * settles. The state is a zod-validated {@link ForgejoStatus} a renderer can poll.
 */

export const ForgeHostStateSchema = z.enum([
  'idle',
  'detecting',
  'no-runtime',
  'vault-unavailable',
  'pulling',
  'starting',
  'backing-up',
  'bootstrapping',
  'running',
  'stopping',
  'stopped',
  'failed',
]);
export type ForgeHostState = z.infer<typeof ForgeHostStateSchema>;

export const ForgejoStatusSchema = z.object({
  state: ForgeHostStateSchema,
  runtime: RuntimeDetectionSchema.nullable(),
  /** The forge's URL while it is running, else null. */
  url: z.string().nullable(),
  /** The digest reference this build runs. */
  image: z.string(),
  /** The Forgejo release the pinned image carries (`16.0.7`), or null when its tag names none. */
  version: z.string().nullable(),
  port: z.number().int().positive(),
  /**
   * This supervisor started the running container. False when it adopted one another midnite app (Studio or
   * Midnite Git) had already started: one forge per Mac, and the app that started it is the one that stops it.
   */
  owned: z.boolean(),
  /** Why the forge is not running, in a sentence; null when there is nothing to explain. */
  message: z.string().nullable(),
  updatedAt: z.number(),
});
export type ForgejoStatus = z.infer<typeof ForgejoStatusSchema>;

/** Where the supervisor keeps the record of the image the data was last run with (`forgejo-upgrade.ts`); tests pass a map. */
export type ForgejoImageStore = {
  read(root: string): Promise<ForgejoImageRecord | null>;
  write(root: string, image: PinnedImage): Promise<void>;
  /** Copies the database aside before an upgrade; returns where. */
  backup(root: string, from: ForgejoImageRecord): Promise<string>;
  /** A database is already on the root (read only when there is no record). */
  hasDatabase(root: string): Promise<boolean>;
};

export const forgejoImageStore: ForgejoImageStore = {
  read: readForgejoImageRecord,
  write: (root, image) => writeForgejoImageRecord(root, image),
  backup: (root, from) => backupForgejoDatabase(root, from),
  hasDatabase: hasForgejoDatabase,
};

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
  /**
   * Where the forge's data lives now (Theme J), asked on every start so a changed storage root applies without a
   * relaunch; it wins over `root`. `lfs` is set only when LFS objects sit on a volume of their own.
   */
  resolveStorage?: () => Promise<{ root: string; lfs?: string }>;
  port?: number;
  /** The pinned image to run; `FORGE_IMAGES.forgejo` by default. */
  pinned?: PinnedImage;
  images?: ForgejoImageStore;
  /** How long a fresh start may take to answer `/api/healthz` (first boot migrates the database). */
  healthTimeoutMs?: number;
  healthIntervalMs?: number;
  /** One line per lifecycle step. Never receives a secret, a token or the CLI's stdout. */
  log?: (line: string) => void;
  onStatus?: (status: ForgejoStatus) => void;
  /** The per-file LFS size cap in bytes (Settings ▸ Midnite Git), read at each start; null or absent: no cap. */
  lfsMaxFileBytes?: () => Promise<number | null>;
  /**
   * Reachability from other machines (Phase 119 Theme K), read at each start. Absent, or resolving to no plan (the
   * setting is off), the start is exactly the loopback-only one.
   */
  exposure?: () => Promise<ExposureResolution>;
};

export interface ForgejoSupervisor {
  status(): ForgejoStatus;
  /**
   * `replace: false` never removes a container that is running but not answering — one another midnite app
   * started and is restarting itself. It fails instead, and a later start adopts it once it answers.
   */
  start(options?: { replace?: boolean }): Promise<GitOpResult>;
  stop(): Promise<GitOpResult>;
  /** One `/api/healthz` probe of a running forge, for a periodic check. */
  checkHealth(): Promise<boolean>;
  /** The exposure this start brought up (Theme K), or null: the loopback-only forge. */
  exposure(): ExposurePlan | null;
  /**
   * Forget a forge this supervisor did not start: the state becomes `stopped` and nothing is stopped, so the app
   * that started it keeps it. Serialised behind any start in flight; a forge this supervisor owns is left as it is.
   */
  release(): Promise<void>;
  /**
   * On app quit, serialised behind any start in flight so a start that lands mid-quit is still seen: an owned,
   * running forge is stopped when `stopOwned` (else left running), anything else is released. Resolves whether
   * it stopped a forge.
   */
  quit(stopOwned: boolean): Promise<boolean>;
}

const HEALTH_REQUEST_TIMEOUT_MS = 5_000;
const LOG_TAIL_LINES = 40;

export function createForgejoSupervisor(options: ForgejoSupervisorOptions): ForgejoSupervisor {
  const exec = options.exec;
  const detect = options.detect ?? detectForgeRuntime;
  const runtimeFor = options.runtimeFor ?? containerRuntimeFor;
  const ensureDir = options.ensureDir ?? ensurePrivateDir;
  const fetchHealth: HealthFetch = options.fetch ?? ((url, init) => guardedFetch('forge-host', url, init));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  let root = options.root ?? defaultForgeRoot();
  let lfsHostPath: string | undefined;
  const port = options.port ?? DEFAULT_FORGE_PORT;
  const pinned = options.pinned ?? FORGE_IMAGES.forgejo;
  const image = imageReference(pinned);
  const images = options.images ?? forgejoImageStore;
  const healthTimeoutMs = options.healthTimeoutMs ?? 120_000;
  const healthIntervalMs = options.healthIntervalMs ?? 1_000;
  const log = options.log ?? (() => undefined);
  const loopbackHealthUrl = `${forgeUrl(port)}api/healthz`;
  let healthUrl = loopbackHealthUrl;
  let probe: HealthFetch = fetchHealth;
  /** The exposure this start brought up, undone on stop. */
  let activePlan: ExposurePlan | null = null;

  let status: ForgejoStatus = {
    state: 'idle',
    runtime: null,
    url: null,
    image,
    version: forgejoImageVersion(pinned.tag),
    port,
    owned: false,
    message: null,
    updatedAt: now(),
  };
  let runtime: ContainerRuntime | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const set = (patch: Partial<Omit<ForgejoStatus, 'updatedAt' | 'image' | 'version' | 'port'>>): void => {
    status = ForgejoStatusSchema.parse({ ...status, ...patch, updatedAt: now() });
    options.onStatus?.(status);
  };

  const fail = (state: ForgeHostState, message: string): GitOpResult => {
    log(`forge-host: ${state}: ${message}`);
    set({ state, url: null, owned: false, message });
    return failure(message);
  };

  const serialise = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  async function healthy(): Promise<boolean> {
    try {
      const response = await probe(healthUrl, { signal: AbortSignal.timeout(HEALTH_REQUEST_TIMEOUT_MS) });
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

  async function doStart(replace: boolean): Promise<GitOpResult> {
    if (status.state === 'running' && runtime && (await runtime.state(FORGE_CONTAINER_NAME)) === 'running') return ok();

    healthUrl = loopbackHealthUrl;
    probe = fetchHealth;
    set({ state: 'detecting', message: null });
    const detection = await detect(exec);
    set({ runtime: detection });
    if (!detection.selected) {
      const reasons = detection.probes.map((p) => p.reason).filter(Boolean);
      return fail('no-runtime', `No container runtime is running. ${reasons.join(' ')}`.trim());
    }
    const rt = runtimeFor(detection.selected, exec);
    runtime = rt;

    // One forge per Mac: a healthy container another midnite app started is adopted, never replaced.
    if ((await rt.state(FORGE_CONTAINER_NAME)) === 'running' && (await healthy())) {
      set({ state: 'bootstrapping' });
      const admin = await bootstrapAdmin(rt);
      if (!admin.ok) return fail('failed', admin.kind === 'error' ? admin.message : 'bootstrap failed');
      log(`forge-host: adopted the forge already running at ${forgeUrl(port)}`);
      set({ state: 'running', url: forgeUrl(port), owned: false, message: null });
      return ok();
    }
    if (!replace && (await rt.state(FORGE_CONTAINER_NAME)) === 'running')
      return fail('failed', 'The forge another midnite app started is not answering; it is left for that app to restart.');

    const secrets = await ensureForgejoSecrets(options.vault);
    if (!secrets.ok) return fail('vault-unavailable', secrets.message);
    if (secrets.generated) log('forge-host: generated the forge keys into the vault');
    // Phase 119 Theme I: the LFS server's JWT secret sits beside them, and is never re-minted while the vault is locked.
    const lfsSecret = await ensureForgejoLfsSecret(options.vault);
    if (!lfsSecret.ok) return fail('vault-unavailable', lfsSecret.message);
    if (lfsSecret.generated) log('forge-host: generated the LFS key into the vault');
    const lfsMaxFileBytes = await (options.lfsMaxFileBytes?.() ?? Promise.resolve(null)).catch(
      () => null,
    );

    try {
      if (options.resolveStorage) ({ root, lfs: lfsHostPath } = await options.resolveStorage());
    } catch (error) {
      return fail('failed', error instanceof Error ? error.message : String(error));
    }
    try {
      for (const dir of forgeDirectories(root)) await ensureDir(dir);
      if (lfsHostPath) await ensureDir(lfsHostPath);
    } catch (error) {
      return fail('failed', `Could not create ${root}: ${error instanceof Error ? error.message : String(error)}`);
    }

    // Upgrades: a pin that moved backwards is refused before anything runs; one that moved forwards backs the
    // database up while the container is down, and Forgejo migrates it on boot.
    const record = await images.read(root);
    const plan = planForgejoUpgrade(record, pinned, { hasDatabase: record === null && (await images.hasDatabase(root)) });
    if (plan.kind === 'downgrade')
      return fail(
        'failed',
        `This build pins Forgejo ${pinned.tag}, older than the ${plan.from.tag} that last ran on ${root}. Forgejo cannot run on a newer database; update the app instead.`,
      );

    set({ state: 'pulling' });
    log(`forge-host: pulling ${image} with ${rt.kind}`);
    const pulled = await rt.pull(image);
    if (!pulled.ok) return fail('failed', pulled.kind === 'error' ? pulled.message : 'pull failed');

    set({ state: 'starting' });
    // A container left by a crash would hold the name (and the port); it is disposable by design.
    const cleared = await rt.remove(FORGE_CONTAINER_NAME);
    if (!cleared.ok) return fail('failed', cleared.kind === 'error' ? cleared.message : 'remove failed');
    let upgraded: string | null = null;
    if (plan.kind === 'upgrade') {
      set({ state: 'backing-up' });
      try {
        const where = await images.backup(root, plan.from);
        log(`forge-host: upgrading Forgejo ${plan.from.tag} → ${pinned.tag}; database backed up to ${where}`);
        upgraded = `Upgraded Forgejo ${plan.from.tag} → ${pinned.tag}; the previous database is kept at ${where}.`;
      } catch (error) {
        return fail('failed', `Backing up the forge database before the upgrade failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      set({ state: 'starting' });
    }
    let resolution: ExposureResolution = { plan: null };
    if (options.exposure) {
      try {
        resolution = await options.exposure();
      } catch (error) {
        resolution = { plan: null, warning: `Reachability could not be set up (${error instanceof Error ? error.message : String(error)}); the forge is reachable from this Mac only.` };
      }
    }
    const exposed = resolution.plan;
    if (resolution.warning) log(`forge-host: ${resolution.warning}`);
    healthUrl = exposed?.health?.url ?? loopbackHealthUrl;
    probe = exposed?.health?.fetch ?? fetchHealth;
    const ran = await rt.run(
      forgejoContainerSpec({
        image,
        root,
        port,
        secrets: secrets.secrets,
        lfs: { jwtSecret: lfsSecret.lfsJwtSecret, maxFileBytes: lfsMaxFileBytes },
        ...(lfsHostPath ? { lfsHostPath } : {}),
        ...(exposed ? { exposure: exposed.exposure } : {}),
      }),
    );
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

    // Recorded only after a healthy, bootstrapped start: a failed upgrade is backed up and retried next time.
    // A record that cannot be written leaves a working forge running: the next start backs up and records again.
    if (plan.kind !== 'same')
      await images.write(root, pinned).catch((error: unknown) =>
        log(`forge-host: could not record the image: ${error instanceof Error ? error.message : String(error)}`),
      );
    let url = forgeUrl(port);
    let note: string | null = resolution.warning ?? null;
    if (exposed) {
      const up = await exposed.activate();
      if (up.ok) {
        activePlan = exposed;
        url = exposed.url;
      } else {
        // The forge itself is fine: it stays reachable here, and the row says why it is not reachable elsewhere.
        note = up.kind === 'error' ? up.message : 'Reachability could not be brought up.';
        log(`forge-host: ${note}`);
      }
    }
    log(`forge-host: running at ${url}`);
    // An upgrade says where the pre-migration database went: the migration is one-way, so that copy is the way back.
    const message = [note, upgraded].filter((part): part is string => part !== null).join(' ') || null;
    set({ state: 'running', url, owned: true, message });
    return ok();
  }

  async function doStop(): Promise<GitOpResult> {
    if (!runtime) {
      set({ state: 'stopped', url: null, owned: false });
      return ok();
    }
    const rt = runtime;
    set({ state: 'stopping' });
    if (activePlan) {
      const down = activePlan;
      activePlan = null;
      await down.deactivate().catch(() => undefined);
    }
    if ((await rt.state(FORGE_CONTAINER_NAME)) !== 'absent') {
      const stopped = await rt.stop(FORGE_CONTAINER_NAME);
      if (!stopped.ok) return fail('failed', stopped.kind === 'error' ? stopped.message : 'stop failed');
    }
    log('forge-host: stopped');
    set({ state: 'stopped', url: null, owned: false, message: null });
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
    start: (opts) => serialise(() => guard(() => doStart(opts?.replace ?? true))),
    stop: () => serialise(() => guard(doStop)),
    checkHealth: healthy,
    exposure: () => activePlan,
    release: () =>
      serialise(async () => {
        if (!status.owned) set({ state: 'stopped', url: null, owned: false, message: null });
      }),
    quit: (stopOwned) =>
      serialise(async () => {
        if (status.owned && status.state === 'running') {
          if (!stopOwned) return false;
          return (await guard(doStop)).ok;
        }
        set({ state: 'stopped', url: null, owned: false, message: null });
        return false;
      }),
  };
}
