import { join } from 'node:path';

import { runtimeDataDirectory } from '@midnite/studio-runtime';

/** The identity the launcher's stub will stamp once Theme H lists the app (`apps/launcher/src/main/bundles/layout.ts`). */
export const GIT_NAME = 'Midnite Git';
export const GIT_BUNDLE_ID = 'io.bilo.midnite-git';

/** Env a headless proof sets: where userData goes, and "quit after the window is ready". */
export const SMOKE_ENV = 'MIDNITE_GIT_SMOKE';
export const USER_DATA_ENV = 'MIDNITE_GIT_USER_DATA';
/** What a smoke run prints once the window has loaded `index.html`. */
export const SMOKE_READY_LINE = 'midnite-git:ready';

/**
 * Midnite Git's own userData: `<appData>/Midnite Runtime/apps/git`, under the runtime's data directory, where
 * its `mirrors.json` lives. `override` is for a throwaway run, never a default.
 */
export function gitUserData(appData: string, override?: string): string {
  if (override !== undefined && override !== '') return override;
  return join(runtimeDataDirectory(appData), 'apps', 'git');
}

/** Where the runtime vault host's socket lives — the runtime's data directory (a throwaway run's `override/runtime`). */
export function gitVaultDirectory(appData: string, override?: string): string {
  if (override !== undefined && override !== '') return join(override, 'runtime');
  return runtimeDataDirectory(appData);
}

export const isSmoke = (env: NodeJS.ProcessEnv): boolean => env[SMOKE_ENV] === '1';
