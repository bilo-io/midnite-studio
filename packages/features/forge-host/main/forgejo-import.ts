import { guardedFetch } from '@midnite/studio-runtime';
import { execGit, writeQueue } from '@midnite/studio-git-engine';
import type { ForgeHostImportResult } from '@midnite/studio-shared';

import { loadMirrorConfig, type MirrorConfigRepo } from './mirror-config';
import {
  lfsAvailable,
  lfsMissingMessage,
  lfsPushAll,
  lfsUsesLfs,
  type LfsPushReport,
} from './lfs/lfs-git';
import { isMirrorPresent } from './mirror-git';
import { isSafeRemoteUrl, mirrorKey, mirrorPaths } from './mirror-layout';
import { storageMirrorRoot } from './storage/storage-layout';
import { loadStorageLayout } from './storage/storage-settings';

/**
 * Import from the mirrors into the local forge (Phase 119 Theme B). Refs go in from the *host* side: the repo is
 * created through Forgejo's API, then the bare mirror is pushed to it over localhost HTTP. Not the migrate API
 * over `file://` — the mirrors root is not mounted into the container, and the forge keeps `IMPORT_LOCAL_PATHS`
 * and `ALLOW_LOCALNETWORKS` off.
 *
 * Every step is idempotent, so an import can run again after a mirror refresh: an existing org or repo is used
 * as it is, and the push carries only what moved.
 *
 * The push is `refs/heads/*` and `refs/tags/*` with `--prune`, not `--mirror`: a GitHub mirror also holds
 * `refs/pull/*`, which Forgejo reserves for its own pull requests and refuses from a client, and one refused ref
 * fails the whole push. The forge repo is a copy of the mirror, so its branches are forced to match.
 *
 * The admin token goes to git as an `http.extraHeader` through `GIT_CONFIG_*` environment variables — never in
 * the URL (it would land in the repo's config and the process list) and never in argv.
 */

export type ForgejoApiResponse = { status: number; json(): Promise<unknown>; text(): Promise<string> };
export type ForgejoApiFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<ForgejoApiResponse>;

/** Pushes `bare`'s branches and tags to `target`, authenticated with `token`. */
/** `caCertPath`: LAN mode's local CA, so git verifies the forge's certificate (Theme K.6); absent for the loopback forge. */
export type ForgejoPush = (bare: string, target: string, token: string, caCertPath?: string) => Promise<{ ok: true } | { ok: false; message: string }>;

export type ForgejoImportOptions = {
  /** The forge's base URL, `http://127.0.0.1:<port>/`. */
  forgeUrl: string;
  token: string;
  /** The admin login: a mirror whose owner is this login goes under the user, not an org. */
  adminLogin: string;
  fetch?: ForgejoApiFetch;
  /** LAN mode: the local CA's file, handed to git for the push. */
  caCertPath?: string;
  push?: ForgejoPush;
  /**
   * Phase 119 Theme I: sends a mirror's LFS content to the forge (`git lfs push --all`) after the refs went in.
   * Runs only for a repo with `filter=lfs`; the default is the real push, the option is the test seam.
   */
  lfsPush?: ForgejoLfsPush;
  /** The per-repo LFS cap in bytes (Settings ▸ Midnite Git); null or absent: no quota. */
  lfsMaxRepoBytes?: number | null;
};

/** Sends `bare`'s LFS objects to `target`, authenticated with `token`. */
export type ForgejoLfsPush = (
  bare: string,
  target: string,
  token: string,
  maxRepoBytes: number | null,
  caCertPath?: string,
) => Promise<{ ok: true; report: LfsPushReport } | { ok: false; message: string }>;

const REQUEST_TIMEOUT_MS = 30_000;
/** Forgejo's own rule for user, org and repo names. */
const FORGE_NAME = /^[A-Za-z0-9_.-]{1,100}$/;

export const FORGEJO_PUSH_REFSPECS = ['+refs/heads/*:refs/heads/*', '+refs/tags/*:refs/tags/*'] as const;

/** The argv of the import push (after `git`). */
export function forgejoPushArgs(target: string): string[] {
  return ['push', '--prune', '--porcelain', '--', target, ...FORGEJO_PUSH_REFSPECS];
}

/** The environment that hands git the token as a header, without argv or URL. */
export function forgejoPushEnv(token: string, caCertPath?: string): Record<string, string> {
  return {
    ...(caCertPath ? { GIT_SSL_CAINFO: caCertPath } : {}),
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.extraHeader',
    GIT_CONFIG_VALUE_0: `Authorization: token ${token}`,
    GIT_TERMINAL_PROMPT: '0',
  };
}

const lastLine = (text: string, fallback: string): string => text.trim().split('\n').filter(Boolean).pop()?.trim() ?? fallback;

/** The real push, through the bare mirror's write queue (a refresh of the same mirror waits for it). */
export const forgejoPushMirror: ForgejoPush = async (bare, target, token, caCertPath) => {
  if (!isSafeRemoteUrl(target)) return { ok: false, message: 'unsafe forge URL' };
  const result = await writeQueue.run(bare, () => execGit(bare, forgejoPushArgs(target), { write: true, env: forgejoPushEnv(token, caCertPath) }));
  return result.exitCode === 0 ? { ok: true } : { ok: false, message: lastLine(result.stderr, 'git push failed.') };
};

/** The real LFS push: skipped (nothing to send) for a repo without `filter=lfs`; needs `git-lfs` otherwise. */
export const forgejoLfsPushMirror: ForgejoLfsPush = async (bare, target, token, maxRepoBytes, caCertPath) => {
  if (!(await lfsUsesLfs(bare))) return { ok: true, report: { pushed: 0, missing: [] } };
  if (!(await lfsAvailable(bare)))
    return {
      ok: false,
      message: 'this repo uses Git LFS but git-lfs is not installed (brew install git-lfs)',
    };
  const pushed = await lfsPushAll(bare, target, { env: forgejoPushEnv(token, caCertPath), maxRepoBytes });
  if (!pushed.ok) return { ok: false, message: pushed.message };
  return { ok: true, report: pushed.report ?? { pushed: 0, missing: [] } };
};

/** The mirror's default branch (`HEAD`'s target, short), or null. */
async function mirrorDefaultBranch(bare: string): Promise<string | null> {
  const result = await execGit(bare, ['symbolic-ref', '--short', 'HEAD']);
  const branch = result.stdout.trim();
  return result.exitCode === 0 && branch !== '' ? branch : null;
}

export type ForgejoImportOneOptions = ForgejoImportOptions & {
  repo: MirrorConfigRepo;
  bare: string;
  /** The mirror's default branch, set on the forge repo after the push; read from the mirror when absent. */
  defaultBranch?: string | null;
};

/** Create (if needed) and push one mirror. Never throws. */
export async function importMirrorToForgejo(options: ForgejoImportOneOptions): Promise<ForgeHostImportResult> {
  const { repo, bare, token } = options;
  const key = mirrorKey(repo);
  const fail = (detail: string): ForgeHostImportResult => ({ key, ok: false, detail });
  try {
    if (!FORGE_NAME.test(repo.owner) || !FORGE_NAME.test(repo.repo))
      return fail(`${repo.owner}/${repo.repo} is not a name Forgejo accepts`);
    const base = options.forgeUrl.endsWith('/') ? options.forgeUrl : `${options.forgeUrl}/`;
    const doFetch: ForgejoApiFetch = options.fetch ?? ((url, init) => guardedFetch('forge-host', url, init));
    const api = (method: string, path: string, body?: unknown) =>
      doFetch(`${base}api/v1${path}`, {
        method,
        headers: { Authorization: `token ${token}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    const refused = async (what: string, res: ForgejoApiResponse) =>
      fail(`${what} failed (HTTP ${res.status})${await res.text().then((t) => (t ? `: ${t.slice(0, 200)}` : ''), () => '')}`);

    const owner = encodeURIComponent(repo.owner);
    const name = encodeURIComponent(repo.repo);
    const underUser = repo.owner.toLowerCase() === options.adminLogin.toLowerCase();

    // The owner keeps its name as an org, so `<forge>/<owner>/<repo>` reads like the original.
    if (!underUser) {
      const org = await api('GET', `/orgs/${owner}`);
      if (org.status === 404) {
        const created = await api('POST', '/orgs', { username: repo.owner, visibility: 'private' });
        // 422: a concurrent import made it first.
        if (created.status !== 201 && created.status !== 422) return refused(`Creating the org ${repo.owner}`, created);
      } else if (org.status !== 200) return refused(`Reading the org ${repo.owner}`, org);
    }

    const existing = await api('GET', `/repos/${owner}/${name}`);
    if (existing.status === 404) {
      const body = { name: repo.repo, private: true, auto_init: false, description: `Mirror of ${repo.url}` };
      const created = await api('POST', underUser ? '/user/repos' : `/orgs/${owner}/repos`, body);
      if (created.status !== 201 && created.status !== 409) return refused(`Creating ${repo.owner}/${repo.repo}`, created);
    } else if (existing.status !== 200) return refused(`Reading ${repo.owner}/${repo.repo}`, existing);

    const target = `${base}${repo.owner}/${repo.repo}.git`;
    const pushed = await (options.push ?? forgejoPushMirror)(bare, target, token, options.caCertPath);
    if (!pushed.ok) return fail(`Pushing to the forge failed: ${pushed.message}`);

    const branch = options.defaultBranch === undefined ? await mirrorDefaultBranch(bare) : options.defaultBranch;
    if (branch) {
      const patched = await api('PATCH', `/repos/${owner}/${name}`, { default_branch: branch });
      if (patched.status !== 200) return refused(`Setting the default branch to ${branch}`, patched);
    }
    // Refs went in above; LFS content follows them. A repo without `filter=lfs` skips this (no git-lfs call at all).
    const lfs = await (options.lfsPush ?? forgejoLfsPushMirror)(
      bare,
      target,
      token,
      options.lfsMaxRepoBytes ?? null,
      options.caCertPath,
    );
    if (!lfs.ok) return fail(`Refs imported, but the LFS push failed: ${lfs.message}`);
    if (lfs.report.missing.length > 0)
      return fail(`Refs imported; ${lfsMissingMessage(lfs.report.missing)}`);
    return { key, ok: true, detail: target };
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

export type ForgejoImportMirrorsOptions = {
  /** `mirrors.json`. */
  configFile: string;
  home?: string;
  /** Import only these mirror keys; every selected repo when absent. */
  keys?: readonly string[];
  /** The running forge's URL and the admin token; null when the forge is not running or has no token. */
  forge: () => Promise<{ forgeUrl: string; token: string; fetch?: ForgejoApiFetch; caCertPath?: string } | null>;
  adminLogin: string;
  fetch?: ForgejoApiFetch;
  push?: ForgejoPush;
  isPresent?: (bare: string) => Promise<boolean>;
  lfsPush?: ForgejoLfsPush;
  /** Read per import: the per-repo LFS cap in bytes. */
  lfsMaxRepoBytes?: () => Promise<number | null>;
};

/** Import the selected mirrors that exist on disk, one at a time. A repo not mirrored yet is reported, not created. */
export async function importMirrorsToForgejo(options: ForgejoImportMirrorsOptions): Promise<ForgeHostImportResult[]> {
  const forge = await options.forge();
  if (forge === null) throw new Error('The local forge is not running. Start it, then import.');
  const config = await loadMirrorConfig(options.configFile);
  const root = storageMirrorRoot(config.root, await loadStorageLayout({ home: options.home }));
  const wanted = options.keys ? new Set(options.keys) : null;
  const isPresent = options.isPresent ?? isMirrorPresent;
  const results: ForgeHostImportResult[] = [];
  for (const repo of config.repos) {
    const key = mirrorKey(repo);
    if (wanted && !wanted.has(key)) continue;
    let bare: string;
    try {
      bare = mirrorPaths(root, repo).bare;
    } catch (error) {
      results.push({ key, ok: false, detail: error instanceof Error ? error.message : String(error) });
      continue;
    }
    if (!(await isPresent(bare))) {
      results.push({ key, ok: false, detail: 'Not mirrored yet: run the mirror first.' });
      continue;
    }
    results.push(
      await importMirrorToForgejo({
        repo,
        bare,
        forgeUrl: forge.forgeUrl,
        token: forge.token,
        adminLogin: options.adminLogin,
        fetch: options.fetch ?? forge.fetch,
        ...(forge.caCertPath ? { caCertPath: forge.caCertPath } : {}),
        push: options.push,
        lfsPush: options.lfsPush,
        lfsMaxRepoBytes: (await options.lfsMaxRepoBytes?.().catch(() => null)) ?? null,
      }),
    );
  }
  return results;
}
