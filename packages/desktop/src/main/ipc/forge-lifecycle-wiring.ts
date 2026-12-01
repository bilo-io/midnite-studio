import { homedir } from 'node:os';
import { join } from 'node:path';

import { createContainerExec, createForgejoHost, type ForgeHostVault, type ForgejoHost } from '@midnite/studio-feature-forge-host/main';

import { defaultLogger } from '../log';

/** Let the window and the first poll settle before a launch start pulls or boots a container. */
export const FORGE_LAUNCH_DELAY_MS = 10_000;
/** Quit waits this long for the forge and its runner to stop (Forgejo's own grace period is 10 s), then lets go. */
export const FORGE_QUIT_BUDGET_MS = 15_000;

/**
 * Studio's local forge (Phase 119 Theme B): the forge-host lifecycle and runner over Studio's own vault and
 * `mirrors.json`, logging through the one log seam. `index.ts` launches it after the window settles and awaits
 * `forgeQuitWithin` in the terminal flush on quit; `port` and `runners` are what `forgeHostMain` takes as
 * `forge` and `runners` where Studio mounts it (`studioForgejoHost()`).
 */
export function createStudioForgejoHost(userData: string, vault: ForgeHostVault, home: string = homedir()): ForgejoHost {
  current = createForgejoHost({
    exec: createContainerExec(),
    vault,
    configFile: join(userData, 'mirrors.json'),
    home,
    log: (line) => defaultLogger.info(line),
  });
  return current;
}

let current: ForgejoHost | null = null;
let mounted = false;

/**
 * Studio's forge once main has composed it (after the vault), else null — for whoever registers `forgeHostMain`
 * in Studio, which passes `port` as `forge` and `runners` as `runners`. Taking it marks the forge as having a
 * screen: until something does, Studio never launches a container the user could not see or stop.
 */
export function mountStudioForgejoHost(): ForgejoHost | null {
  if (current !== null) mounted = true;
  return current;
}

/** Whether Studio shows the forge anywhere (its dashboard is mounted), so a launch start is allowed. */
export const studioForgeMounted = (): boolean => mounted;

/** `host.quit()`, bounded: a hung runtime CLI must not hold the app open. Never rejects. */
export function forgeQuitWithin(host: Pick<ForgejoHost, 'quit'>, ms: number = FORGE_QUIT_BUDGET_MS): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
    void host
      .quit()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}
