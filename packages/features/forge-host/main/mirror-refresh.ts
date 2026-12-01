import { ensurePrivateDir } from '@midnite/studio-runtime';

import { isSafeRemoteUrl, mirrorKey, mirrorPaths, type MirrorRepo } from './mirror-layout';
import { hashMetaFiles, readManifest, verifyManifest, writeManifest } from './mirror-manifest';
import { exportMetadata, type BackoffOptions, type MetadataSource } from './mirror-metadata';
import { lfsAvailable, lfsFetchAll, lfsListObjects, lfsMissingMessage, lfsMissingOids, lfsUsesLfs, lfsVerifyObjects } from './lfs/lfs-git';
import { isMirrorPresent, listRefs, mirrorClone, mirrorFsck, mirrorUpdate } from './mirror-git';

export type MirrorStatus = 'ok' | 'degraded' | 'failed';

export type MirrorResult = {
  key: string;
  status: MirrorStatus;
  /** Why it is not `ok`. */
  reason?: string;
  at: string;
  /** Whether the metadata export ran incrementally (`since` was set). */
  incremental: boolean;
  refs: number;
};

export type RefreshOptions = {
  root: string;
  repo: MirrorRepo;
  /** Where to fetch from. */
  url: string;
  /** Absent: Tier 1 still mirrors the refs, with no metadata. */
  source?: MetadataSource;
  now?: () => Date;
  backoff?: BackoffOptions;
  /** Fired on quit: stops the git child and the export; the result is then `failed` with reason `aborted`. */
  signal?: AbortSignal;
};

/**
 * One refresh of one mirror: clone or update, `git fsck`, compare heads, export metadata, verify the
 * manifest. A problem after the fetch marks the mirror `degraded` and **keeps the previous manifest**
 * (it is the last known-good record); a problem fetching at all is `failed`.
 */
async function refreshMirrorUnguarded({ root, repo, url, source, now = () => new Date(), backoff, signal }: RefreshOptions): Promise<MirrorResult> {
  const key = mirrorKey(repo);
  const at = now().toISOString();
  const result = (status: MirrorStatus, extra: Partial<MirrorResult> = {}): MirrorResult => ({ key, status, at, incremental: false, refs: 0, ...extra });

  if (!isSafeRemoteUrl(url)) return result('failed', { reason: 'unsafe remote URL' });
  let paths;
  try {
    paths = mirrorPaths(root, repo);
  } catch (error) {
    return result('failed', { reason: error instanceof Error ? error.message : String(error) });
  }

  await ensurePrivateDir(paths.parent);
  const existed = await isMirrorPresent(paths.bare);
  const fetched = existed ? await mirrorUpdate(paths.bare, signal) : await mirrorClone(paths.parent, url, paths.name, signal);
  if (!fetched.ok) {
    if (signal?.aborted) return result('failed', { reason: 'aborted' });
    // On some git versions a corrupt object makes the update itself fail before our fsck runs. If the
    // mirror was already there and fsck confirms damage, that is `degraded`, not an unreachable remote.
    if (existed) {
      const damage = await mirrorFsck(paths.bare);
      if (!damage.ok) return result('degraded', { reason: `git fsck: ${damage.message}`, refs: Object.keys(await listRefs(paths.bare)).length });
    }
    return result('failed', { reason: fetched.message });
  }

  const fsck = await mirrorFsck(paths.bare);
  const refs = await listRefs(paths.bare);
  const refCount = Object.keys(refs).length;
  if (!fsck.ok) return result('degraded', { reason: `git fsck: ${fsck.message}`, refs: refCount });

  // Phase 119 Theme I: a mirror of an LFS repo also carries the LFS content. Nothing below runs without `filter=lfs`.
  let lfsObjects: Record<string, number> | undefined;
  if (await lfsUsesLfs(paths.bare)) {
    if (!(await lfsAvailable(paths.bare))) return result('degraded', { reason: 'this repo uses Git LFS but git-lfs is not installed (brew install git-lfs)', refs: refCount });
    const lfsFetched = await lfsFetchAll(paths.bare, signal);
    if (!lfsFetched.ok) return result(signal?.aborted ? 'failed' : 'degraded', { reason: signal?.aborted ? 'aborted' : `git lfs fetch: ${lfsFetched.message}`, refs: refCount });
    const listed = await lfsListObjects(paths.bare);
    if (!listed.ok) return result('degraded', { reason: `git lfs ls-files: ${listed.message}`, refs: refCount });
    const absent = lfsMissingOids(listed.objects);
    if (absent.length > 0) return result('degraded', { reason: lfsMissingMessage(absent), refs: refCount });
    lfsObjects = Object.fromEntries(listed.objects.map((o) => [o.oid, o.size ?? 0]));
  }

  if (!source) return result('ok', { refs: refCount });

  await ensurePrivateDir(paths.meta);
  const previous = await readManifest(paths.meta);
  if (previous) {
    const check = await verifyManifest(paths.meta, previous);
    if (!check.ok) return result('degraded', { reason: `metadata changed since last run: ${check.problems.join(', ')} (delete the .meta folder to rebuild it)`, refs: refCount });
  }

  const head = await source.defaultBranch();
  if (head && refs[head.ref] !== head.sha) {
    return result('degraded', { reason: `${head.ref} is ${refs[head.ref]?.slice(0, 8) ?? 'absent'} in the mirror, ${head.sha.slice(0, 8)} on the forge`, refs: refCount });
  }

  const since = previous?.fetchedAt ?? null;
  await exportMetadata({ source, metaDir: paths.meta, since, backoff, signal });
  const files = await hashMetaFiles(paths.meta);
  await writeManifest(paths.meta, { fetchedAt: at, headRefs: refs, files, adapter: source.adapter, account: source.account, ...(lfsObjects ? { lfsObjects } : {}) });

  const written = await readManifest(paths.meta);
  const check = written ? await verifyManifest(paths.meta, written) : ({ ok: false, problems: ['manifest unreadable'] } as const);
  const lfsCheck = written?.lfsObjects ? await lfsVerifyObjects(paths.bare, written.lfsObjects) : [];
  if (!check.ok || lfsCheck.length > 0) return result('degraded', { reason: [...(check.ok ? [] : check.problems), ...lfsCheck].join(', '), refs: refCount, incremental: since !== null });
  return result('ok', { refs: refCount, incremental: since !== null });
}

/**
 * The public entry: never rejects. A source that throws (a rate limit past its retries, a network
 * error) after some metadata files were rewritten leaves them disagreeing with the kept manifest, so
 * the run is reported `degraded` rather than thrown into the scheduler.
 */
export async function refreshMirror(options: RefreshOptions): Promise<MirrorResult> {
  try {
    return await refreshMirrorUnguarded(options);
  } catch (error) {
    if (options.signal?.aborted && error instanceof Error && error.name === 'AbortError') {
      return { key: mirrorKey(options.repo), status: 'failed', reason: 'aborted', at: (options.now ?? (() => new Date()))().toISOString(), incremental: false, refs: 0 };
    }
    return {
      key: mirrorKey(options.repo),
      status: 'degraded',
      reason: `refresh interrupted: ${error instanceof Error ? error.message : String(error)}`,
      at: (options.now ?? (() => new Date()))().toISOString(),
      incremental: false,
      refs: 0,
    };
  }
}
