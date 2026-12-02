import { existsSync } from 'node:fs';

import type { ReachableRepo } from '@midnite/studio-shared';

import type { ExecPort } from './act/exec-port';
import type { MirrorCandidates } from './host-main';

/**
 * The mirror picker's candidates in Midnite Git (Phase 119 Theme C). The git app has no forge accounts of its own
 * (they live in Studio's vault, under Studio's grants), but `gh` is its own credential: the repos the signed-in
 * `gh` user can reach are listed with `gh repo list`, exactly as Studio lists a `gh`-delegated GitHub account. No
 * `gh`, or `gh` not signed in, is no candidates, never an error: the picker still shows the configured repos and
 * add-by-URL.
 *
 * argv only, never a shell. An app launched from the Finder has a bare `PATH`, so a Homebrew `gh` on disk is run by
 * its full path; otherwise the plain name.
 */
export const GH_CANDIDATE_PATHS = ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh'] as const;
const GH_LIST_ARGS = ['repo', 'list', '--json', 'nameWithOwner,url,isPrivate,pushedAt,defaultBranchRef', '--limit', '100'] as const;
const TIMEOUT_MS = 30_000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** `gh repo list --json …` rows as reachable repos; a row without a usable name or URL is skipped. */
export function parseGhRepoList(stdout: string): ReachableRepo[] {
  let payload: unknown;
  try {
    payload = JSON.parse(stdout);
  } catch {
    return [];
  }
  if (!Array.isArray(payload)) return [];
  const repos: ReachableRepo[] = [];
  for (const row of payload) {
    if (!isRecord(row)) continue;
    const fullName = typeof row['nameWithOwner'] === 'string' ? row['nameWithOwner'] : '';
    const url = typeof row['url'] === 'string' ? row['url'] : '';
    const slash = fullName.indexOf('/');
    if (slash <= 0 || slash === fullName.length - 1 || !url.startsWith('https://')) continue;
    const branch = isRecord(row['defaultBranchRef']) && typeof row['defaultBranchRef']['name'] === 'string' ? row['defaultBranchRef']['name'] : '';
    repos.push({
      owner: fullName.slice(0, slash),
      name: fullName.slice(slash + 1),
      fullName,
      url,
      webUrl: url,
      private: row['isPrivate'] === true,
      ...(typeof row['pushedAt'] === 'string' && row['pushedAt'] ? { updatedAt: row['pushedAt'] } : {}),
      ...(branch ? { defaultBranch: branch } : {}),
    });
  }
  return repos;
}

/** A listing is reused this long: each is a `gh repo list` of up to 100 repos, and the picker reads it on every open. */
export const GH_CANDIDATES_TTL_MS = 5 * 60_000;

/** Which `gh` to run: the first Homebrew install on disk, else the bare name (whatever `PATH` finds). One binary, one run. */
export function pickGh(exists: (path: string) => boolean): string {
  return GH_CANDIDATE_PATHS.slice(1).find((p) => exists(p)) ?? GH_CANDIDATE_PATHS[0];
}

/**
 * A listing is cached only when it found repos: "no gh" or "not signed in" is asked again on the next open, so
 * signing in to `gh` shows at once.
 */
export function ghMirrorCandidates(
  exec: Pick<ExecPort, 'run'>,
  now: () => number = Date.now,
  exists: (path: string) => boolean = existsSync,
): () => Promise<MirrorCandidates> {
  let cached: { at: number; value: Promise<MirrorCandidates> } | null = null;
  return () => {
    if (cached === null || now() - cached.at > GH_CANDIDATES_TTL_MS) {
      const value = listOnce(exec, pickGh(exists));
      const entry = { at: now(), value };
      cached = entry;
      void value.then((found) => {
        if (!found.reachable && cached === entry) cached = null;
      });
    }
    return cached.value;
  };
}

async function listOnce(exec: Pick<ExecPort, 'run'>, gh: string): Promise<MirrorCandidates> {
  const result = await exec.run(gh, GH_LIST_ARGS, { timeoutMs: TIMEOUT_MS }).catch(() => ({ exitCode: null, stdout: '', stderr: '' }));
  // Missing, timed out, not signed in or offline: nothing to offer this time.
  if (result.exitCode !== 0) return {};
  const repos = parseGhRepoList(result.stdout);
  return repos.length > 0 ? { reachable: [{ host: 'github.com', repos }] } : {};
}
