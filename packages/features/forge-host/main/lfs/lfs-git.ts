import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { execGit, writeQueue } from '@midnite/studio-git-engine';

import { isSafeRemoteUrl } from '../mirror-layout';

/**
 * The Git LFS half of a mirror (Phase 119 Theme I). A bare `--mirror` clone carries every ref but none of the
 * LFS objects: the pointers are in the history, the content is on the provider's LFS server. So a mirror of an
 * LFS repo also runs `git lfs fetch --all`, and a restore also runs `git lfs push --all`. Everything here is
 * argv, never a shell, and none of it runs for a repo without `filter=lfs` in a `.gitattributes`.
 */

const lastLine = (text: string, fallback: string): string =>
  text
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .pop() ?? fallback;

const OID = /^[0-9a-f]{64}$/;

export type LfsStep = { ok: true } | { ok: false; message: string };

/** One LFS object the history points at. `size` is the bytes on disk in the bare repo; `null` when the content is not there. */
export type LfsObject = { oid: string; size: number | null };

/** What an LFS push did: the objects it sent, and those it could not (the content was never fetched into the mirror). */
export type LfsPushReport = { pushed: number; missing: string[] };

/** Kill the child when the signal fires, so a quit does not leave git-lfs writing into a mirror. */
const killOnAbort = (signal?: AbortSignal) => {
  if (!signal) return {};
  return {
    processCallback: (proc: { kill: (s?: NodeJS.Signals) => boolean }) => {
      if (signal.aborted) proc.kill('SIGTERM');
      else signal.addEventListener('abort', () => proc.kill('SIGTERM'), { once: true });
    },
  };
};

/** Whether the `git-lfs` binary is installed (`git lfs version`). */
export async function lfsAvailable(cwd: string): Promise<boolean> {
  const result = await execGit(cwd, ['lfs', 'version']);
  return result.exitCode === 0;
}

/**
 * Whether the mirror's default branch tracks anything with `filter=lfs` in a `.gitattributes` (root or nested).
 * `git grep` exits 1 for no match and 128 for an empty repo; both read as "no LFS", so a repo that has none is
 * left exactly as it was.
 */
export async function lfsUsesLfs(bare: string): Promise<boolean> {
  const result = await execGit(bare, [
    'grep',
    '-l',
    '-e',
    'filter=lfs',
    'HEAD',
    '--',
    '.gitattributes',
    '*/.gitattributes',
  ]);
  return result.exitCode === 0 && result.stdout.trim() !== '';
}

/** `<bare>/lfs/objects/aa/bb/<oid>` — git-lfs's own layout. */
export const lfsObjectPath = (bare: string, oid: string): string =>
  join(bare, 'lfs', 'objects', oid.slice(0, 2), oid.slice(2, 4), oid);

async function objectSize(bare: string, oid: string): Promise<number | null> {
  try {
    const info = await stat(lfsObjectPath(bare, oid));
    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
}

/**
 * Every LFS object reachable from any ref (`git lfs ls-files --all`), with its size where the content is present.
 * The listing is `<oid> <*|-> <path> (<size>)`; the `*`/`-` only says whether a working-tree file matches, which a
 * bare repo never has, so presence comes from the object store instead.
 */
export async function lfsListObjects(
  bare: string,
): Promise<{ ok: true; objects: LfsObject[] } | { ok: false; message: string }> {
  const result = await execGit(bare, ['lfs', 'ls-files', '--all', '--long']);
  if (result.exitCode !== 0)
    return { ok: false, message: lastLine(result.stderr, 'git lfs ls-files failed.') };
  const seen = new Set<string>();
  for (const line of result.stdout.split('\n')) {
    const oid = line.trim().split(' ')[0] ?? '';
    if (OID.test(oid)) seen.add(oid);
  }
  const objects: LfsObject[] = [];
  for (const oid of [...seen].sort()) objects.push({ oid, size: await objectSize(bare, oid) });
  return { ok: true, objects };
}

/** `git lfs fetch --all origin` into the bare mirror, through the per-repo write queue. */
export async function lfsFetchAll(bare: string, signal?: AbortSignal): Promise<LfsStep> {
  const result = await writeQueue.run(bare, () =>
    execGit(bare, ['lfs', 'fetch', '--all', 'origin'], { write: true, ...killOnAbort(signal) }),
  );
  if (result.exitCode === 0) return { ok: true };
  return {
    ok: false,
    message: signal?.aborted ? 'aborted' : lastLine(result.stderr, 'git lfs fetch failed.'),
  };
}

/** The OIDs in `objects` whose content is absent. */
export const lfsMissingOids = (objects: readonly LfsObject[]): string[] =>
  objects.filter((o) => o.size === null).map((o) => o.oid);

/** Sum of the known sizes. */
export const lfsTotalBytes = (objects: readonly LfsObject[]): number =>
  objects.reduce((sum, o) => sum + (o.size ?? 0), 0);

/** The recorded OIDs (`{oid: size}`) that are no longer in the mirror's object store, or whose size changed. */
export async function lfsVerifyObjects(
  bare: string,
  recorded: Readonly<Record<string, number>>,
): Promise<string[]> {
  const problems: string[] = [];
  for (const [oid, size] of Object.entries(recorded)) {
    const actual = await objectSize(bare, oid);
    if (actual === null) problems.push(`lfs ${oid}: missing`);
    else if (actual !== size) problems.push(`lfs ${oid}: size mismatch`);
  }
  return problems;
}

export type LfsPushOptions = {
  /** Extra environment for the push, e.g. the `http.extraHeader` that carries a forge token (`forgejoPushEnv`). */
  env?: Record<string, string>;
  /** Refuse before sending anything when the repo's LFS bytes would exceed this (a Midnite Git per-repo cap). */
  maxRepoBytes?: number | null;
  signal?: AbortSignal;
};

/** A local path is not an LFS endpoint; `git lfs` wants a `file://` URL for it. */
const lfsTarget = (target: string): string =>
  target.startsWith('/') ? pathToFileURL(target).href : target;

/**
 * `git lfs push --all <target>` from the bare mirror. Objects the mirror never fetched are reported by OID and
 * left out, not sent half-way: a restore is complete only when `missing` is empty.
 */
export async function lfsPushAll(
  bare: string,
  target: string,
  options: LfsPushOptions = {},
): Promise<LfsStep & { report?: LfsPushReport }> {
  if (!isSafeRemoteUrl(target)) return { ok: false, message: 'unsafe LFS target' };
  const listed = await lfsListObjects(bare);
  if (!listed.ok) return listed;
  const missing = lfsMissingOids(listed.objects);
  const present = listed.objects.length - missing.length;
  const bytes = lfsTotalBytes(listed.objects);
  const cap = options.maxRepoBytes ?? null;
  if (cap !== null && bytes > cap)
    return {
      ok: false,
      message: `LFS content is ${bytes} bytes, over the ${cap}-byte cap for this repo`,
    };
  if (present === 0) return { ok: true, report: { pushed: 0, missing } };
  const result = await writeQueue.run(bare, () =>
    execGit(bare, ['lfs', 'push', '--all', '--', lfsTarget(target)], {
      write: true,
      ...(options.env ? { env: options.env } : {}),
      ...killOnAbort(options.signal),
    }),
  );
  if (result.exitCode !== 0)
    return {
      ok: false,
      message: options.signal?.aborted
        ? 'aborted'
        : lastLine(result.stderr, 'git lfs push failed.'),
      report: { pushed: 0, missing },
    };
  return { ok: true, report: { pushed: present, missing } };
}

/** A line for a report: "3 LFS objects are missing from the mirror: 9e6c…, …". */
export function lfsMissingMessage(missing: readonly string[]): string {
  const shown = missing.slice(0, 5).map((oid) => oid.slice(0, 12));
  return `${missing.length} LFS object${missing.length === 1 ? ' is' : 's are'} missing from the mirror: ${shown.join(', ')}${missing.length > shown.length ? ', …' : ''}`;
}
