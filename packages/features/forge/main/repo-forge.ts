import {
  isSupportedForgeKind,
  pickForgeRemote,
  type Forge,
  type ForgeCliStatus,
  type ForgeOrigin,
  type Remote,
} from '@midnite/studio-shared';

import type { ForgeAdapter } from './adapter';
import { createMultiForgeCommitRuns } from './commit-runs';
import { activeAccountFor } from './forge-accounts';
import { adapterFor } from './registry';

/**
 * Which forge a repository belongs to — the composer's port (Phase 113 Theme O).
 *
 * The forge identity is resolved in main, never sent by a renderer: the only
 * thing that crosses IPC is a `repoId`, and main turns it into an owner/repo
 * pair from the repository's own remotes. *How* it reads them is the
 * composer's business — Studio runs `git config` through git-engine over its
 * repo registry; Coder reads `.git/config` read-only over its own list
 * ({@link readGitConfigRemotes}). Both hand this module the remotes, and
 * {@link forgeFromRemotes} picks the forge the same way for both.
 */
export type RepoRemotesResolver = (repoId: string) => Promise<readonly Remote[] | null>;

let resolveRemotes: RepoRemotesResolver = async () => null;

/** Installed by `forgeMain.register` from the composer's `remotes` port. */
export function configureRepoRemotes(next: RepoRemotesResolver): void {
  resolveRemotes = next;
}

/** The supported forge among `remotes` (origin first), or null. */
export function forgeFromRemotes(remotes: readonly Remote[]): Forge | null {
  const forge = pickForgeRemote(remotes)?.forge ?? null;
  // A NAS path or Gerrit host is not a failure to report — it is a repository
  // this feature has nothing to say about until an adapter exists for its kind.
  return forge !== null && isSupportedForgeKind(forge.kind) ? forge : null;
}

export async function repoForge(repoId: string): Promise<Forge | null> {
  const remotes = await resolveRemotes(repoId);
  return remotes ? forgeFromRemotes(remotes) : null;
}

/**
 * Every supported forge a repository's remotes point at, the primary first (Phase 119 Theme F: an
 * `origin` on GitHub and a `midnite` remote on the local forge are two forges for one repository).
 * Distinct by kind, host and project, so a remote listed twice (or a fetch/push pair) counts once.
 */
export function forgesFromRemotes(remotes: readonly Remote[]): Forge[] {
  const forges: Forge[] = [];
  const seen = new Set<string>();
  const add = (forge: Forge | null | undefined) => {
    if (!forge || !isSupportedForgeKind(forge.kind)) return;
    const key = `${forge.kind}|${forge.host}|${forge.owner}|${forge.repo}`.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    forges.push(forge);
  };
  add(pickForgeRemote(remotes)?.forge);
  for (const remote of remotes) add(remote.forge);
  return forges;
}

export async function repoForges(repoId: string): Promise<Forge[]> {
  const remotes = await resolveRemotes(repoId);
  return remotes ? forgesFromRemotes(remotes) : [];
}

/** What a listed item says about where it lives: set only when the repository has more than one forge. */
export function originOf(forge: Forge, forges: readonly Forge[]): ForgeOrigin | null {
  return forges.length > 1 ? { kind: forge.kind, host: forge.host } : null;
}

/** No supported forge remote at all — a permanent, non-error condition for a repo. */
const NO_FORGE = 'This repository has no supported forge remote.';

/**
 * The reason code an unavailable repo reports. Reuses `not-installed`
 * deliberately rather than growing a fourth arm: from the sidebar's point of
 * view "there is nothing here to show" is one state, and the `hint` carries
 * the difference in words.
 */
export const noForgeStatus = (): ForgeCliStatus => ({
  reason: 'not-installed',
  binPath: null,
  hint: NO_FORGE,
});

/**
 * The one place a `repoId` becomes a `{forge, adapter}` pair — `registry.ts`'s
 * single dispatch point plus the active account for the forge's host. Exported
 * for the composer's workflow gates and executors, which need exactly this
 * pair from a `repoId` alone.
 */
export async function resolveAdapter(
  repoId: string,
  /** Which of the repository's forges, by host; omitted is the primary one. A host it does not have is `null`, never a guess. */
  forgeHost?: string,
): Promise<{ forge: Forge; adapter: ForgeAdapter } | null> {
  const forges = await repoForges(repoId);
  const forge = forgeHost === undefined ? forges[0] : forges.find((f) => f.host.toLowerCase() === forgeHost.toLowerCase());
  if (!forge) return null;
  return pairFor(forge);
}

async function pairFor(forge: Forge): Promise<{ forge: Forge; adapter: ForgeAdapter } | null> {
  const account = await activeAccountFor(forge);
  const adapter = adapterFor(forge, account);
  return adapter ? { forge, adapter } : null;
}

/** Every forge of the repository with its adapter (a forge with no adapter is left out), primary first. */
export async function resolveAdapters(
  repoId: string,
): Promise<{ forge: Forge; adapter: ForgeAdapter; origin: ForgeOrigin | null }[]> {
  const forges = await repoForges(repoId);
  const pairs = await Promise.all(forges.map((forge) => pairFor(forge)));
  return pairs.flatMap((pair) => (pair ? [{ ...pair, origin: originOf(pair.forge, forges) }] : []));
}

/**
 * The graph CI column's batched lookup — one instance for the process, so its
 * per-sha cache and the shared recent listing outlive any one request.
 */
export const commitRuns = createMultiForgeCommitRuns({
  resolveAll: resolveAdapters,
  noForge: noForgeStatus,
});

/** Test seam — the resolver is module state. */
export function __resetRepoRemotesForTests(): void {
  resolveRemotes = async () => null;
}
