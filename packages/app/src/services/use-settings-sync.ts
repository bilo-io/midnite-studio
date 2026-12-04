import { useEffect } from 'react';

import { GUARD_HISTORY_SCAN_MODIFIER } from '@midnite/studio-shared';

import { bridge } from './bridge';
import { useUiStore } from '../store/ui-store';

/**
 * Pushes `ui-store`'s auto-fetch settings into main (Phase 84 Theme B.4) —
 * on mount (so a scheduler started before this hook's first render sees the
 * real settings rather than main's built-in defaults) and again on every
 * change. `ui-store` stays the sole owner; main only mirrors the last
 * snapshot it was sent (`settings-mirror.ts`).
 *
 * Mounted once in the main window's `Shell()` — `fetch-scheduler.ts` is one
 * instance for the whole process, so one pusher is enough; a popout never
 * changes these settings (there is no Settings entry point in a popout) and
 * needs no copy of its own.
 */
export function useSettingsSync(): void {
  const autoFetchEnabled = useUiStore((s) => s.autoFetchEnabled);
  const autoFetchIntervalMs = useUiStore((s) => s.autoFetchIntervalMs);
  const webAppDiscardIdle = useUiStore((s) => s.webAppDiscardIdle);
  const browserDiscardMs = useUiStore((s) => s.browserDiscardMs);
  // Phase 90 Theme C: the account-switch handler that reads this lives in
  // main (`forge-account-handlers.ts`), so the setting has to cross the same
  // way `autoFetchEnabled` does — mirrored, not asked-for on demand.
  const forgeSyncGhAuthSwitch = useUiStore((s) => s.forgeSyncGhAuthSwitch);
  // Phase 96 Theme H: `council-runner.ts` and workflow `executors/agent.ts`
  // both run in main with no renderer store to read, so the binding has to
  // cross the same way `forgeSyncGhAuthSwitch` does.
  const agentBackends = useUiStore((s) => s.agentBackends);
  // Phase 121 Theme E: pty-service reads this at spawn, in main.
  const confineNewSessions = useUiStore((s) => s.confineNewSessions);
  // Phase 115 Themes B + F: main reads the agents' history and prunes its own, so both cross the same way.
  const readAgentHistory = useUiStore((s) => s.readAgentHistory);
  const historyRetentionDays = useUiStore((s) => s.historyRetentionDays);
  // Phase 115 Theme A: `guardedFetch` runs in main, so the egress switches (generated ones plus the two bespoke
  // flags) cross the same way.
  const egressAllAutomaticOff = useUiStore((s) => s.egressAllAutomaticOff);
  const egressSwitches = useUiStore((s) => s.egressSwitches);
  const locateByIpEnabled = useUiStore((s) => s.locateByIpEnabled);
  const reputationFeeds = useUiStore((s) => s.browserReputationFeeds);
  // Phase 122: the Guard sweep runs in main on this schedule.
  const guardSchedule = useUiStore((s) => s.loopSchedules['guard']);
  // Phase 122 Theme D: the opt-in git-history secrets pass — the composer's switch for this run, else its saved default.
  const guardHistoryScan = useUiStore(
    (s) =>
      s.loopModifierChecks['guard']?.[GUARD_HISTORY_SCAN_MODIFIER] ?? s.loopModifierDefaults['guard']?.[GUARD_HISTORY_SCAN_MODIFIER] ?? false,
  );
  // Phase 122 Theme E: main keeps visited origins for Guard's sites check only while this is on.
  const browserVisitedOrigins = useUiStore((s) => s.browserVisitedOrigins);

  // Phase 117 Themes D + E: the browser partition's downloads opt-in and privacy switches live in
  // main, which runs protection-on / downloads-off until the first push.
  const browserDownloads = useUiStore((s) => s.browserDownloads);
  const browserPrivacy = useUiStore((s) => s.browserPrivacy);
  useEffect(() => {
    bridge()?.browser.setDownloads(browserDownloads);
  }, [browserDownloads]);
  useEffect(() => {
    bridge()?.browser.setPrivacy(browserPrivacy);
  }, [browserPrivacy]);
  // Phase 117 Theme G: the ClickFix watch runs in main (it reads the system clipboard); on until told otherwise.
  const browserClipboardWatch = useUiStore((s) => s.browserClipboardWatch);
  useEffect(() => {
    bridge()?.browser.setClipboardWatch({ enabled: browserClipboardWatch });
  }, [browserClipboardWatch]);

  useEffect(() => {
    const api = bridge();
    if (!api) return;
    api.settings.sync({
      autoFetchEnabled,
      // `null`/sub-floor values are already treated as "effectively off" by
      // the old renderer-side gate; main's own floor
      // (`MIN_AUTO_FETCH_INTERVAL_MS`) re-applies the same rule, so a raw
      // fallback here just keeps the payload's type honest.
      autoFetchIntervalMs: autoFetchIntervalMs ?? 60_000,
      webAppDiscardIdle,
      browserDiscardMs,
      forgeSyncGhAuthSwitch,
      agentBackends,
      confineNewSessions,
      readAgentHistory,
      historyRetentionDays,
      egress: {
        allAutomaticOff: egressAllAutomaticOff,
        switches: {
          ...egressSwitches,
          'locate-by-ip': locateByIpEnabled,
          'reputation-urlhaus': reputationFeeds.urlhaus,
          'reputation-openphish': reputationFeeds.openphish,
        },
      },
      ...(guardSchedule ? { guardSchedule } : {}),
      guardHistoryScan,
      browserVisitedOrigins,
    });
  }, [
    autoFetchEnabled,
    autoFetchIntervalMs,
    webAppDiscardIdle,
    browserDiscardMs,
    forgeSyncGhAuthSwitch,
    agentBackends,
    confineNewSessions,
    readAgentHistory,
    historyRetentionDays,
    egressAllAutomaticOff,
    egressSwitches,
    locateByIpEnabled,
    reputationFeeds,
    guardSchedule,
    guardHistoryScan,
    browserVisitedOrigins,
  ]);
}
