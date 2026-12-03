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
import {
  configureForgeAccounts,
  createForgeAccountsStore,
  createForgeAccountVault,
  forgeMain,
  withVaultForgeAccounts,
  type ForgeAccountsStore,
  type RepoRemotesResolver,
} from '@midnite/studio-feature-forge/main';
import { parseRemoteUrl } from '@midnite/studio-git-engine';
import { createIpcContext, type IpcContextElectron, type VaultClient } from '@midnite/studio-runtime';
import { CHANNELS, schemas, type ForgeAccount, type Remote } from '@midnite/studio-shared';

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
  // With the local forge running, a mirror's remotes also name its copy there (Theme C: the views pointed at the
  // local forge), so Pull requests, Checks and Issues list both forges, each item tagged with where it lives.
  const remotes = mirrorRemotes(configFile, forge ? () => forge.lifecycle.url() : undefined);
  const ctx = createIpcContext(el);
  forgeMain.register(ctx, { remotes, syncGhAuthSwitch: () => false });
  // The Issues view (the tasks feature) reads a repository's remotes for its forge and name: the same resolver.
  ctx.ipc.handle(CHANNELS.remotesList, schemas.RemotesListRequest, async ({ repoId }) => (await remotes(repoId)) ?? [], () => []);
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

/** The remote name the local forge's copy goes under: the one Studio's mirror on push uses (Theme F). */
export const LOCAL_FORGE_REMOTE = 'midnite';

/**
 * The forge feature's remotes port over `mirrors.json`: a mirror's key resolves to its origin, nothing else does.
 * `localForgeUrl` (the running local forge's base URL, or null) adds the mirror's copy on it, where the import puts
 * it (`<forge>/<owner>/<repo>.git`), as a second remote: the forge feature then lists both forges. A copy not
 * imported yet shows as that one forge failing, by design: it never blanks the other. A mirror of the local forge
 * itself gets none.
 */
export function mirrorRemotes(configFile: string, localForgeUrl?: () => string | null): RepoRemotesResolver {
  return async (repoId) => {
    const config = await loadMirrorConfig(configFile);
    const repo = config.repos.find((r) => mirrorKey(r) === repoId);
    if (!repo) return null;
    const origin = parseRemoteUrl(repo.url);
    const remotes: Remote[] = [{ name: 'origin', fetchUrl: repo.url, pushUrl: repo.url, forge: origin }];
    const base = localForgeUrl?.() ?? null;
    // A mirror whose origin is the local forge itself gets no copy of itself; a Codeberg or Gitea mirror does.
    if (base !== null && !(origin !== null && LOOPBACK_HOST.test(origin.host))) {
      const url = `${base.replace(/\/+$/, '')}/${repo.owner}/${repo.repo}.git`;
      const local = parseRemoteUrl(url);
      if (local?.kind === 'forgejo') remotes.push({ name: LOCAL_FORGE_REMOTE, fetchUrl: url, pushUrl: url, forge: local });
    }
    return remotes;
  };
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;
const isLocalForgeAccount = (a: ForgeAccount): boolean => a.kind === 'forgejo' && LOOPBACK_HOST.test(a.host);

/**
 * Midnite Git's account registry: its own records plus the forge accounts the vault lets it see (Studio's
 * logins, and the local forge's admin token, which this app's forge supervisor stores). The local forge's
 * account is the active one when nothing is chosen or the choice is not a Forgejo account: the forge feature
 * acts as the active account for a matching host, and GitHub reads go through `gh` whatever is active, so this
 * points the views at the local forge without taking anything from the upstream lists.
 *
 * The override is for this session only: a save that still carries it writes the stored choice back, so the
 * file never ends up naming an adopted record, and a real switch (a different id) is saved as it is.
 */
export function preferLocalForgeAccount(store: ForgeAccountsStore): ForgeAccountsStore {
  let override: { stored: string | null; active: string } | null = null;
  return {
    load: async () => {
      const state = await store.load();
      override = null;
      const active = state.accounts.find((a) => a.id === state.activeAccountId);
      const local = state.accounts.find(isLocalForgeAccount);
      if (!local || active?.kind === 'forgejo') return state;
      override = { stored: state.activeAccountId, active: local.id };
      return { ...state, activeAccountId: local.id };
    },
    save: (state) =>
      store.save(override !== null && state.activeAccountId === override.active ? { ...state, activeAccountId: override.stored } : state),
  };
}

/** Configures the forge feature's accounts over the runtime vault (Coder's composition, with the local forge preferred). */
export function configureGitForgeAccounts(vault: VaultClient, userData: string): void {
  configureForgeAccounts(
    preferLocalForgeAccount(withVaultForgeAccounts(createForgeAccountsStore(userData), () => vault.keys('forge-accounts'))),
    createForgeAccountVault(vault),
  );
}

/**
 * Re-reads the accounts each time the local forge comes up: its admin token reaches the vault only after the
 * forge's first start, and the registry reads the vault's keys once per configure. Polls the lifecycle's URL
 * (a field read, no I/O) every `everyMs`; returns the stop.
 */
export function reloadAccountsOnForgeStart(url: () => string | null, reload: () => void, everyMs = 15_000): () => void {
  let up = url() !== null;
  const timer = setInterval(() => {
    const now = url() !== null;
    if (now && !up) reload();
    up = now;
  }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
