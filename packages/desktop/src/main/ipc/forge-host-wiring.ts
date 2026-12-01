import { forgeFromRemotes, listForgeAccounts, listReachableRepos, readGitConfigRemotes } from '@midnite/studio-feature-forge/main';
import { forgeHostMain, type MirrorCandidates, type MirrorConfigRepo, type ReachableGroup } from '@midnite/studio-feature-forge-host/main';
import type { FeatureMainContext } from '@midnite/studio-runtime';
import type { ForgeAccount, ReachableReposResult, Remote } from '@midnite/studio-shared';

import { shell } from 'electron';

import { listRepos } from '../repo-registry';
import { handle, handleBare, handleSend } from './handle';
import type { StudioMirrorHost } from './mirror-host-wiring';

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

/**
 * The mirror picker's candidates in Studio (Phase 119 Theme C): every open repo with a forge remote, and every
 * repo each signed-in account can reach. A repo or account that fails is left out, never the whole list — the
 * picker still shows what is configured. The picker's own guards drop anything unsafe as a mirror path.
 */
export async function studioMirrorCandidates(ports: MirrorCandidatePorts = realPorts): Promise<MirrorCandidates> {
  const [open, reachable] = await Promise.all([
    ports
      .repos()
      .then((repos) => Promise.allSettled(repos.map((r) => openCandidate(r.path, ports))))
      .then((all) => all.flatMap((r) => (r.status === 'fulfilled' && r.value !== null ? [r.value] : [])))
      .catch((): MirrorConfigRepo[] => []),
    ports
      .accounts()
      .then((accounts) => Promise.allSettled(accounts.map(async (a): Promise<ReachableGroup | null> => {
        const res = await ports.reachable(a);
        return res.ok ? { host: a.host, repos: res.repos } : null;
      })))
      .then((all) => all.flatMap((r) => (r.status === 'fulfilled' && r.value !== null ? [r.value] : [])))
      .catch((): ReachableGroup[] => []),
  ]);
  return { open, reachable };
}

/** How long a listing of reachable repos is reused: each one is a `gh repo list` or a paged API walk per account. */
export const MIRROR_CANDIDATES_TTL_MS = 5 * 60_000;

/** One listing at a time, reused for {@link MIRROR_CANDIDATES_TTL_MS}, so reopening the picker is instant. */
export function cachedCandidates(load: () => Promise<MirrorCandidates>, now: () => number = Date.now): () => Promise<MirrorCandidates> {
  let cached: { at: number; value: Promise<MirrorCandidates> } | null = null;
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

/**
 * Studio's composition of forge-host's `forgeHost` channel (Phase 119 Theme C), for the `git-host` rail view:
 * the same shared `mirrors.json` and lease as the mirror host (and as Midnite Git), the picker's candidates
 * from Studio's open repos and accounts, and the OS Trash for a deleted mirror.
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
    candidates: cachedCandidates(() => studioMirrorCandidates()),
    onSelectionSaved: () => void mirrorHost.reschedule(),
  });
}
