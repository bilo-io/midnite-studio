import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { writePrivateFile, ensurePrivateDir } from '@midnite/studio-runtime';
import { ForgeHostDrillResultSchema, type ForgeHostDrillCadence, type ForgeHostDrillResult, type ForgeHostDrillStatus } from '@midnite/studio-shared';
import { z } from 'zod';

import { defaultForgejoSettingsFile, forgejoSettingsStore } from './container/forgejo-settings';
import { drillMirror } from './drill-mirror';
import { loadMirrorConfig } from './mirror-config';
import { isMirrorPresent } from './mirror-git';
import { mirrorPaths } from './mirror-layout';
import { storageMirrorRoot } from './storage/storage-layout';
import { loadStorageLayout } from './storage/storage-settings';
import { storageOfflineFolders, storageOfflineMessage, type StorageStat } from './storage/storage-volume';

/** The drill's period per cadence; `off` has none. */
export const DRILL_PERIOD_MS: Record<Exclude<ForgeHostDrillCadence, 'off'>, number> = {
  weekly: 7 * 86_400_000,
  monthly: 30 * 86_400_000,
};
/** How often a running host asks whether a drill is due. */
export const DRILL_POLL_MS = 3_600_000;
export const DEFAULT_DRILL_CADENCE: ForgeHostDrillCadence = 'monthly';

const DrillStateSchema = z.object({ lastRunAt: z.string().nullable().default(null), results: z.array(ForgeHostDrillResultSchema).default([]) });
type DrillState = z.infer<typeof DrillStateSchema>;

export type DrillHostDeps = {
  /** `mirrors.json`; the drill's own state (`drill.json`) is written beside it unless `stateFile` says otherwise. */
  configFile: string;
  home?: string;
  /** `Settings ▸ Midnite Git`'s file; the default is `~/Midnite/Git/settings.json`. */
  settingsFile?: string;
  stateFile?: string;
  warn?: (message: string) => void;
  /** Test seams. */
  storageStat?: StorageStat;
  drillOne?: typeof drillMirror;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
};

/**
 * The restore drill, hosted (Phase 119 Theme G): on the cadence in Settings, and whenever asked, it runs
 * {@link drillMirror} over every mirror that is on disk and keeps the outcome in `drill.json` for the dashboard.
 * `start`/`stop` follow the mirror scheduler (so only the app holding the mirror lease drills); `run` and
 * `status` serve the dashboard's ops in either app. Nothing here throws into the app.
 */
export function createDrillHost(deps: DrillHostDeps) {
  const now = deps.now ?? Date.now;
  const warn = deps.warn ?? (() => undefined);
  const drillOne = deps.drillOne ?? drillMirror;
  const arm = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const disarm = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const stateFile = deps.stateFile ?? join(dirname(deps.configFile), 'drill.json');
  const settings = forgejoSettingsStore(deps.settingsFile ?? defaultForgejoSettingsFile(deps.home));
  let running: Promise<ForgeHostDrillResult[]> | null = null;
  let timer: unknown = null;
  let stopped = true;
  /** `stop()` landed mid-run: finish the mirror in hand and drill no more. */
  let aborted = false;

  const cadence = async (): Promise<ForgeHostDrillCadence> => (await settings.load().catch(() => null))?.drill ?? DEFAULT_DRILL_CADENCE;

  async function readState(): Promise<DrillState> {
    try {
      return DrillStateSchema.parse(JSON.parse(await readFile(stateFile, 'utf8')));
    } catch {
      return { lastRunAt: null, results: [] };
    }
  }

  const nextDue = (when: ForgeHostDrillCadence, lastRunAt: string | null): string | null =>
    when === 'off' || lastRunAt === null ? null : new Date(Date.parse(lastRunAt) + DRILL_PERIOD_MS[when]).toISOString();

  async function status(): Promise<ForgeHostDrillStatus> {
    const [when, state] = await Promise.all([cadence(), readState()]);
    return { cadence: when, lastRunAt: state.lastRunAt, running: running !== null, nextDueAt: nextDue(when, state.lastRunAt), results: state.results };
  }

  async function runOnce(): Promise<ForgeHostDrillResult[]> {
    aborted = false;
    const config = await loadMirrorConfig(deps.configFile);
    const root = storageMirrorRoot(config.root, await loadStorageLayout({ home: deps.home, settingsFile: deps.settingsFile }));
    // Theme J.3: an unplugged drive is not "no mirrors on disk"; it is a paused drill, and nothing is recorded.
    const offline = storageOfflineMessage(await storageOfflineFolders({ mirrors: root }, deps.storageStat));
    if (offline !== null) throw new Error(`restore drill paused: ${offline}`);
    const results: ForgeHostDrillResult[] = [];
    for (const repo of config.repos) {
      if (aborted) break;
      let present = false;
      try {
        present = await isMirrorPresent(mirrorPaths(root, repo).bare);
      } catch {
        present = false; // a key that cannot be a path has no mirror
      }
      if (present) results.push(await drillOne({ root, repo }));
    }
    // Nothing on disk to drill (a fresh profile before the first mirror run) is not a drill: record nothing, ask again later.
    if (results.length > 0) {
      await ensurePrivateDir(dirname(stateFile));
      await writePrivateFile(stateFile, `${JSON.stringify({ lastRunAt: new Date(now()).toISOString(), results }, null, 2)}\n`);
    }
    return results;
  }

  /** One drill at a time: a second ask while one runs gets the same run. */
  function run(): Promise<ForgeHostDrillResult[]> {
    if (running) return running;
    const current = runOnce().finally(() => {
      running = null;
    });
    running = current;
    return current;
  }

  async function tick(): Promise<void> {
    try {
      const [when, state] = await Promise.all([cadence(), readState()]);
      if (when === 'off') return;
      const due = state.lastRunAt === null || now() - Date.parse(state.lastRunAt) >= DRILL_PERIOD_MS[when];
      if (due) await run();
    } catch (error) {
      warn(`restore drill: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (!stopped) timer = arm(() => void tick(), DRILL_POLL_MS);
    }
  }

  return {
    status,
    run,
    /** Asks at once and then every {@link DRILL_POLL_MS}; idempotent. */
    start(): void {
      if (!stopped) return;
      stopped = false;
      void tick();
    },
    stop(): void {
      stopped = true;
      aborted = running !== null;
      if (timer !== null) disarm(timer);
      timer = null;
    },
  };
}

export type DrillHost = ReturnType<typeof createDrillHost>;
