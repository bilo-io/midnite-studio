import { join } from 'node:path';

import { runtimeDataDirectory } from '@midnite/studio-runtime';

/** The identity the launcher's stub stamps (`apps/launcher/src/main/bundles/layout.ts`). */
export const GAMEDEV_NAME = 'Midnite GameDev';
export const GAMEDEV_BUNDLE_ID = 'io.bilo.midnite-gamedev';

/** Env a headless proof sets: where userData goes, and "quit after the window is ready". */
export const SMOKE_ENV = 'MIDNITE_GAMEDEV_SMOKE';
export const USER_DATA_ENV = 'MIDNITE_GAMEDEV_USER_DATA';
/** What a smoke run prints once the window has loaded `index.html`. */
export const SMOKE_READY_LINE = 'midnite-gamedev:ready';

/**
 * GameDev's own userData: `<appData>/Midnite Runtime/apps/gamedev`, under the runtime's data directory
 * rather than a per-app name beside it. `override` is for a throwaway run, never a default.
 */
export function gamedevUserData(appData: string, override?: string): string {
  if (override !== undefined && override !== '') return override;
  return join(runtimeDataDirectory(appData), 'apps', 'gamedev');
}

export const isSmoke = (env: NodeJS.ProcessEnv): boolean => env[SMOKE_ENV] === '1';

/**
 * Where the runtime host serves the vault: the runtime's data directory (shared by the suite), never GameDev's
 * userData. A throwaway run keeps it inside its own override directory, so a proof can never reach a real
 * profile or a real host.
 */
export function gamedevVaultDirectory(appData: string, override?: string): string {
  if (override !== undefined && override !== '') return join(override, 'runtime');
  return runtimeDataDirectory(appData);
}
