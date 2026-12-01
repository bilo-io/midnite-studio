import { join } from 'node:path';

import { createMirrorHost, forgeHostMain, type ForgejoHost, type MirrorHost } from '@midnite/studio-feature-forge-host/main';
import { createIpcContext, type IpcContextElectron } from '@midnite/studio-runtime';

export type GitHostElectron = IpcContextElectron & { userData: string; home: string; warn: (message: string) => void };

/** Where Midnite Git keeps its mirror selection and run state. */
export const mirrorsFile = (userData: string): string => join(userData, 'mirrors.json');

/**
 * Midnite Git's main composition (Phase 119 Theme C, first slice): forge-host's `forgeHost` channel over the
 * app's own `mirrors.json`, and the mirror host that schedules from that file. The host resolves no forge
 * adapter yet (`null`: refs only) — metadata needs the forge feature's accounts, which join with Theme F — and
 * the picker offers no open or reachable repos yet for the same reason, so a repo is added by URL.
 * Returns the mirror host so the app starts it after the window settles and stops it on quit.
 *
 * `forge` is the local forge (Phase 119 Theme B), composed by the caller over the vault host: its lifecycle feeds
 * the dashboard's runtime and forge rows and its runner the runners row. Absent, those rows read `not-set-up`.
 */
export function registerGitHost(el: GitHostElectron, forge?: ForgejoHost): MirrorHost {
  const configFile = mirrorsFile(el.userData);
  const mirrors = createMirrorHost({ configFile, home: el.home, warn: el.warn, resolve: async () => null });
  forgeHostMain.register(createIpcContext(el), {
    configFile,
    home: el.home,
    // A saved selection may make repos due now (a new repo has never run) or change the interval: `reschedule`
    // runs only what is due and re-arms the timer, keeping the abort signal `stop()` cancels on quit. Before
    // the delayed first `start()` it does nothing, so the window still settles first.
    onSelectionSaved: () => void mirrors.reschedule(),
    ...(forge ? { forge: forge.port, runners: forge.runners } : {}),
  });
  return mirrors;
}
