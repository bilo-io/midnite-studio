import { randomBytes } from 'node:crypto';
import { homedir, userInfo } from 'node:os';

import { failure, ok, type ForgeHostExposureStatus } from '@midnite/studio-shared';
import { join } from 'node:path';

import { defaultExposureTlsDir, exposureResolve } from './expose/expose-plan';
import { createForgejoLifecycle, type ForgejoLifecycle } from './container/forgejo-lifecycle';
import { FORGE_ADMIN_LOGIN, forgeAccountKey, DEFAULT_FORGE_PORT } from './container/forgejo-config';
import type { ForgeHostVault } from './container/forgejo-secrets';
import { defaultForgejoSettingsFile, forgejoSettingsStore } from './container/forgejo-settings';
import { createForgejoSupervisor, type ForgejoStatus } from './container/forgejo-supervisor';
import type { ContainerExec } from './container/exec-port';
import { importMirrorsToForgejo } from './forgejo-import';
import { RUNNER_LABELS } from './runner/runner-config';
import { createForgejoAdminApi } from './runner/forgejo-admin-api';
import type { ForgeHostForgePort } from './host-main';
import { createRunnerSupervisor, type RunnerSupervisor } from './runner/runner-supervisor';
import { sandboxChoiceFromSettings } from './runner/runner-sandbox';
import { createStorageGuard, storageMovingMessage, type StorageGuard } from './storage/storage-guard';
import { storageOfflineFolders, storageOfflineMessage, storageVolumeOf, storageVolumeOnline } from './storage/storage-volume';
import { createHostDispatcher, hostTargetSink, type HostDispatchApi } from './host-runner/host-runner-dispatch';
import { HOST_RUNNER_DISPATCH_DIR, HOST_RUNNER_INSTALL_ROOT } from './host-runner/host-runner-account';
import { createHostRunnerHost } from './host-runner/host-runner-host';

export type ForgejoHostOptions = {
  exec: ContainerExec;
  vault: ForgeHostVault;
  /** The app's `mirrors.json`, the list an import reads. */
  configFile: string;
  home?: string;
  /** Theme J's storage guard; built from `home` when absent (tests pass a fake). */
  storage?: Pick<StorageGuard, 'state' | 'blocked'>;
  /** How often the host runner's dispatcher looks for waiting macOS jobs while this app's forge runs (Theme L); 15 s. */
  hostDispatchMs?: number;
  /** How often a running forge on an external volume checks the volume is still there (Theme J.3); 30 s. */
  storageWatchMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** One line per lifecycle step, for the app's log seam (never a secret). */
  log?: (line: string) => void;
};

export type ForgejoHost = {
  lifecycle: ForgejoLifecycle;
  /** `forgeHostMain`'s `forge` port. */
  port: ForgeHostForgePort;
  /** The forge's runner (Theme D): `forgeHostMain`'s `runners` port, following the forge it started. */
  runners: RunnerSupervisor;
  /** On app quit: the lifecycle's quit rule, then the runner stops with a forge this app stopped. Never throws. */
  quit(): Promise<void>;
};

/**
 * The local forge as one app composes it (Phase 119 Theme B): the supervisor, the lifecycle over it with the
 * shared `~/Midnite/Git/settings.json`, and the mirror import — handed to `forgeHostMain` as its `forge` port.
 * Studio and Midnite Git both call this; the supervisor's adoption rule keeps it to one container per Mac.
 *
 * The runner follows the forge through `syncWithForge`, but only a forge this app started (or one it had started
 * and is now stopping): a forge adopted from the other app comes with that app's runner, and releasing it on
 * quit must not stop that runner.
 */
/**
 * The forge supervisor's `onStatus` → the runner's `syncWithForge`, for a forge this app owns or has just
 * stopped. A forge adopted from the other app (and its release on quit) never reaches the runner.
 */
export function forgejoRunnerFollower(sync: (status: ForgejoStatus) => void): (status: ForgejoStatus) => void {
  let wasOwned = false;
  return (status) => {
    const follow = status.owned || wasOwned;
    wasOwned = status.owned;
    if (follow) sync(status);
  };
}

export function createForgejoHost(options: ForgejoHostOptions): ForgejoHost {
  const port = DEFAULT_FORGE_PORT;
  let runner: RunnerSupervisor | null = null;
  const follow = forgejoRunnerFollower((status) => runner?.syncWithForge(status));
  const storage = options.storage ?? createStorageGuard({ home: options.home });
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const storageWatchMs = options.storageWatchMs ?? 30_000;
  const layout = async () => (await storage.state()).layout;
  // Theme J: the storage root is read on every start, so a changed root applies on the next one. A volume that
  // is not mounted refuses the start: the forge never comes up on an empty folder on the internal disk.
  const resolveStorage = async () => {
    const now = await storage.state();
    if (now.moving) throw new Error(storageMovingMessage(now.moving));
    const offline = storageOfflineMessage(now.offline.filter((o) => o.category === 'forge' || o.category === 'lfs'));
    if (offline !== null) throw new Error(offline);
    const at = now.layout;
    return { root: at.forge, ...(at.lfs !== join(at.forge, 'data', 'lfs') ? { lfs: at.lfs } : {}) };
  };
  let watch: unknown = null;
  /** The forge was stopped because its volume went away: start it again when the volume is back. */
  let stoppedForOffline = false;
  // Theme L: the host runner's dispatcher runs only while THIS app's forge runs — an adopted forge belongs to the
  // other app, whose dispatcher it is, and two dispatchers would hand the same job over twice.
  let dispatchTimer: unknown = null;
  const scheduleDispatch = (): void => {
    if (dispatchTimer !== null) return;
    dispatchTimer = setTimer(() => {
      dispatchTimer = null;
      void (async () => {
        const now = supervisor.status();
        if (now.state !== 'running' || !now.owned) return;
        await hostDispatcher.tick();
        scheduleDispatch();
      })();
    }, options.hostDispatchMs ?? 15_000);
  };
  const onStatus = (status: ForgejoStatus): void => {
    follow(status);
    if (status.state === 'running' && status.owned && watch === null) void armWatch();
    if (status.state === 'running' && status.owned) scheduleDispatch();
  };
  const settingsStore = forgejoSettingsStore(defaultForgejoSettingsFile(options.home));
  const supervisor = createForgejoSupervisor({
    exec: options.exec,
    vault: options.vault,
    port,
    log: options.log,
    onStatus,
    resolveStorage,
    lfsMaxFileBytes: async () => (await settingsStore.load()).lfs?.maxFileBytes ?? null,
    // Theme K: read at each start. Off (the default) resolves to no plan, so the start is the loopback one.
    exposure: async () =>
      exposureResolve((await settingsStore.load()).exposure, {
        exec: options.exec,
        port,
        tlsDir: defaultExposureTlsDir((await layout()).forge),
      }),
  });
  runner = createRunnerSupervisor({
    exec: options.exec,
    vault: options.vault,
    forgeStatus: () => supervisor.status(),
    port,
    log: options.log,
    // LAN mode: this Mac's own runner trusts the local CA instead of speaking plain HTTP to a TLS forge (Theme K.6).
    localEndpoint: () => supervisor.exposure()?.local ?? null,
    // Theme E: opt-in and off by default until its live checks pass; read at each start.
    sandbox: async () => sandboxChoiceFromSettings(await settingsStore.load()),
    // Theme E: run artefacts under the storage root, refused while the root's volume is not mounted.
    resolveArtifactsRoot: async () => {
      const at = await layout();
      if (!(await storageVolumeOnline(at.root))) throw new Error(`The storage root ${at.root} is not mounted.`);
      return join(at.root, 'artifacts');
    },
    resolveRoot: async () => {
      const at = await layout();
      const offline = await storageOfflineFolders({ runner: at.runner });
      if (offline.length > 0) throw new Error(storageOfflineMessage(offline) as string);
      return at.runner;
    },
  });
  /** An admin client for the forge as this Mac reaches it: loopback HTTP, or LAN HTTPS with the local CA pinned. */
  const adminApi = async () => {
    const token = await options.vault.read('forge-accounts', forgeAccountKey(port));
    if (!token.ok) return null;
    const local = supervisor.exposure()?.local;
    return createForgejoAdminApi(local ? { baseUrl: local.baseUrl, token: token.value, fetch: local.fetch } : { baseUrl: `http://127.0.0.1:${port}/`, token: token.value });
  };

  // Theme L.6: the Mac jobs go to, read from settings on each tick (absent: this Mac, as before). A remote Mac dials
  // the forge at the URL Theme K's exposure gives other machines; with no exposure there is nothing it can reach.
  let remoteMac: string | null = null;
  const refreshTarget = async (): Promise<void> => {
    remoteMac = (await settingsStore.load().catch(() => null))?.hostRunner?.remoteMac ?? null;
  };
  const target = hostTargetSink({ exec: options.exec, dispatchDir: HOST_RUNNER_DISPATCH_DIR, remoteMac: () => remoteMac });
  const hostDispatcher = createHostDispatcher({
    api: async (): Promise<HostDispatchApi | null> => {
      const api = await adminApi();
      if (!api?.waitingJobs || !api.runDetail || !api.collaboratorPermission || !api.registerEphemeralRunner) return null;
      return api as HostDispatchApi;
    },
    trustedRepos: async () => {
      await refreshTarget();
      return (await settingsStore.load()).hostRunner?.trustedRepos ?? [];
    },
    sink: target.sink,
    instanceUrl: () => {
      if (supervisor.status().state !== 'running') return null;
      if (remoteMac !== null) return supervisor.exposure()?.url ?? null;
      return supervisor.exposure()?.local?.baseUrl ?? `http://127.0.0.1:${port}/`;
    },
    // Theme L.5: the local toolchain's inventory. A remote Mac's is not read from here, so its jobs get no findings.
    toolchain: () => (remoteMac === null ? { protoHome: join(HOST_RUNNER_INSTALL_ROOT, 'toolchain', 'proto'), inventory: () => hostRunner.inventory() } : null),
    ...(options.log ? { log: options.log } : {}),
  });
  const hostRunner = createHostRunnerHost({
    exec: options.exec,
    gitRoot: async () => (await layout()).root,
    owner: userInfo().username,
    ownerHome: options.home ?? homedir(),
    settings: () => settingsStore.load(),
    dispatcher: hostDispatcher,
    target: () =>
      remoteMac === null
        ? { kind: 'local' }
        : {
            kind: 'remote',
            remoteMac,
            ...(supervisor.exposure() ? {} : { note: 'The forge is reachable from this Mac only: turn on reachability (Tailscale or LAN) so the remote Mac can reach it.' }),
          },
  });

  // Theme J.3: a forge on an external volume is watched while it runs; when the volume goes, the forge is stopped
  // (its data would otherwise be written to a stale mount point), and when it comes back the forge starts again.
  // A forge whose folders are all on the startup disk (every default install) arms no watch.
  async function armWatch(): Promise<void> {
    const at = await layout().catch(() => null);
    if (at === null || [at.forge, at.lfs].every((p) => storageVolumeOf(p) === null)) return;
    watch = setTimer(() => {
      watch = null;
      void (async () => {
        const blocked = await storage.blocked(['forge', 'lfs']).catch(() => null);
        const offline = blocked?.startsWith('volume offline') ? blocked : null;
        const status = supervisor.status();
        if (offline && status.state === 'running' && status.owned) {
          options.log?.(`forge-host: ${offline}; stopping the forge`);
          stoppedForOffline = true;
          await lifecycle.stop().catch(() => undefined);
        } else if (!offline && stoppedForOffline) {
          stoppedForOffline = false;
          options.log?.('forge-host: storage volume is back; starting the forge');
          await lifecycle.start().catch(() => undefined);
          return; // a running forge re-arms the watch through onStatus
        }
        if (stoppedForOffline || (supervisor.status().state === 'running' && supervisor.status().owned)) void armWatch();
      })();
    }, storageWatchMs);
  }
  const lifecycle = createForgejoLifecycle({
    supervisor,
    settings: settingsStore,
    exec: options.exec,
    log: options.log,
  });
  return {
    lifecycle,
    runners: runner as RunnerSupervisor,
    async quit() {
      if (watch !== null) clearTimer(watch);
      watch = null;
      if (dispatchTimer !== null) clearTimer(dispatchTimer);
      dispatchTimer = null;
      stoppedForOffline = false;
      const stopped = await lifecycle.quit().catch(() => false);
      // The forge went down with this app: wait for its runner too (the sync above only queued the stop).
      if (stopped) await (runner as RunnerSupervisor).stop().catch(() => undefined);
    },
    port: {
      rows: () => lifecycle.rows(),
      start: () => lifecycle.start(),
      stop: () => lifecycle.stop(),
      settings: () => lifecycle.settings(),
      // Theme J: the root and the per-category volumes change only through a verified move (J.4), never a plain
      // save: pointing the forge at an empty folder would look like data loss. Everything else saves as before.
      saveSettings: async (settings) => {
        const current = (await settingsStore.load()).storage;
        const { root, volumes, moving } = current ?? {};
        const minFreeBytes = settings.storage?.minFreeBytes;
        const storage = { ...(root ? { root } : {}), ...(volumes ? { volumes } : {}), ...(minFreeBytes ? { minFreeBytes } : {}), ...(moving ? { moving } : {}) };
        const { storage: _ignored, ...rest } = settings;
        return lifecycle.saveSettings(Object.keys(storage).length > 0 ? { ...rest, storage } : rest);
      },
      async exposure(): Promise<ForgeHostExposureStatus | undefined> {
        const plan = supervisor.exposure();
        if (!plan) return undefined;
        return {
          mode: plan.mode,
          url: plan.url,
          sshUrl: plan.sshUrl,
          ...(plan.tls ? { caFingerprint: plan.tls.caFingerprint } : {}),
          ...(plan.trustSteps ? { trustSteps: [...plan.trustSteps] } : {}),
          advice: [...plan.advice],
        };
      },
      async createUser(username, email) {
        if (!supervisor.exposure()) return failure('Turn on “Reachable from other machines” first: accounts are for people who can reach the forge.');
        const api = await adminApi();
        if (!api) return failure('The forge’s admin token is not in the vault.');
        const password = randomBytes(18).toString('base64url');
        const created = await api.createUser({ username, email, password });
        return created.ok ? ok({ username, password, signInUrl: supervisor.exposure()?.url ?? '' }) : created;
      },
      hostRunner: () => hostRunner.status(),
      hostRunnerSetup: () => hostRunner.setup(),
      async remoteRunnerSetup(owner, repo) {
        const plan = supervisor.exposure();
        if (!plan) return failure('Turn on “Reachable from other machines” first: a runner on another machine needs the exposed URL.');
        const api = await adminApi();
        if (!api) return failure('The forge’s admin token is not in the vault.');
        const token = await api.repoRegistrationToken(owner, repo);
        if (!token.ok) return token;
        return ok({
          instance: plan.url,
          steps: [
            ...(plan.trustSteps ? ['First trust the forge’s certificate authority on that machine:', ...plan.trustSteps] : []),
            `forgejo-runner register --no-interactive --instance ${plan.url} --token ${token.value} --name ${owner}-${repo}-remote --labels ${RUNNER_LABELS.join(',')}`,
            'forgejo-runner daemon',
            `The token is scoped to ${owner}/${repo} only and is shown once; it registers one runner.`,
          ],
        });
      },
      importMirrors: async (keys) => {
        // Theme J: an import writes the forge's repos and LFS objects; offline or low space refuses it, and says so.
        const blocked = await storage.blocked(['forge', 'lfs']);
        if (blocked !== null) throw new Error(`Import refused: ${blocked}.`);
        return importMirrorsToForgejo({
          configFile: options.configFile,
          home: options.home,
          keys,
          adminLogin: FORGE_ADMIN_LOGIN,
          lfsMaxRepoBytes: async () => (await settingsStore.load()).lfs?.maxRepoBytes ?? null,
          forge: async () => {
            const url = lifecycle.url();
            if (url === null) return null;
            const token = await options.vault.read('forge-accounts', forgeAccountKey(port));
            if (!token.ok) throw new Error(`The forge's admin token is ${token.kind} in the vault.`);
            const local = supervisor.exposure()?.local;
            return local ? { forgeUrl: url, token: token.value, fetch: local.fetch, caCertPath: local.caCertPath } : { forgeUrl: url, token: token.value };
          },
        });
      },
    },
  };
}
