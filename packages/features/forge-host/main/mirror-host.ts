import type { Forge } from '@midnite/studio-shared';

import { loadMirrorConfig, updateMirrorConfig, type MirrorConfig, type MirrorConfigRepo } from './mirror-config';
import { createForgeMetadataSource, type ForgeReadAdapter } from './forge-metadata-source';
import { remoteDefaultBranch } from './mirror-git';
import { mirrorPaths } from './mirror-layout';
import { storageMirrorRoot } from './storage/storage-layout';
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

  const scheduler = createMirrorScheduler({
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
      return scheduler.start().catch((error) => warn(`mirror scheduler: ${error instanceof Error ? error.message : String(error)}`));
    },
    stop: () => {
      deps.drill?.stop();
      scheduler.stop();
    },
    /** A changed config: due repos now, timer re-armed; nothing before `start()`. Reports errors, never throws. */
    reschedule: (): Promise<void> => scheduler.reschedule().catch((error) => warn(`mirror scheduler: ${error instanceof Error ? error.message : String(error)}`)),
    runNow: scheduler.runNow,
  };
}

export type MirrorHost = ReturnType<typeof createMirrorHost>;
