import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import {
  localDayKey,
  nextAdDue,
  type AdCadence,
  type AdScheduleState,
  type AdsActivityKind,
  type AdsShowPayload,
  type Entitlements,
} from '@midnite/studio-shared';

import { houseAdProvider, type AdProvider } from './provider';

/**
 * Phase 157 Theme E — Main-process house-ad cadence service.
 *
 * Counts active minutes (window focused + input within the last 60 s), persists
 * `{ shownToday, dayKey, activeMinutesSinceLast, firstSessionStartedAt }` to
 * `<dataDir>/ad-state.json`, and pushes `ads:show { creative, skipAfterSeconds }`
 * when due for eligible free/anonymous users.
 */

export const AD_STATE_FILE = 'ad-state.json';
export const AD_TICK_INTERVAL_MS = 60_000;
export const AD_INPUT_WINDOW_MS = 60_000;
export const AD_TERMINAL_OR_AGENT_QUIET_MS = 10_000;

const PersistedAdStateSchema = z.object({
  shownToday: z.number().int().nonnegative(),
  dayKey: z.string().min(1),
  activeMinutesSinceLast: z.number().int().nonnegative(),
  firstSessionStartedAt: z.number().nonnegative().optional(),
});

export interface AdCadenceServiceDeps {
  dataDir: string;
  getCadence: () => AdCadence;
  getEntitlements: () => Entitlements | Promise<Entitlements>;
  isWindowFocused: () => boolean;
  provider?: AdProvider;
  onShow: (payload: AdsShowPayload) => void;
  now?: () => number;
  rng?: () => number;
  log?: (message: string, detail?: unknown) => void;
}

export interface AdCadenceService {
  start(): Promise<void>;
  stop(): void;
  recordActivity(kind: AdsActivityKind): void;
  setGateOpen(open: boolean): void;
  dismissed(creativeId?: string): void;
  tick(): Promise<boolean>;
  state(): AdScheduleState;
}

export function createAdCadenceService(deps: AdCadenceServiceDeps): AdCadenceService {
  const now = deps.now ?? Date.now;
  const provider = deps.provider ?? houseAdProvider(deps.getCadence);
  const statePath = join(deps.dataDir, AD_STATE_FILE);

  let currentState: AdScheduleState = {
    shownToday: 0,
    dayKey: localDayKey(now()),
    activeMinutesSinceLast: 0,
    firstSessionStartedAt: now(),
  };

  let lastInputAt: number | null = null;
  let lastTerminalOrAgentInputAt: number | null = null;
  let gateOpen = false;
  let interstitialOpen = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let started = false;

  async function persist(): Promise<void> {
    try {
      await mkdir(deps.dataDir, { recursive: true, mode: 0o700 });
      await writeFile(statePath, `${JSON.stringify(currentState, null, 2)}\n`, {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch (err) {
      deps.log?.('ad-cadence: failed to persist ad-state.json', err);
    }
  }

  async function loadFromDisk(): Promise<void> {
    const t = now();
    const today = localDayKey(t);
    try {
      const raw = await readFile(statePath, 'utf8');
      const parsed = PersistedAdStateSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        const sameDay = parsed.data.dayKey === today;
        currentState = {
          shownToday: sameDay ? parsed.data.shownToday : 0,
          dayKey: today,
          activeMinutesSinceLast: parsed.data.activeMinutesSinceLast,
          firstSessionStartedAt: parsed.data.firstSessionStartedAt ?? t,
        };
        return;
      }
    } catch {
      // Missing or unreadable file — start fresh and persist initial state.
    }
    currentState = {
      shownToday: 0,
      dayKey: today,
      activeMinutesSinceLast: 0,
      firstSessionStartedAt: t,
    };
    await persist();
  }

  async function tick(): Promise<boolean> {
    const t = now();
    const today = localDayKey(t);
    let dirty = false;

    if (currentState.dayKey !== today) {
      currentState = {
        ...currentState,
        dayKey: today,
        shownToday: 0,
      };
      dirty = true;
    }

    const hadRecentInput = lastInputAt !== null && t - lastInputAt <= AD_INPUT_WINDOW_MS;
    if (deps.isWindowFocused() && hadRecentInput) {
      currentState = {
        ...currentState,
        activeMinutesSinceLast: currentState.activeMinutesSinceLast + 1,
      };
      dirty = true;
    }

    const entitlements = await deps.getEntitlements();
    const cadence = deps.getCadence();

    const eligibleUser =
      entitlements.planId === 'free' && (!entitlements.anonymous || cadence.audience.anonymous);
    const terminalOrAgentBusy =
      lastTerminalOrAgentInputAt !== null &&
      t - lastTerminalOrAgentInputAt <= AD_TERMINAL_OR_AGENT_QUIET_MS;

    if (
      !eligibleUser ||
      gateOpen ||
      interstitialOpen ||
      terminalOrAgentBusy ||
      !nextAdDue(currentState, cadence, t)
    ) {
      if (dirty) await persist();
      return false;
    }

    const creative = await provider.next({ entitlements, now: t, rng: deps.rng });
    if (!creative) {
      if (dirty) await persist();
      return false;
    }

    currentState = {
      ...currentState,
      shownToday: currentState.shownToday + 1,
      activeMinutesSinceLast: 0,
    };
    interstitialOpen = true;
    await persist();

    deps.onShow({
      creative,
      skipAfterSeconds: cadence.skipAfterSeconds,
    });
    return true;
  }

  return {
    async start() {
      if (started) return;
      started = true;
      await loadFromDisk();
      timer = setInterval(() => {
        void tick();
      }, AD_TICK_INTERVAL_MS);
      timer.unref?.();
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      started = false;
    },
    recordActivity(kind) {
      const t = now();
      lastInputAt = t;
      if (kind === 'terminal' || kind === 'agent') {
        lastTerminalOrAgentInputAt = t;
      }
    },
    setGateOpen(open) {
      gateOpen = open;
    },
    dismissed() {
      interstitialOpen = false;
    },
    tick,
    state: () => ({ ...currentState }),
  };
}
