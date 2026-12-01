import { failure, type ForgeHostForgeStatus, type ForgeHostRuntimeStatus, type ForgeHostSettings, type GitOpResult } from '@midnite/studio-shared';

import type { ContainerExec } from './exec-port';
import type { ForgejoSettingsStore } from './forgejo-settings';
import type { ForgejoStatus, ForgejoSupervisor } from './forgejo-supervisor';
import { detectForgeRuntime, type RuntimeDetection } from './runtime-detect';

/**
 * The forge's lifecycle (Phase 119 Theme B), over the supervisor: start on launch per the start mode, a health
 * watch while it runs, a restart budget with backoff when it fails or dies, and the quit rule.
 *
 * - `always` — started on launch, left running after quit (the next launch adopts it).
 * - `while-open` — started on launch, stopped on quit.
 * - `manual` — started from the dashboard only; stopped on quit like `while-open`.
 *
 * Quit only ever stops a forge *this* app started: one adopted from the other midnite app is released, so
 * closing Midnite Git does not pull the forge out from under Studio.
 *
 * Restarts: a start that fails with `failed` (or a running forge that stops answering `/api/healthz` twice in a
 * row) is retried after 5 s, 30 s and 2 min, at most three times in ten minutes. `no-runtime` and
 * `vault-unavailable` need the user, so they are never retried. A start from the dashboard resets the budget.
 */

export type ForgejoRows = { runtime: ForgeHostRuntimeStatus; forge: ForgeHostForgeStatus };

export type ForgejoLifecycleOptions = {
  supervisor: ForgejoSupervisor;
  settings: ForgejoSettingsStore;
  exec: ContainerExec;
  detect?: (exec: ContainerExec) => Promise<RuntimeDetection>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Restart delays, in order; their count is the budget. */
  backoffMs?: readonly number[];
  /** The window the budget is counted over. */
  budgetWindowMs?: number;
  healthEveryMs?: number;
  log?: (line: string) => void;
};

export interface ForgejoLifecycle {
  /** On app launch: start unless the mode is `manual`. Never throws. */
  launch(): Promise<void>;
  /** From the dashboard: start now and reset the restart budget. */
  start(): Promise<GitOpResult>;
  /** From the dashboard: stop now (whoever started it) and cancel any pending restart. */
  stop(): Promise<GitOpResult>;
  /** On quit: stop what this app started unless the mode is `always`; release an adopted forge. Resolves whether it stopped one. */
  quit(): Promise<boolean>;
  rows(): Promise<ForgejoRows>;
  settings(): Promise<ForgeHostSettings>;
  saveSettings(settings: ForgeHostSettings): Promise<ForgeHostSettings>;
  /** The forge's URL while it runs, else null — what an import pushes to. */
  url(): string | null;
}

const DEFAULT_BACKOFF_MS = [5_000, 30_000, 120_000] as const;
const UNHEALTHY_STRIKES = 2;
/** Detection for the runtime row is cached: the dashboard polls, and a probe runs three CLIs. */
const DETECTION_TTL_MS = 60_000;

const STARTING_STEPS: Partial<Record<ForgejoStatus['state'], string>> = {
  detecting: 'Looking for a container runtime',
  pulling: 'Pulling the pinned image',
  'backing-up': 'Backing up the database before an upgrade',
  starting: 'Starting the container',
  bootstrapping: 'Setting up the admin account',
};

/** The dashboard's forge row from the supervisor's status. */
export function forgejoForgeRow(status: ForgejoStatus, startMode: ForgeHostSettings['startMode'], retryAt: number | null): ForgeHostForgeStatus {
  switch (status.state) {
    case 'running':
      return { state: 'running', url: status.url ?? '', port: status.port, version: status.version ?? 'unknown', owned: status.owned };
    case 'no-runtime':
    case 'vault-unavailable':
    case 'failed':
      return { state: 'error', message: status.message ?? 'The forge failed.', retryAt: retryAt === null ? null : new Date(retryAt).toISOString() };
    case 'idle':
    case 'stopped':
    case 'stopping':
      return { state: 'stopped', startMode };
    default:
      return { state: 'starting', step: STARTING_STEPS[status.state] ?? status.state };
  }
}

/** The dashboard's runtime row from a detection. */
export function forgejoRuntimeRow(detection: RuntimeDetection): ForgeHostRuntimeStatus {
  const selected = detection.probes.find((p) => p.kind === detection.selected);
  if (detection.selected && selected) return { state: 'detected', kind: detection.selected, version: selected.version };
  const reasons = detection.probes.map((p) => p.reason).filter(Boolean);
  return { state: 'missing', reason: reasons.join(' ') || 'No container runtime was found.' };
}

export function createForgejoLifecycle(options: ForgejoLifecycleOptions): ForgejoLifecycle {
  const { supervisor, settings } = options;
  const detect = options.detect ?? detectForgeRuntime;
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? ((fn, ms) => {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return t;
  });
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));
  const backoff = options.backoffMs ?? DEFAULT_BACKOFF_MS;
  const windowMs = options.budgetWindowMs ?? 10 * 60_000;
  const healthEveryMs = options.healthEveryMs ?? 30_000;
  const log = options.log ?? (() => undefined);

  let restarts: number[] = [];
  let retryTimer: unknown = null;
  let retryAt: number | null = null;
  let healthTimer: unknown = null;
  let strikes = 0;
  let quitting = false;
  /** Bumped by every dashboard Stop: a health probe that began before it must not schedule a restart after it. */
  let epoch = 0;
  /** Why the pending restart is pending, shown on the row while the supervisor reads `stopped`. */
  let retryReason: string | null = null;
  /** The pending restart may replace a container that is running but not answering (false: one this app did not start). */
  let retryReplace = true;
  let detection: { at: number; value: RuntimeDetection } | null = null;

  const cancelRetry = (): void => {
    if (retryTimer !== null) clearTimer(retryTimer);
    retryTimer = null;
    retryAt = null;
    retryReason = null;
  };
  const cancelHealth = (): void => {
    if (healthTimer !== null) clearTimer(healthTimer);
    healthTimer = null;
    strikes = 0;
  };

  /** Schedule the next restart if the budget allows; false when it is spent. */
  function scheduleRestart(reason: string, replace = true): boolean {
    if (quitting) return false;
    // One pending restart at a time; a second failure while it waits spends no more of the budget.
    if (retryTimer !== null) return true;
    const t = now();
    restarts = restarts.filter((at) => t - at < windowMs);
    const delay = backoff[restarts.length];
    if (delay === undefined) {
      log(`forge-host: restart budget spent (${backoff.length} in ${Math.round(windowMs / 60_000)} min); ${reason}`);
      return false;
    }
    restarts.push(t);
    retryAt = t + delay;
    retryReason = reason;
    retryReplace = replace;
    log(`forge-host: restarting in ${Math.round(delay / 1000)} s (${restarts.length}/${backoff.length}); ${reason}`);
    retryTimer = setTimer(() => {
      const replaceNow = retryReplace;
      retryTimer = null;
      retryAt = null;
      retryReason = null;
      void attempt(replaceNow);
    }, delay);
    return true;
  }

  function watchHealth(): void {
    cancelHealth();
    const tick = (): void => {
      healthTimer = setTimer(() => void probe(), healthEveryMs);
    };
    const probe = async (): Promise<void> => {
      healthTimer = null;
      const started = epoch;
      if (quitting || supervisor.status().state !== 'running') return;
      if (await supervisor.checkHealth()) {
        strikes = 0;
        tick();
        return;
      }
      strikes += 1;
      if (strikes < UNHEALTHY_STRIKES) {
        tick();
        return;
      }
      strikes = 0;
      if (quitting || epoch !== started) return;
      // An owned forge that stopped answering is stopped first so the restart gets a clean container. An adopted
      // one belongs to the other app: it is released and later re-adopted, never replaced (that app restarts it).
      const owned = supervisor.status().owned;
      if (owned) await supervisor.stop();
      else await supervisor.release();
      if (quitting || epoch !== started) return;
      scheduleRestart('the forge stopped answering /api/healthz', owned);
    };
    tick();
  }

  async function attempt(replace = true): Promise<GitOpResult> {
    if (quitting) return failure('quitting');
    const started = epoch;
    const result = await supervisor.start({ replace });
    if (result.ok) {
      watchHealth();
      return result;
    }
    // Only a `failed` start is worth retrying; no runtime or a locked vault waits for the user.
    if (supervisor.status().state === 'failed' && !quitting && epoch === started)
      scheduleRestart(supervisor.status().message ?? 'start failed', replace);
    return result;
  }

  return {
    async launch() {
      try {
        const { startMode } = await settings.load();
        if (startMode !== 'manual') await attempt();
      } catch (error) {
        log(`forge-host: launch failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
    async start() {
      cancelRetry();
      restarts = [];
      return attempt();
    },
    async stop() {
      epoch += 1;
      cancelRetry();
      cancelHealth();
      return supervisor.stop();
    },
    async quit() {
      quitting = true;
      cancelRetry();
      cancelHealth();
      const { startMode } = await settings.load().catch(() => ({ startMode: 'while-open' as const }));
      // Serialised behind a start in flight: `always` (or a forge another app started) is left for the next launch
      // or that app to adopt; an owned one otherwise stops.
      return supervisor.quit(startMode !== 'always');
    },
    async rows() {
      const { startMode } = await settings.load();
      const status = supervisor.status();
      let runtime = status.runtime;
      if (runtime === null) {
        if (detection === null || now() - detection.at > DETECTION_TTL_MS) detection = { at: now(), value: await detect(options.exec) };
        runtime = detection.value;
      }
      // A pending restart is the row's news, whatever the supervisor reads meanwhile (a health restart stops first).
      const forge =
        retryAt !== null && status.state !== 'running'
          ? { state: 'error' as const, message: status.message ?? retryReason ?? 'The forge failed.', retryAt: new Date(retryAt).toISOString() }
          : forgejoForgeRow(status, startMode, retryAt);
      return { runtime: forgejoRuntimeRow(runtime), forge };
    },
    settings: () => settings.load(),
    saveSettings: (next) => settings.save(next),
    url: () => {
      const status = supervisor.status();
      return status.state === 'running' ? status.url : null;
    },
  };
}
