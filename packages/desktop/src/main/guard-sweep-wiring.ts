import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { promisify } from 'node:util';

import { BrowserWindow } from 'electron';
import {
  createGuardScheduler,
  createGuardSweepsStore,
  createGuardResolvers,
  defaultGuardChecks,
  GUARD_DEFAULT_SCHEDULE,
  parsePmsetBattery,
  shouldHoldSweep,
  guardedFetchFor,
  GUARD_HISTORY_SCAN_SWITCH,
  runGuardSweep,
  type GuardScheduler,
  type GuardSweepsStore,
} from '@midnite/studio-runtime';
import { privacySwitchOn, type LoopRunFindingsSummary, type LoopSchedule } from '@midnite/studio-shared';

import { readVisitedOrigins, visitedOriginsEnabled } from './browser-visited-origins';
import { getFindingsLedger } from './ipc/vanguard-handlers';
import { defaultLogger } from './log';
import { listRepos } from './repo-registry';
import { agentHistoryReadsEnabled, currentSettings, onSettingsChange, settingsSynced } from './settings-mirror';

const execFileAsync = promisify(execFile);

/**
 * Studio's one scheduled Guard sweep (Phase 122 Themes A to C): the runtime's scheduler over the loop's schedule
 * (mirrored from the renderer through `settings-mirror.ts`), running the default checks with real resolvers into
 * the findings ledger. It runs with or without an agent installed and never touches a pty.
 *
 * Feeds go out through `guardedFetchFor('guard')`, so the `guard-feeds` Privacy switch and the egress registry gate every
 * call; the threat feed is skipped until a trusted key is built in. A scheduled sweep is held while the window is blurred
 * and the Mac is on battery below 20% (`shouldHoldSweep`); *Sweep now* is not.
 */
const MAX_SUMMARY_AGE_MS = 2 * 24 * 60 * 60 * 1000;
let scheduler: GuardScheduler | null = null;
let store: GuardSweepsStore | null = null;
let stopWatching: (() => void) | null = null;

/** A sweep is a set of network feeds and a lockfile walk, not an agent pass: cadences faster than hourly run hourly. */
const FASTER_THAN_HOURLY: ReadonlySet<string | undefined> = new Set([undefined, 'continuous', '1m', '2m', '5m', '10m', '15m', '30m']);

const guardSchedule = (): LoopSchedule => {
  const schedule = currentSettings().guardSchedule ?? GUARD_DEFAULT_SCHEDULE;
  return FASTER_THAN_HOURLY.has(schedule.frequency) ? { ...schedule, frequency: 'hourly' } : schedule;
};

export function startGuardSweeps(options: { userData: string }): void {
  stopGuardSweeps();
  const { userData } = options;
  const sweepsStore = createGuardSweepsStore(userData);
  store = sweepsStore;
  const sweeper = createGuardScheduler({
    userData,
    getSchedule: guardSchedule,
    shouldDefer: async () => {
      const blurred = !BrowserWindow.getAllWindows().some((win) => win.isFocused());
      if (!blurred) return false;
      const out = await execFileAsync('pmset', ['-g', 'batt'], { timeout: 5_000 }).then((r) => r.stdout, () => '');
      return shouldHoldSweep({ blurred, battery: parsePmsetBattery(out) });
    },
    onError: (error) => defaultLogger.warn(`guard sweep failed: ${String(error)}`),
    onSweep: async () => {
      // Read once per sweep: the composer's opt-in switch for the git-history secrets pass (off unless synced on).
      const scanGitHistory = settingsSynced() && currentSettings().guardHistoryScan === true;
      // Phase 122 Theme E: the sites check gets a history only while "Remember visited sites" is on; off, it has no
      // resolver and is skipped exactly as before.
      const keepVisitedOrigins = visitedOriginsEnabled();
      const result = await runGuardSweep({
        userData,
        checks: defaultGuardChecks(),
        ledger: getFindingsLedger(),
        sweepsStore,
        context: {
          switches: { [GUARD_HISTORY_SCAN_SWITCH]: scanGitHistory },
          resolvers: createGuardResolvers({
            userData,
            home: homedir(),
            repos: async () => (await listRepos()).map((repo) => repo.path),
            fetch: guardedFetchFor('guard'),
            allowConfigRead: agentHistoryReadsEnabled,
            // `softwareupdate -l` is Apple egress the guarded fetch cannot see, so the same switch gates it here (fails closed until settings sync).
            allowUpdateCheck: () => settingsSynced() && privacySwitchOn(currentSettings().egress, 'guard-feeds'),
            scanGitHistory: () => scanGitHistory,
            ...(keepVisitedOrigins ? { readBrowserHistory: readVisitedOrigins } : {}),
            readVanguardFindings: (since) => getFindingsLedger().list({ source: 'vanguard', since }),
            exec: async (file, args) => (await execFileAsync(file, [...args], { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 })).stdout,
          }),
        },
      });
      const skipped = Object.keys(result.record.inputsSkipped);
      defaultLogger.info(`guard sweep: ${result.findings.length} findings, ${result.record.checksRun.length} checks${skipped.length ? `, skipped ${skipped.join(', ')}` : ''}`);
    },
  });
  scheduler = sweeper;
  let armed = JSON.stringify(guardSchedule());
  // The schedule changes in the composer; re-arm only when it did, not on every unrelated setting.
  stopWatching = onSettingsChange(() => {
    const next = JSON.stringify(guardSchedule());
    if (next === armed) return;
    armed = next;
    void sweeper.reschedule().catch((error: unknown) => defaultLogger.warn(`guard sweep: ${String(error)}`));
  });
  void sweeper.start().catch((error: unknown) => defaultLogger.warn(`guard sweep: ${String(error)}`));
}

/** Runs a sweep now, for the Sweep now button and the palette command; refuses while another is running. */
export async function sweepGuardNow(): Promise<{ ok: boolean; message?: string }> {
  if (!scheduler) return { ok: false, message: 'Guard sweeps are not running.' };
  try {
    await scheduler.sweepNow();
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export function stopGuardSweeps(): void {
  stopWatching?.();
  stopWatching = null;
  scheduler?.stop();
  scheduler = null;
}

/** The latest sweep's severity counts, for a Guard run's ledger record (`loop-runs.ts`); `undefined` before any sweep. */
export async function latestGuardSweepSummary(): Promise<LoopRunFindingsSummary | undefined> {
  const latest = await store?.latest();
  // Counts from a sweep that stopped long ago are not this run's findings.
  if (!latest || Date.now() - latest.endedAt > MAX_SUMMARY_AGE_MS) return undefined;
  const { critical, high, medium, low, info } = latest.counts;
  return { critical, high, medium, low, info, total: critical + high + medium + low + info };
}
