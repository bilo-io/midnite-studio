import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { scanLineSpans, type SecretSpan } from '@midnite/studio-shared';

/**
 * Guard Theme D's two file edits, `redact-line` and `move-to-vault`: one line of a file outside the vault
 * loses the secret on it. Everything here works on bytes read through a descriptor opened without following a
 * link, and every write is refused unless the file still hashes to what the finding (and then the confirm) saw.
 *
 * The secret value only ever exists inside {@link SecretLineEdit.secret}, handed to the vault writer; nothing in
 * a plan, a radius, an error or a log carries it.
 */

/** What replaces the secret when it is blanked (`redact-line`). */
export const REDACTED_MARK = 'REDACTED';
/** What replaces it once it is in the vault (`move-to-vault`): says where it went, never what it was. */
export const MOVED_MARK = 'MOVED_TO_MIDNITE_VAULT';

/** Files larger than this are not rewritten: a dotfile or `.env` is small, and the edit reads it whole. */
export const MAX_EDIT_BYTES = 1024 * 1024;

export interface FileSnapshot {
  bytes: Buffer;
  sha256: string;
  mode: number;
  dev: number;
  ino: number;
  nlink: number;
  uid: number;
  gid: number;
}

/** Reads a file whole without following a link; null when it cannot be read, is too large, or is not a regular file. */
export async function readSnapshot(path: string): Promise<FileSnapshot | null> {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_EDIT_BYTES) return null;
    const bytes = await handle.readFile();
    return {
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      mode: stat.mode & 0o7777,
      dev: stat.dev,
      ino: stat.ino,
      nlink: stat.nlink,
      uid: stat.uid,
      gid: stat.gid,
    };
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

export interface SecretLineEdit {
  /** The 1-based line being changed. */
  line: number;
  /** The pattern kinds on it, in order: what the confirm names. */
  patterns: string[];
  /** The whole file after the edit. */
  next: Buffer;
  /** The one secret on the line (move-to-vault only); null when the line holds more than one. */
  secret: string | null;
  /** A shell-style variable name the line assigns, when it assigns one (`export GITHUB_TOKEN=…`). */
  variable: string | null;
}

const ASSIGNMENT = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_.-]*)\s*[=:]/;
/** The key or scheme two patterns match along with the value (`password=…`, `Bearer …`); it stays in the file. */
const KEY_PREFIX = /^(?:(?:api[_-]?key|apikey|access[_-]?token|token|password|passwd|secret)=|(?:Bearer|Basic|token)\s+)/i;

/** The spans narrowed to the value alone, sorted, with any overlap merged. */
function valueSpans(body: string): SecretSpan[] {
  const narrowed = scanLineSpans(body)
    .map((s) => ({ ...s, start: s.start + (KEY_PREFIX.exec(body.slice(s.start, s.end))?.[0].length ?? 0) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  const merged: SecretSpan[] = [];
  for (const s of narrowed) {
    const last = merged.at(-1);
    if (last && s.start < last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ ...s });
  }
  return merged;
}

/**
 * The file with the secrets on `line` replaced by `mark`, every other byte untouched (line endings included).
 * Null when the line does not exist or no longer holds a secret.
 */
export function editSecretLine(bytes: Buffer, line: number, mark: string): SecretLineEdit | null {
  const text = bytes.toString('utf8');
  // A file that is not valid UTF-8 would not round-trip through a string; leave it alone.
  if (!Buffer.from(text, 'utf8').equals(bytes)) return null;
  const lines = text.split('\n');
  const index = line - 1;
  if (index < 0 || index >= lines.length) return null;
  const raw = lines[index]!;
  const cr = raw.endsWith('\r');
  const body = cr ? raw.slice(0, -1) : raw;
  const spans = valueSpans(body);
  if (spans.length === 0) return null;
  let edited = body;
  for (const span of [...spans].sort((a, b) => b.start - a.start)) {
    edited = edited.slice(0, span.start) + mark + edited.slice(span.end);
  }
  lines[index] = cr ? `${edited}\r` : edited;
  const only = spans.length === 1 ? spans[0]! : null;
  // The name before `=` becomes the vault entry's name, so it is dropped when it is itself part of a secret.
  const assigned = ASSIGNMENT.exec(body);
  const nameStart = assigned ? assigned[1]!.length : 0;
  const nameEnd = assigned ? nameStart + assigned[2]!.length : 0;
  const variable = assigned && !spans.some((s) => s.start < nameEnd && s.end > nameStart) ? assigned[2]! : null;
  return {
    line,
    patterns: spans.map((s) => s.pattern),
    next: Buffer.from(lines.join('\n'), 'utf8'),
    secret: only ? body.slice(only.start, only.end) : null,
    variable,
  };
}

/** The vault entry name a moved secret is stored under: `guard.<variable or file>.<line>`, safe characters only. */
export function vaultEntryName(path: string, edit: Pick<SecretLineEdit, 'line' | 'variable'>): string {
  const stem = (edit.variable ?? basename(path)).replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^\.+/, '').slice(0, 64) || 'secret';
  return `guard.${stem}.L${edit.line}`;
}

/**
 * Replaces `path` with `next`, but only while it is still the snapshot the plan was built from: same inode,
 * same hash, re-read immediately before the rename. The new bytes go to a sibling temp file with the original's
 * mode, are flushed, and are renamed over the original, so a crash leaves either the old file or the new one.
 */
export async function replaceIfUnchanged(
  path: string,
  expected: Pick<FileSnapshot, 'sha256' | 'dev' | 'ino' | 'mode' | 'uid' | 'gid'>,
  next: Buffer,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // `<name>.midnite-<hex>`: a crash before the rename leaves the copy where the original's ignore rule (`.env*`) still covers it.
  const temp = join(dirname(path), `${basename(path)}.midnite-${randomBytes(6).toString('hex')}`);
  let handle;
  try {
    handle = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  } catch (error) {
    return { ok: false, error: `Could not write beside ${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
  try {
    await handle.writeFile(next);
    // The original's group too: the new inode would otherwise take the directory's, widening who reads the other lines.
    await handle.chown(expected.uid, expected.gid);
    await handle.chmod(expected.mode);
    await handle.sync();
  } catch (error) {
    await handle.close().catch(() => undefined);
    await unlink(temp).catch(() => undefined);
    return { ok: false, error: `Could not write beside ${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
  await handle.close();
  // A same-user write landing between this re-read and the rename is lost; that window cannot be closed without a lock
  // the editors writing these files do not take.
  const now = await readSnapshot(path);
  if (!now || now.sha256 !== expected.sha256 || now.ino !== expected.ino || now.dev !== expected.dev) {
    await unlink(temp).catch(() => undefined);
    return { ok: false, error: `${path} changed while the edit was being prepared; nothing was changed.` };
  }
  try {
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    return { ok: false, error: `Could not replace ${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
  return { ok: true };
}
