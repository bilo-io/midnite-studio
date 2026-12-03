import { join } from 'node:path';

import {
  adoptLegacyMirrorConfig,
  createDrillHost,
  createMirrorHost,
  createSharedMirrorHost,
  forgeHostMain,
  loadMirrorConfig,
  mirrorKey,
  ghMirrorCandidates,
  nodeExecPort,
  sharedMirrorFiles,
  type ForgejoHost,
  type SharedMirrorHost,
} from '@midnite/studio-feature-forge-host/main';
import { forgeMain, type RepoRemotesResolver } from '@midnite/studio-feature-forge/main';
import { parseRemoteUrl } from '@midnite/studio-git-engine';
import { createIpcContext, type IpcContextElectron } from '@midnite/studio-runtime';

export type GitHostElectron = IpcContextElectron & {
  userData: string;
  home: string;
  /** The runtime's data directory, shared with Studio: the one `mirrors.json` and its lease live under it. */
  runtimeDirectory: string;
  warn: (message: string) => void;
};

/** Where Midnite Git kept its mirror selection before it was shared with Studio; adopted once, then unread. */
export const mirrorsFile = (userData: string): string => join(userData, 'mirrors.json');

/** What the app's main drives: the shared scheduler, behind its lease, plus the one-time adoption of the old file. */
export type GitMirrorHost = Pick<SharedMirrorHost, 'stop' | 'holding' | 'poll'> & { start: () => Promise<void> };

/**
 * Midnite Git's main composition (Phase 119 Theme C): forge-host's `forgeHost` channel over the machine's one
 * shared `mirrors.json` (`<runtime>/git/`, which Studio reads too), and the mirror host behind the shared
 * lease — whichever of Studio and Midnite Git takes the lease first runs the scheduler; the other answers the
 * picker and the dashboard and takes over when the holder quits. The host resolves no forge adapter yet
 * (`null`: refs only): metadata needs the forge feature's accounts, which join with Theme F. When Studio holds
 * the lease its scheduler mirrors with Studio's accounts, metadata included.
 *
 * `forge` is the local forge (Phase 119 Theme B), composed by the caller over the vault host: its lifecycle feeds
 * the dashboard's runtime and forge rows and its runner the runners row. Absent, those rows read `not-set-up`.
 * The picker offers what `gh` can reach (`ghMirrorCandidates`), since the forge accounts stay in Studio's vault.
 */
export function registerGitHost(el: GitHostElectron, forge?: ForgejoHost): GitMirrorHost {
  const { configFile, lockFile } = sharedMirrorFiles(el.runtimeDirectory);
  // The old per-app file is copied in at once, so the first picker read already shows it.
  const adopted = adoptLegacyMirrorConfig(configFile, mirrorsFile(el.userData)).catch((e: unknown) =>
    el.warn(`mirrors.json adopt: ${e instanceof Error ? e.message : String(e)}`),
  );
  // The forge feature's Reviews and Actions (Theme C): a mirror's key (`host/owner/repo`) is its repoId, and its
  // remotes are the one URL `mirrors.json` holds for it. GitHub reads go through `gh`; accounts for the other forges
  // stay in Studio's vault, which this app does not read, so those kinds answer as signed out.
  forgeMain.register(createIpcContext(el), { remotes: mirrorRemotes(configFile), syncGhAuthSwitch: () => false });
  const drill = createDrillHost({ configFile, home: el.home, warn: el.warn });
  const mirrors = createMirrorHost({ configFile, home: el.home, warn: el.warn, drill, resolve: async () => null });
  const shared = createSharedMirrorHost({ host: mirrors, configFile, lockFile, owner: 'git', warn: el.warn });
  forgeHostMain.register(createIpcContext(el), {
    configFile,
    lockFile,
    home: el.home,
    drill,
    mirrorsIdle: () => mirrors.idle(),
    // The picker's candidates: the repos the signed-in `gh` user can reach (this app holds no forge accounts).
    candidates: ghMirrorCandidates(nodeExecPort),
    // A saved selection may make repos due now or change the interval: the holder re-runs what is due; a
    // follower does nothing here, because the holder sees the file change on its next lease poll.
    onSelectionSaved: () => void shared.reschedule(),
    ...(forge ? { forge: forge.port, runners: forge.runners } : {}),
  });
  return {
    start: async () => {
      await adopted;
      await shared.start();
    },
    stop: shared.stop,
    holding: shared.holding,
    poll: shared.poll,
  };
}

/** The forge feature's remotes port over `mirrors.json`: a mirror's key resolves to its origin, nothing else does. */
export function mirrorRemotes(configFile: string): RepoRemotesResolver {
  return async (repoId) => {
    const config = await loadMirrorConfig(configFile);
    const repo = config.repos.find((r) => mirrorKey(r) === repoId);
    if (!repo) return null;
    return [{ name: 'origin', fetchUrl: repo.url, pushUrl: repo.url, forge: parseRemoteUrl(repo.url) }];
  };
}
