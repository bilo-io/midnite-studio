import { existsSync, renameSync } from 'node:fs';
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

/** Where the app was called Gamer: its userData until the rename to GameDev. */
export function legacyGamerUserData(appData: string): string {
  return join(runtimeDataDirectory(appData), 'apps', 'gamer');
}

/**
 * First run after the Gamer -> GameDev rename: moves `Midnite Runtime/apps/gamer` to `.../apps/gamedev`
 * when the new directory is absent, so games, keys and settings follow the rename. Does nothing when
 * the new directory already exists, when there is nothing to move, or for a throwaway override run.
 * Returns whether it moved.
 */
export function migrateLegacyUserData(appData: string, override?: string): boolean {
  if (override !== undefined && override !== '') return false;
  const from = legacyGamerUserData(appData);
  const to = gamedevUserData(appData);
  if (existsSync(to) || !existsSync(from)) return false;
  try {
    renameSync(from, to);
    return true;
  } catch {
    // Left in place: GameDev starts fresh rather than failing to launch.
    return false;
  }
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
