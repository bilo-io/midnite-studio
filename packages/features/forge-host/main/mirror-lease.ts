import { copyFile, open, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join } from 'node:path';

import { ensurePrivateDir } from '@midnite/studio-runtime';

import type { MirrorResult } from './mirror-refresh';

/**
 * One mirror scheduler per machine (Phase 119 Theme C). Studio and Midnite Git both compose forge-host's
 * mirror host, and both may run at once; two schedulers over one `mirrors.json` would clone every repo
 * twice and race on its run state. So the two share one config under the runtime's data directory
 * (`sharedMirrorFiles`) and a lease beside it: an `O_EXCL`-created `mirrors.lock` naming the holder
 * (`{owner, pid, at}`). Only the holder's scheduler runs. It renews `at` every poll; a lease whose pid is
 * gone, or whose `at` is older than {@link MIRROR_LEASE_STALE_MS}, is broken by the next app that polls.
 * The other app keeps answering the picker and the dashboard over the same file — a selection it saves is
 * picked up by the holder, which re-runs its schedule when the file's mtime moves.
 */

/** How often a host renews its lease (holder) or tries to take one (everyone else). */
export const MIRROR_LEASE_POLL_MS = 60_000;
/** A lease not renewed for this long is abandoned (a crashed or suspended holder whose pid was reused). */
export const MIRROR_LEASE_STALE_MS = 5 * 60_000;

export type MirrorLease = { owner: string; pid: number; at: string };

/** `mirrors.json` and its lease, shared by every app on this machine: `<runtimeDirectory>/git/`. */
export function sharedMirrorFiles(runtimeDirectory: string): { configFile: string; lockFile: string } {
  const dir = join(runtimeDirectory, 'git');
  return { configFile: join(dir, 'mirrors.json'), lockFile: join(dir, 'mirrors.lock') };
}

/**
 * Before the shared file existed each app kept its own `mirrors.json` under its userData. The first app to
 * start after the move copies its old file across (never over an existing shared one); the old file stays
 * where it was, unread. Returns whether it copied.
 */
export async function adoptLegacyMirrorConfig(sharedFile: string, legacyFile: string): Promise<boolean> {
  try {
    await stat(legacyFile);
  } catch {
    return false;
  }
  await ensurePrivateDir(dirname(sharedFile));
  try {
    await copyFile(legacyFile, sharedFile, constants.COPYFILE_EXCL);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
}

/** The lease as written, or `null` when there is none (or it cannot be read as one). */
export async function readMirrorLease(lockFile: string): Promise<MirrorLease | null> {
  try {
    const raw = JSON.parse(await readFile(lockFile, 'utf8')) as Partial<MirrorLease>;
    if (typeof raw.owner !== 'string' || typeof raw.pid !== 'number' || typeof raw.at !== 'string') return null;
    return { owner: raw.owner, pid: raw.pid, at: raw.at };
  } catch {
    return null;
  }
}

export type MirrorLeaseDeps = {
  lockFile: string;
  /** The app id written into the lease (`studio`, `git`), which the dashboard names. */
  owner: string;
  pid?: number;
  now?: () => number;
  /** Whether a pid is a live process. Default: `process.kill(pid, 0)`. */
  isAlive?: (pid: number) => boolean;
};

function defaultIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else — alive.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** The holder, unless it is stale: a dead pid, or an `at` older than the stale window. */
export async function liveMirrorLease(deps: Omit<MirrorLeaseDeps, 'owner'>): Promise<MirrorLease | null> {
  const lease = await readMirrorLease(deps.lockFile);
  if (lease === null) return null;
  const now = (deps.now ?? Date.now)();
  const age = now - Date.parse(lease.at);
  if (!Number.isFinite(age) || age > MIRROR_LEASE_STALE_MS) return null;
  return (deps.isAlive ?? defaultIsAlive)(lease.pid) ? lease : null;
}

function leaseFor(deps: MirrorLeaseDeps): MirrorLease {
  return { owner: deps.owner, pid: deps.pid ?? process.pid, at: new Date((deps.now ?? Date.now)()).toISOString() };
}

async function createExclusive(deps: MirrorLeaseDeps): Promise<boolean> {
  await ensurePrivateDir(dirname(deps.lockFile));
  try {
    const handle = await open(deps.lockFile, 'wx', 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(leaseFor(deps))}\n`);
    } finally {
      await handle.close();
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
}

/**
 * Take the lease if it is free or stale; `true` when this process now holds it (or already did). A stale
 * lease is removed and re-created exclusively. Two apps breaking the same stale lease in the same instant
 * can both think they won; the next renew settles it (only the file's pid renews, the other stops), and
 * the first run waits a minute after launch, so the overlap never reaches a clone. An unreadable lock
 * file counts as stale.
 */
export async function tryAcquireMirrorLease(deps: MirrorLeaseDeps): Promise<boolean> {
  if (await createExclusive(deps)) return true;
  const pid = deps.pid ?? process.pid;
  const current = await readMirrorLease(deps.lockFile);
  if (current !== null && current.pid === pid && current.owner === deps.owner) return renewMirrorLease(deps);
  if ((await liveMirrorLease(deps)) !== null) return false;
  await unlink(deps.lockFile).catch(() => undefined);
  return createExclusive(deps);
}

/** Re-stamp `at` while the lease is still ours; `false` means another app took it (stop scheduling). */
export async function renewMirrorLease(deps: MirrorLeaseDeps): Promise<boolean> {
  const current = await readMirrorLease(deps.lockFile);
  if (current === null || current.pid !== (deps.pid ?? process.pid) || current.owner !== deps.owner) return false;
  await writeFile(deps.lockFile, `${JSON.stringify(leaseFor(deps))}\n`, { mode: 0o600 });
  return true;
}

/** Let go on quit, only if the lease is still ours. */
export async function releaseMirrorLease(deps: MirrorLeaseDeps): Promise<void> {
  const current = await readMirrorLease(deps.lockFile);
  if (current !== null && current.pid === (deps.pid ?? process.pid) && current.owner === deps.owner) {
    await unlink(deps.lockFile).catch(() => undefined);
  }
}

/** What the shared host drives: forge-host's `MirrorHost`, structurally. */
export type LeasedMirrorHost = {
  start: () => Promise<void>;
  stop: () => void;
  reschedule: () => Promise<void>;
  runNow: () => Promise<MirrorResult[]>;
};

export type SharedMirrorHostDeps = MirrorLeaseDeps & {
  host: LeasedMirrorHost;
  configFile: string;
  pollMs?: number;
  warn?: (message: string) => void;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
  /** The config's mtime, ms; `null` when it does not exist. */
  mtime?: (file: string) => Promise<number | null>;
};

const fileMtime = (file: string): Promise<number | null> => stat(file).then((s) => s.mtimeMs, () => null);

/**
 * The mirror host behind the lease: `start()` polls at once and every {@link MIRROR_LEASE_POLL_MS}. While
 * this app holds the lease its scheduler runs and is re-scheduled whenever `mirrors.json` changed (a
 * selection saved by the other app); when it loses the lease the scheduler stops. `stop()` stops it and
 * releases the lease, so the other app takes over on its next poll.
 */
export function createSharedMirrorHost(deps: SharedMirrorHostDeps) {
  const warn = deps.warn ?? (() => undefined);
  const every = deps.setInterval ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
  const clear = deps.clearInterval ?? ((h: unknown) => clearInterval(h as ReturnType<typeof setInterval>));
  const mtime = deps.mtime ?? fileMtime;
  let holding = false;
  let stopped = true;
  let handle: unknown = null;
  let seenMtime: number | null = null;
  let polling: Promise<void> | null = null;

  async function pollOnce(): Promise<void> {
    if (stopped) return;
    try {
      if (holding) {
        if (!(await renewMirrorLease(deps))) {
          holding = false;
          deps.host.stop();
          warn('mirror lease taken by another app; this app stops scheduling');
          return;
        }
        const m = await mtime(deps.configFile);
        if (m !== seenMtime) {
          seenMtime = m;
          await deps.host.reschedule();
        }
        return;
      }
      if (await tryAcquireMirrorLease(deps)) {
        if (stopped) return void (await releaseMirrorLease(deps));
        holding = true;
        seenMtime = await mtime(deps.configFile);
        await deps.host.start();
      }
    } catch (error) {
      warn(`mirror lease: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** One poll at a time: a slow first run must not let a second poll start the scheduler again. */
  function poll(): Promise<void> {
    if (polling) return polling;
    const current = pollOnce().finally(() => {
      polling = null;
    });
    polling = current;
    return current;
  }

  return {
    start(): Promise<void> {
      if (!stopped) return Promise.resolve();
      stopped = false;
      handle = every(() => void poll(), deps.pollMs ?? MIRROR_LEASE_POLL_MS);
      if (typeof (handle as { unref?: () => void })?.unref === 'function') (handle as { unref: () => void }).unref();
      return poll();
    },
    stop(): void {
      stopped = true;
      if (handle !== null) clear(handle);
      handle = null;
      if (holding) {
        holding = false;
        deps.host.stop();
        void releaseMirrorLease(deps).catch(() => undefined);
      }
    },
    /** A selection this app saved: re-run now if it holds the lease; otherwise the holder notices the file. */
    reschedule: (): Promise<void> => (holding ? deps.host.reschedule() : Promise.resolve()),
    runNow: (): Promise<MirrorResult[]> => (holding ? deps.host.runNow() : Promise.resolve([])),
    /** Whether this app's scheduler is the one running. */
    holding: (): boolean => holding,
    /** For tests: one poll now. */
    poll,
  };
}

export type SharedMirrorHost = ReturnType<typeof createSharedMirrorHost>;
