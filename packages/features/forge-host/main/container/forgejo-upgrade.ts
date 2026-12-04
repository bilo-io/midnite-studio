import { cp, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { ensurePrivateDir, writePrivateFile } from '@midnite/studio-runtime';
import { z } from 'zod';

import type { PinnedImage } from './forge-images';

/**
 * Forgejo upgrades (Phase 119 Theme B). Forgejo migrates its own database when a newer binary starts on
 * older data, so an upgrade here is only: notice that the pinned image moved, copy the SQLite `db` folder
 * aside first, start, and record the new image once it answers. A pin that moved *backwards* is refused —
 * Forgejo cannot run on a database a newer release has migrated, and the attempt can corrupt it.
 *
 * The record is `<root>/image.json`, written only after a healthy start, so a failed upgrade is retried
 * (and backed up again) on the next start rather than mistaken for done. Data with no record (a forge first
 * started before records existed) is backed up too when it holds a database: its release is unknown, and a
 * major-version migration cannot be undone.
 */

export const FORGEJO_IMAGE_RECORD = 'image.json';
export const FORGEJO_BACKUPS_DIR = 'backups';

const RecordSchema = z.object({
  repository: z.string(),
  tag: z.string(),
  digest: z.string(),
  at: z.string(),
});
export type ForgejoImageRecord = z.infer<typeof RecordSchema>;

/** The release in an image tag: `15.0.12-rootless` → `15.0.12`; null when the tag carries no version. */
export function forgejoImageVersion(tag: string): string | null {
  return /^v?(\d+(?:\.\d+){0,2})/.exec(tag)?.[1] ?? null;
}

/** Numeric, part by part (`15.0.9` < `15.0.12`); missing parts count as 0. */
export function compareForgejoVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

export async function readForgejoImageRecord(root: string): Promise<ForgejoImageRecord | null> {
  let text: string;
  try {
    text = await readFile(join(root, FORGEJO_IMAGE_RECORD), 'utf8');
  } catch {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  const parsed = RecordSchema.safeParse(json);
  if (!parsed.success) throw new Error(`${FORGEJO_IMAGE_RECORD} is not a valid image record; move it away to start the forge`);
  return parsed.data;
}

export async function writeForgejoImageRecord(root: string, image: PinnedImage, now: () => number = Date.now): Promise<void> {
  const record: ForgejoImageRecord = { repository: image.repository, tag: image.tag, digest: image.digest, at: new Date(now()).toISOString() };
  await writePrivateFile(join(root, FORGEJO_IMAGE_RECORD), `${JSON.stringify(record, null, 2)}\n`);
}

/** The tag a backup is named after when the data carries no record of the image that last ran on it. */
export const UNRECORDED_FORGEJO_TAG = 'unrecorded';

export type ForgejoUpgradePlan =
  /** No record and no database: a first start. Nothing to back up. */
  | { kind: 'fresh' }
  | { kind: 'same' }
  /** The pin moved forward (or to a new digest of the same release): back up, then start. */
  | { kind: 'upgrade'; from: ForgejoImageRecord }
  | { kind: 'downgrade'; from: ForgejoImageRecord };

/**
 * `hasDatabase` matters only without a record: a database already there was migrated by some unknown release, so
 * it is backed up as an upgrade from {@link UNRECORDED_FORGEJO_TAG} rather than started on blind.
 */
export function planForgejoUpgrade(
  record: ForgejoImageRecord | null,
  image: PinnedImage,
  { hasDatabase = false }: { hasDatabase?: boolean } = {},
): ForgejoUpgradePlan {
  if (record === null)
    return hasDatabase
      ? { kind: 'upgrade', from: { repository: image.repository, tag: UNRECORDED_FORGEJO_TAG, digest: '', at: '' } }
      : { kind: 'fresh' };
  if (record.digest === image.digest) return { kind: 'same' };
  const from = forgejoImageVersion(record.tag);
  const to = forgejoImageVersion(image.tag);
  // An unreadable version on either side cannot be ordered: back up and let Forgejo decide.
  if (from !== null && to !== null && compareForgejoVersions(to, from) < 0) return { kind: 'downgrade', from: record };
  return { kind: 'upgrade', from: record };
}

const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[:.]/g, '-');

/**
 * Copy `<root>/db` to `<root>/backups/db-<from-tag>-<time>` (0700). Run only while the container is down, so
 * the SQLite file is not mid-write. Returns the backup's path.
 */
export async function backupForgejoDatabase(root: string, from: ForgejoImageRecord, now: () => number = Date.now): Promise<string> {
  const backups = join(root, FORGEJO_BACKUPS_DIR);
  await ensurePrivateDir(backups);
  const target = join(backups, `db-${from.tag.replace(/[^A-Za-z0-9._-]/g, '_')}-${stamp(now())}`);
  await cp(join(root, 'db'), target, { recursive: true, errorOnExist: true, force: false });
  return target;
}

/** `<root>/db/forgejo.db` exists: the forge has run on this root before. */
export async function hasForgejoDatabase(root: string): Promise<boolean> {
  try {
    return (await stat(join(root, 'db', 'forgejo.db'))).isFile();
  } catch {
    return false;
  }
}
