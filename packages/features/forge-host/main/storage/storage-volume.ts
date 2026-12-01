import { lstat, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { StorageCategory, StorageVolumeInfo } from '@midnite/studio-shared';

import type { ContainerExec } from '../container/exec-port';

/**
 * Which drive a storage folder is on, and whether that drive is there (Phase 119 Theme J.2/J.3).
 *
 * "Offline" needs no subprocess: a folder under `/Volumes/<name>` belongs on that volume, and the volume is
 * mounted when `/Volumes/<name>` exists on a different device than `/` (or is the startup disk's own link). A leftover empty `/Volumes/<name>`
 * folder on the internal disk (what macOS can leave after an unclean eject) is offline too — writing into it
 * is exactly the split-data case J.3 forbids. A folder outside `/Volumes` is on the startup disk, always online.
 *
 * The volume check behind a selection reads `df -kP` and `diskutil info` through the injected exec port, so
 * the tests script both and never touch a real disk.
 */

/** `symlink`: the path itself is a link (`/Volumes/Macintosh HD` → `/`), an alias of a mounted folder. */
export type StorageStat = (path: string) => Promise<{ dev: number; symlink?: boolean } | null>;

const realStat: StorageStat = async (path) => {
  try {
    if ((await lstat(path)).isSymbolicLink()) return { dev: (await stat(path)).dev, symlink: true };
    return { dev: (await stat(path)).dev };
  } catch {
    return null;
  }
};

/** `/Volumes/<name>` for a folder on a mounted-volume path, else null (the startup disk). */
export function storageVolumeOf(path: string): string | null {
  const match = /^\/Volumes\/([^/]+)/.exec(path);
  return match ? `/Volumes/${match[1]}` : null;
}

export async function storageVolumeOnline(path: string, statFn: StorageStat = realStat): Promise<boolean> {
  const volume = storageVolumeOf(path);
  if (volume === null) return true;
  const [mount, root] = await Promise.all([statFn(volume), statFn('/')]);
  if (mount === null || root === null) return false;
  // `/Volumes/Macintosh HD` is a link to `/`: the startup disk, always there. A mounted drive is a real folder on
  // a device of its own; a plain folder on the startup disk's device is a leftover from an unclean eject.
  return mount.symlink === true || mount.dev !== root.dev;
}

/** The categories whose folder's volume is not mounted, each with its folder. Empty: every volume is there. */
export async function storageOfflineFolders(
  folders: Partial<Record<StorageCategory, string>>,
  statFn: StorageStat = realStat,
): Promise<Array<{ category: StorageCategory; path: string }>> {
  const entries = Object.entries(folders) as Array<[StorageCategory, string]>;
  const online = await Promise.all(entries.map(([, path]) => storageVolumeOnline(path, statFn)));
  return entries.filter((_, i) => !online[i]).map(([category, path]) => ({ category, path }));
}

/** One line for the dashboard and logs: `volume offline: /Volumes/Ext (mirrors, forge)`. */
export function storageOfflineMessage(offline: ReadonlyArray<{ category: StorageCategory; path: string }>): string | null {
  if (offline.length === 0) return null;
  const byVolume = new Map<string, StorageCategory[]>();
  for (const { category, path } of offline) {
    const volume = storageVolumeOf(path) ?? path;
    byVolume.set(volume, [...(byVolume.get(volume) ?? []), category]);
  }
  return `volume offline: ${[...byVolume].map(([v, cats]) => `${v} (${cats.join(', ')})`).join('; ')}`;
}

type DfRow = { source: string; totalBytes: number; freeBytes: number; mountPoint: string };

/** `df -kP <path>`'s data row. The mount point is the rest of the line, so a name with spaces survives. */
export function parseStorageDf(stdout: string): DfRow | null {
  const line = stdout.split('\n').slice(1).find((l) => l.trim() !== '');
  const match = line ? /^(.+?)\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s+(\/.*)$/.exec(line) : null;
  if (!match) return null;
  return { source: match[1]!, totalBytes: Number(match[2]) * 1024, freeBytes: Number(match[4]) * 1024, mountPoint: match[5]! };
}

/** `diskutil info <mount>`'s `Key: Value` lines. */
export function parseStorageDiskutil(stdout: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of stdout.split('\n')) {
    const match = /^\s*([^:]+?):\s+(.+?)\s*$/.exec(line);
    if (match) out[match[1]!] = match[2]!;
  }
  return out;
}

const NO_POSIX = /^(ms-?dos|fat\d*|exfat|ntfs|vfat)/i;

const isNetworkSource = (source: string): boolean => source.startsWith('//') || /^[^/][^:]*:\//.test(source) || source.startsWith('map ');

async function nearestExisting(path: string, statFn: StorageStat): Promise<string> {
  let at = path;
  while ((await statFn(at)) === null) {
    const up = dirname(at);
    if (up === at) return at;
    at = up;
  }
  return at;
}

/**
 * Inspects the volume a folder is (or will be) on, for `Settings ▸ Midnite Git`'s storage picker. Never throws:
 * what could not be read is null, and says so in `warnings`.
 */
export async function inspectStorageVolume(
  path: string,
  deps: { exec: ContainerExec; stat?: StorageStat; category?: StorageCategory },
): Promise<StorageVolumeInfo> {
  const statFn = deps.stat ?? realStat;
  const warnings: string[] = [];
  const online = await storageVolumeOnline(path, statFn);
  const checkedPath = await nearestExisting(path, statFn);
  const info: StorageVolumeInfo = {
    path,
    checkedPath,
    mountPoint: null,
    online,
    fileSystem: null,
    freeBytes: null,
    totalBytes: null,
    removable: null,
    internal: null,
    network: false,
    posixPermissions: null,
    warnings,
  };
  if (!online) {
    warnings.push(`${storageVolumeOf(path)} is not mounted.`);
    return info;
  }

  const df = await deps.exec('df', ['-kP', checkedPath], { timeoutMs: 10_000 });
  const row = df.ok && df.exitCode === 0 ? parseStorageDf(df.stdout) : null;
  if (row) {
    info.mountPoint = row.mountPoint;
    info.freeBytes = row.freeBytes;
    info.totalBytes = row.totalBytes;
    info.network = isNetworkSource(row.source);
  } else {
    warnings.push('Free space could not be read.');
  }

  if (!info.network && row) {
    const du = await deps.exec('diskutil', ['info', row.mountPoint], { timeoutMs: 10_000 });
    if (du.ok && du.exitCode === 0) {
      const fields = parseStorageDiskutil(du.stdout);
      info.fileSystem = fields['File System Personality'] ?? fields['Type (Bundle)'] ?? null;
      const removable = fields['Removable Media'];
      if (removable) info.removable = /removable/i.test(removable);
      const location = fields['Device Location'];
      if (location) info.internal = /internal/i.test(location);
      if (fields['Protocol'] && /smb|nfs|afp|webdav/i.test(fields['Protocol'])) info.network = true;
    } else {
      warnings.push('diskutil could not describe this volume.');
    }
  }

  if (info.fileSystem) info.posixPermissions = !NO_POSIX.test(info.fileSystem.replace(/\s+/g, ''));
  if (info.posixPermissions === false)
    warnings.push(`${info.fileSystem} has no POSIX permissions: the private (0600/0700) files Midnite Git writes cannot stay private here.`);
  if (info.removable === true || info.internal === false)
    warnings.push('This is an external drive: while it is unplugged, Midnite Git pauses rather than writing anywhere else.');
  if (info.network) {
    warnings.push('This is a network share.');
    if (deps.category === undefined || deps.category === 'forge')
      info.refused = "The forge's database cannot live on a network share: SQLite locking is not safe over one.";
  }
  return info;
}
