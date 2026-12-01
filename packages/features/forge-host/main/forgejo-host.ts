import { createForgejoLifecycle, type ForgejoLifecycle } from './container/forgejo-lifecycle';
import { FORGE_ADMIN_LOGIN, forgeAccountKey, DEFAULT_FORGE_PORT } from './container/forgejo-config';
import type { ForgeHostVault } from './container/forgejo-secrets';
import { defaultForgejoSettingsFile, forgejoSettingsStore } from './container/forgejo-settings';
import { createForgejoSupervisor } from './container/forgejo-supervisor';
import type { ContainerExec } from './container/exec-port';
import { importMirrorsToForgejo } from './forgejo-import';
import type { ForgeHostForgePort } from './host-main';

export type ForgejoHostOptions = {
  exec: ContainerExec;
  vault: ForgeHostVault;
  /** The app's `mirrors.json`, the list an import reads. */
  configFile: string;
  home?: string;
  /** One line per lifecycle step, for the app's log seam (never a secret). */
  log?: (line: string) => void;
};

export type ForgejoHost = { lifecycle: ForgejoLifecycle; port: ForgeHostForgePort };

/**
 * The local forge as one app composes it (Phase 119 Theme B): the supervisor, the lifecycle over it with the
 * shared `~/Midnite/Git/settings.json`, and the mirror import — handed to `forgeHostMain` as its `forge` port.
 * Studio and Midnite Git both call this; the supervisor's adoption rule keeps it to one container per Mac.
 */
export function createForgejoHost(options: ForgejoHostOptions): ForgejoHost {
  const port = DEFAULT_FORGE_PORT;
  const supervisor = createForgejoSupervisor({ exec: options.exec, vault: options.vault, port, log: options.log });
  const lifecycle = createForgejoLifecycle({
    supervisor,
    settings: forgejoSettingsStore(defaultForgejoSettingsFile(options.home)),
    exec: options.exec,
    log: options.log,
  });
  return {
    lifecycle,
    port: {
      rows: () => lifecycle.rows(),
      start: () => lifecycle.start(),
      stop: () => lifecycle.stop(),
      settings: () => lifecycle.settings(),
      saveSettings: (settings) => lifecycle.saveSettings(settings),
      importMirrors: (keys) =>
        importMirrorsToForgejo({
          configFile: options.configFile,
          home: options.home,
          keys,
          adminLogin: FORGE_ADMIN_LOGIN,
          forge: async () => {
            const url = lifecycle.url();
            if (url === null) return null;
            const token = await options.vault.read('forge-accounts', forgeAccountKey(port));
            if (!token.ok) throw new Error(`The forge's admin token is ${token.kind} in the vault.`);
            return { forgeUrl: url, token: token.value };
          },
        }),
    },
  };
}
