import type { Forge } from '@midnite/studio-shared';

import { loadMirrorConfig, updateMirrorConfig, type MirrorConfig, type MirrorConfigRepo } from './mirror-config';
import { createForgeMetadataSource, type ForgeReadAdapter } from './forge-metadata-source';
import { remoteDefaultBranch } from './mirror-git';
import { mirrorPaths } from './mirror-layout';
import { storageMirrorRoot } from './storage/storage-layout';
import { createStorageGuard, type StorageGuard } from './storage/storage-guard';
import { loadStorageLayout } from './storage/storage-settings';
import type { MetadataSource } from './mirror-metadata';
import { refreshMirror, type MirrorResult } from './mirror-refresh';
import { createMirrorScheduler } from './mirror-scheduler';

/** What the composing app knows about a configured repo: its forge, an adapter for it, and who the adapter acts as. */
export type ResolvedMirrorForge = { forge: Forge; adapter: ForgeReadAdapter; account: string };

export type MirrorHostDeps = {
  /** `mirrors.json`. */
  configFile: string;
  /**
   * The app's own adapter lookup (it holds the accounts); `null` mirrors the refs only (Tier 1), which
   * is also what a host with no account, or a forge kind with no adapter, gets.
   */
  resolve: (repo: MirrorConfigRepo) => Promise<ResolvedMirrorForge | null>;
  home?: string;
  warn?: (message: string) => void;
  /** The restore drill (Phase 119 Theme G): started and stopped with the scheduler, so only the app holding the mirror lease drills. */
  drill?: { start(): void; stop(): void };
  /** Theme J's storage guard (offline volume, low space); built from `home` when absent. */
  storage?: Pick<StorageGuard, 'blocked'>;
  /** How often a paused scheduler looks for its drive again (Theme J.3); 30 s. */
  storageWatchMs?: number;
  /** Test seams. */
  defaultBranch?: typeof remoteDefaultBranch;
  refresh?: typeof refreshMirror;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
};

/**
 * Phase 119 Theme A's host: the scheduler wired to `mirrors.json`, the real refresh, and a metadata
 * source composed per repo from the app's adapter. `start()` runs what is due and keeps the timer;
 * `stop()` (on quit) clears it and aborts a run in flight. Nothing here throws into the app: a repo that cannot be resolved is
 * mirrored as refs only, and a config that cannot be read is reported and retried by the scheduler.
 */
export function createMirrorHost(deps: MirrorHostDeps) {
  const refresh = deps.refresh ?? refreshMirror;
  const warn = deps.warn ?? (() => undefined);
  const defaultBranch = deps.defaultBranch ?? remoteDefaultBranch;

  async function sourceFor(repo: MirrorConfigRepo, root: string, signal: AbortSignal): Promise<MetadataSource | undefined> {
    let resolved: ResolvedMirrorForge | null = null;
    try {
      resolved = await deps.resolve(repo);
    } catch (error) {
      warn(`mirror ${repo.host}/${repo.owner}/${repo.repo}: no adapter (${error instanceof Error ? error.message : String(error)}); refs only`);
    }
    return resolved ? createForgeMetadataSource({ ...resolved, defaultBranch: () => defaultBranch(mirrorPaths(root, repo).bare, signal) }) : undefined;
  }

  const storage = deps.storage ?? createStorageGuard({ home: deps.home });
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const storageWatchMs = deps.storageWatchMs ?? 30_000;
  /** The last gate answer: a reason while paused. */
  let paused: string | null = null;
  let watch: unknown = null;
  let started = false;

  // Paused, the host looks for the drive (or the space) again every `storageWatchMs`; once it is back it runs
  // what became due meanwhile. Never paused (every default install): no timer beyond the scheduler's own.
  const gate = async (): Promise<string | null> => {
    paused = await storage.blocked(['mirrors']);
    if (paused !== null && watch === null) armWatch();
    return paused;
  };

  function armWatch(): void {
    if (!started) return;
    watch = setTimer(() => {
      watch = null;
      void (async () => {
        const now = await storage.blocked(['mirrors']).catch((e: unknown) => String(e));
        paused = now;
        if (now === null) await scheduler.reschedule().catch(() => undefined);
        else armWatch();
      })();
    }, storageWatchMs);
  }

  const scheduler = createMirrorScheduler({
    gate,
    load: () => loadMirrorConfig(deps.configFile),
    // `updateMirrorConfig` is the file's one serialiser: it re-reads the file and this changes only `state`,
    // so a selection saved meanwhile survives. State is kept only for repos still selected at write time,
    // which also prunes the entries of de-selected repos and ignores a run that finished after de-selection.
    record: async (result: MirrorResult) => {
      await updateMirrorConfig(deps.configFile, (config) => {
        const selected = new Set(config.repos.map((r) => `${r.host}/${r.owner}/${r.repo}`));
        const entry = { at: result.at, status: result.status, ...(result.reason ? { reason: result.reason } : {}) };
        const state = Object.fromEntries(Object.entries(config.state).filter(([key]) => selected.has(key)));
        if (selected.has(result.key)) state[result.key] = entry;
        return { ...config, state };
      });
    },
    warn,
    refresh: async (repo: MirrorConfigRepo, config: MirrorConfig, signal: AbortSignal) => {
      const root = storageMirrorRoot(config.root, await loadStorageLayout({ home: deps.home }));
      return refresh({ root, repo, url: repo.url, source: await sourceFor(repo, root, signal), signal });
    },
    now: deps.now,
    setTimer: deps.setTimer,
    clearTimer: deps.clearTimer,
  });

  return {
    /** Idempotent enough for boot: errors are reported, never thrown. */
    start: (): Promise<void> => {
      deps.drill?.start();
      started = true;
      return scheduler.start().catch((error) => warn(`mirror scheduler: ${error instanceof Error ? error.message : String(error)}`));
    },
    stop: () => {
      started = false;
      if (watch !== null) clearTimer(watch);
      watch = null;
      deps.drill?.stop();
      scheduler.stop();
    },
    /** A changed config: due repos now, timer re-armed; nothing before `start()`. Reports errors, never throws. */
    reschedule: (): Promise<void> => scheduler.reschedule().catch((error) => warn(`mirror scheduler: ${error instanceof Error ? error.message : String(error)}`)),
    runNow: scheduler.runNow,
    /** Theme J.4: a storage move waits for the run in flight. */
    idle: scheduler.idle,
  };
}

export type MirrorHost = ReturnType<typeof createMirrorHost>;
