import { forgeFromRemotes, listForgeAccounts, listReachableRepos, readGitConfigRemotes } from '@midnite/studio-feature-forge/main';
import {
  forgeHostMain,
  type ForgeHostForgePort,
  type ForgeHostRunnersPort,
  type ForgejoHost,
  type MirrorCandidates,
  type MirrorConfigRepo,
  type ReachableGroup,
} from '@midnite/studio-feature-forge-host/main';
import type { FeatureMainContext } from '@midnite/studio-runtime';
import type { ForgeAccount, ReachableReposResult, Remote } from '@midnite/studio-shared';

import { shell } from 'electron';

import { listRepos } from '../repo-registry';
import { handle, handleBare, handleSend } from './handle';
import { mountStudioForgejoHost } from './forge-lifecycle-wiring';
import { resolveFailoverTarget, type StudioMirrorHost } from './mirror-host-wiring';

/** Where the picker's candidates come from in Studio, injectable for tests. */
export type MirrorCandidatePorts = {
  /** The repos Studio has open. */
  repos: () => Promise<readonly { path: string }[]>;
  remotes: (repoPath: string) => Promise<Remote[]>;
  accounts: () => Promise<readonly ForgeAccount[]>;
  reachable: (account: ForgeAccount) => Promise<ReachableReposResult>;
};

const realPorts: MirrorCandidatePorts = {
  repos: listRepos,
  remotes: readGitConfigRemotes,
  accounts: listForgeAccounts,
  reachable: listReachableRepos,
};

/** An open repo's mirror candidate: the forge remote the forge feature itself picks (origin first), by its fetch URL. */
async function openCandidate(path: string, ports: MirrorCandidatePorts): Promise<MirrorConfigRepo | null> {
  const remotes = await ports.remotes(path);
  const forge = forgeFromRemotes(remotes);
  if (forge === null) return null;
  const remote = remotes.find((r) => r.forge?.host === forge.host && r.forge.owner === forge.owner && r.forge.repo === forge.repo);
  return remote ? { host: forge.host, owner: forge.owner, repo: forge.repo, url: remote.fetchUrl } : null;
}

/** Every open repo with a forge remote. Cheap (a config read per repo), so it is read fresh on every picker open. */
export async function studioOpenCandidates(ports: MirrorCandidatePorts = realPorts): Promise<MirrorConfigRepo[]> {
  return ports
    .repos()
    .then((repos) => Promise.allSettled(repos.map((r) => openCandidate(r.path, ports))))
    .then((all) => all.flatMap((r) => (r.status === 'fulfilled' && r.value !== null ? [r.value] : [])))
    .catch((): MirrorConfigRepo[] => []);
}

/** Every repo each signed-in account can reach: a `gh repo list` or a paged API walk per account. */
export async function studioReachableCandidates(ports: MirrorCandidatePorts = realPorts): Promise<ReachableGroup[]> {
  return ports
    .accounts()
    .then((accounts) =>
      Promise.allSettled(
        accounts.map(async (a): Promise<ReachableGroup | null> => {
          const res = await ports.reachable(a);
          return res.ok ? { host: a.host, repos: res.repos } : null;
        }),
      ),
    )
    .then((all) => all.flatMap((r) => (r.status === 'fulfilled' && r.value !== null ? [r.value] : [])))
    .catch((): ReachableGroup[] => []);
}

/**
 * The mirror picker's candidates in Studio (Phase 119 Theme C): every open repo with a forge remote, and every
 * repo each signed-in account can reach. A repo or account that fails is left out, never the whole list — the
 * picker still shows what is configured. The picker's own guards drop anything unsafe as a mirror path.
 */
export async function studioMirrorCandidates(ports: MirrorCandidatePorts = realPorts): Promise<MirrorCandidates> {
  const [open, reachable] = await Promise.all([studioOpenCandidates(ports), studioReachableCandidates(ports)]);
  return { open, reachable };
}

/** How long a listing of reachable repos is reused: each one is a `gh repo list` or a paged API walk per account. */
export const MIRROR_CANDIDATES_TTL_MS = 5 * 60_000;

/** One listing at a time, reused for {@link MIRROR_CANDIDATES_TTL_MS}, so reopening the picker is instant. */
export function cachedCandidates<T>(load: () => Promise<T>, now: () => number = Date.now): () => Promise<T> {
  let cached: { at: number; value: Promise<T> } | null = null;
  return () => {
    if (cached === null || now() - cached.at > MIRROR_CANDIDATES_TTL_MS) {
      const value = load();
      cached = { at: now(), value };
      // A failed listing is not cached: the next open tries again.
      value.catch(() => {
        if (cached?.value === value) cached = null;
      });
    }
    return cached.value;
  };
}

const NOT_YET = 'The local forge is not ready yet: Studio composes it once the vault is open.';

/**
 * The local forge and its runners as forge-host's ports, resolved on each call (Phase 119 Theme B's
 * `mountStudioForgejoHost`): the channel registers at boot, before the vault is open and the forge composed, so
 * until then the rows read `not-set-up` and the ops answer that the forge is not ready — nothing launches.
 */
export function lazyStudioForgePorts(get: () => ForgejoHost | null = mountStudioForgejoHost): { forge: ForgeHostForgePort; runners: ForgeHostRunnersPort } {
  const notReady = async () => ({ ok: false as const, kind: 'error' as const, message: NOT_YET });
  return {
    forge: {
      rows: async () => get()?.port.rows() ?? { runtime: { state: 'not-set-up', theme: 'B' }, forge: { state: 'not-set-up', theme: 'B' } },
      start: async () => get()?.port.start() ?? notReady(),
      stop: async () => get()?.port.stop() ?? notReady(),
      settings: async () => get()?.port.settings() ?? { startMode: 'manual' },
      saveSettings: async (settings) => {
        const host = get();
        if (host === null) throw new Error(NOT_YET);
        return host.port.saveSettings(settings);
      },
      importMirrors: async (keys) => {
        const host = get();
        if (host === null) throw new Error(NOT_YET);
        return host.port.importMirrors(keys);
      },
      // Theme L: the host runner's section and setup. Absent until the forge is composed.
      hostRunner: async () => get()?.port.hostRunner?.(),
      hostRunnerSetup: async () => get()?.port.hostRunnerSetup?.() ?? notReady(),
      // Theme K: the reachability rows, accounts for other people and a remote runner's setup — passed through as
      // Midnite Git does (it hands over the host's ports as they are), so they never answer "no forge" here.
      exposure: async () => get()?.port.exposure?.(),
      createUser: async (username, email) => get()?.port.createUser?.(username, email) ?? notReady(),
      remoteRunnerSetup: async (owner, repo) => get()?.port.remoteRunnerSetup?.(owner, repo) ?? notReady(),
    },
    runners: {
      row: async () => get()?.runners.row() ?? { state: 'not-set-up', theme: 'D' },
      remove: async (id) => get()?.runners.remove(id) ?? notReady(),
      // Theme E: a repo's runs and a run's artefacts.
      runs: async (owner, repo) => get()?.runners.runs(owner, repo) ?? notReady(),
      downloadArtifacts: async (owner, repo, runId) => get()?.runners.downloadArtifacts(owner, repo, runId) ?? notReady(),
    },
  };
}

/**
 * Studio's composition of forge-host's `forgeHost` channel (Phase 119 Theme C), for the `git-host` rail view:
 * the same shared `mirrors.json` and lease as the mirror host (and as Midnite Git), the picker's candidates
 * from Studio's open repos and accounts, the OS Trash for a deleted mirror, and the local forge's ports.
 */
export function registerStudioForgeHost(mirrorHost: StudioMirrorHost): void {
  const ctx: FeatureMainContext = {
    ipc: { handle, handleBare, send: handleSend },
    emit: () => undefined,
    trashItem: (path) => shell.trashItem(path),
  };
  forgeHostMain.register(ctx, {
    configFile: mirrorHost.configFile,
    lockFile: mirrorHost.lockFile,
    // Open repos are read fresh (a repo opened a minute ago shows at once); the accounts' listings are cached.
    candidates: (() => {
      const reachable = cachedCandidates(() => studioReachableCandidates());
      return async () => ({ open: await studioOpenCandidates(), reachable: await reachable().catch((): ReachableGroup[] => []) });
    })(),
    onSelectionSaved: () => void mirrorHost.reschedule(),
    // The restore drill and failover (Theme G): the drill host the mirror scheduler also starts, and the adapter
    // for whichever host a replay writes to (the account for that host, exactly as a mirror run resolves one).
    drill: mirrorHost.drill,
    mirrorsIdle: mirrorHost.idle,
    failover: { resolveTarget: (url) => resolveFailoverTarget(url) },
    // The local forge (Theme B) and its runner (Theme D): the dashboard's runtime, forge and runners rows,
    // Start/Stop/Import, and Settings ▸ Midnite Git. Manual by default, so nothing starts on its own.
    ...lazyStudioForgePorts(),
  });
}
