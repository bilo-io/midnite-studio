import { randomBytes } from 'node:crypto';

import { failure, ok, type ForgeHostExposureStatus } from '@midnite/studio-shared';

import { defaultExposureTlsDir, exposureResolve } from './expose/expose-plan';
import { createForgejoLifecycle, type ForgejoLifecycle } from './container/forgejo-lifecycle';
import { FORGE_ADMIN_LOGIN, forgeAccountKey, DEFAULT_FORGE_PORT, defaultForgeRoot } from './container/forgejo-config';
import type { ForgeHostVault } from './container/forgejo-secrets';
import { defaultForgejoSettingsFile, forgejoSettingsStore } from './container/forgejo-settings';
import { createForgejoSupervisor, type ForgejoStatus } from './container/forgejo-supervisor';
import type { ContainerExec } from './container/exec-port';
import { importMirrorsToForgejo } from './forgejo-import';
import { RUNNER_LABELS } from './runner/runner-config';
import { createForgejoAdminApi } from './runner/forgejo-admin-api';
import type { ForgeHostForgePort } from './host-main';
import { createRunnerSupervisor, type RunnerSupervisor } from './runner/runner-supervisor';

export type ForgejoHostOptions = {
  exec: ContainerExec;
  vault: ForgeHostVault;
  /** The app's `mirrors.json`, the list an import reads. */
  configFile: string;
  home?: string;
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
  const settingsStore = forgejoSettingsStore(defaultForgejoSettingsFile(options.home));
  const supervisor = createForgejoSupervisor({
    exec: options.exec,
    vault: options.vault,
    port,
    log: options.log,
    onStatus: follow,
    lfsMaxFileBytes: async () => (await settingsStore.load()).lfs?.maxFileBytes ?? null,
    // Theme K: read at each start. Off (the default) resolves to no plan, so the start is the loopback one.
    exposure: async () =>
      exposureResolve((await settingsStore.load()).exposure, {
        exec: options.exec,
        port,
        tlsDir: defaultExposureTlsDir(defaultForgeRoot()),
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
  });
  /** An admin client for the forge as this Mac reaches it: loopback HTTP, or LAN HTTPS with the local CA pinned. */
  const adminApi = async () => {
    const token = await options.vault.read('forge-accounts', forgeAccountKey(port));
    if (!token.ok) return null;
    const local = supervisor.exposure()?.local;
    return createForgejoAdminApi(local ? { baseUrl: local.baseUrl, token: token.value, fetch: local.fetch } : { baseUrl: `http://127.0.0.1:${port}/`, token: token.value });
  };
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
      const stopped = await lifecycle.quit().catch(() => false);
      // The forge went down with this app: wait for its runner too (the sync above only queued the stop).
      if (stopped) await (runner as RunnerSupervisor).stop().catch(() => undefined);
    },
    port: {
      rows: () => lifecycle.rows(),
      start: () => lifecycle.start(),
      stop: () => lifecycle.stop(),
      settings: () => lifecycle.settings(),
      saveSettings: (settings) => lifecycle.saveSettings(settings),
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
      importMirrors: (keys) =>
        importMirrorsToForgejo({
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
        }),
    },
  };
}
