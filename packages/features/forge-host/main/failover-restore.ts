import { execGit, writeQueue } from '@midnite/studio-git-engine';
import type { ForgeHostRestoreResult } from '@midnite/studio-shared';

import { lfsAvailable, lfsMissingMessage, lfsPushAll, lfsUsesLfs } from './lfs/lfs-git';
import { listRefs, restoreMirror } from './mirror-git';
import { isSafeRemoteUrl } from './mirror-layout';

/**
 * Restore a mirror to a new remote (Phase 119 Theme G). The target is an *empty* repository the user created
 * on the new host: git cannot create one, and the forge adapters have no "create repository" write (adding
 * one to every provider is a different change), so the runbook has the user make the empty repo and this
 * pushes into it. An empty remote is checked first, never assumed — a push into a live repo would rewrite it.
 *
 * Two ways of pushing, chosen by where it goes:
 * - a local path or `file://` URL (a USB disk, a fixture) gets `git push --mirror` — every ref, exactly;
 * - any other remote gets `refs/heads/*` and `refs/tags/*` only. GitHub, GitLab and Forgejo reserve
 *   `refs/pull/*` (or its merge-request twin) for their own pull requests and refuse it from a client, and
 *   one refused ref fails the whole push; the same finding as Theme B's import into the local forge.
 *
 * Credentials are git's own (credential helper, ssh agent): nothing here reads or stores one.
 */
export const FAILOVER_PUSH_REFSPECS = ['+refs/heads/*:refs/heads/*', '+refs/tags/*:refs/tags/*'] as const;

/** No credential prompt: this runs without a terminal, so an unauthenticated remote must fail, not wait. */
const NO_PROMPT = { GIT_TERMINAL_PROMPT: '0' };

const lastLine = (text: string, fallback: string): string => text.trim().split('\n').filter(Boolean).pop()?.trim() ?? fallback;

/** A destination on this Mac's disk, where `--mirror` is exact and safe. */
export const failoverIsLocalTarget = (url: string): boolean => url.startsWith('/') || /^file:\/\//i.test(url);

export type FailoverRestoreOptions = {
  key: string;
  /** The bare mirror to restore from. */
  bare: string;
  url: string;
  /** Override the choice made from the URL (tests, and a future "exact" switch). */
  mode?: 'mirror' | 'heads-tags';
};

export type FailoverRestoreOutcome = { ok: true; value: ForgeHostRestoreResult } | { ok: false; message: string };

export async function failoverRestoreToUrl({ key, bare, url, mode }: FailoverRestoreOptions): Promise<FailoverRestoreOutcome> {
  if (!isSafeRemoteUrl(url)) return { ok: false, message: 'That is not a remote URL this app will push to.' };
  const remote = await execGit(bare, ['ls-remote', '--', url], { env: NO_PROMPT });
  if (remote.exitCode !== 0) {
    return { ok: false, message: `Could not read ${url}: ${lastLine(remote.stderr, 'git ls-remote failed')}. Create the empty repository first, and check you are signed in to that host.` };
  }
  const existing = remote.stdout.split('\n').filter((l) => l.trim() !== '').length;
  if (existing > 0) {
    return { ok: false, message: `${url} is not empty (${existing} ref${existing === 1 ? '' : 's'}). A restore only goes into a freshly created, empty repository.` };
  }

  const refs = await listRefs(bare);
  if ((mode ?? (failoverIsLocalTarget(url) ? 'mirror' : 'heads-tags')) === 'mirror') {
    const pushed = await restoreMirror(bare, url);
    return pushed.ok ? { ok: true, value: { key, target: url, mode: 'mirror', refs: Object.keys(refs).length } } : { ok: false, message: pushed.message };
  }
  const result = await writeQueue.run(bare, () => execGit(bare, ['push', '--porcelain', '--', url, ...FAILOVER_PUSH_REFSPECS], { write: true, env: NO_PROMPT }));
  if (result.exitCode !== 0) return { ok: false, message: lastLine(result.stderr, 'git push failed.') };
  // Phase 119 Theme I: the refs push carries no LFS objects. A repo with `filter=lfs` sends them next and reports
  // any the mirror never fetched by OID; a repo without LFS skips all of this.
  if (await lfsUsesLfs(bare)) {
    if (!(await lfsAvailable(bare))) return { ok: false, message: 'Refs restored, but git-lfs is not installed, so the LFS objects were not sent. Install it and restore again.' };
    const lfs = await lfsPushAll(bare, url, { env: NO_PROMPT });
    if (!lfs.ok) return { ok: false, message: `Refs restored, but the LFS push failed: ${lfs.message}` };
    if (lfs.report && lfs.report.missing.length > 0) return { ok: false, message: `Refs restored; ${lfsMissingMessage(lfs.report.missing)}` };
  }
  const pushedRefs = Object.keys(refs).filter((r) => r.startsWith('refs/heads/') || r.startsWith('refs/tags/')).length;
  return { ok: true, value: { key, target: url, mode: 'heads-tags', refs: pushedRefs } };
}
