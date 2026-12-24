import { AD_EVERY_ACTIVE_MINUTES_MIN, type AdCadence, type AdCreative } from './remote-config';

/**
 * Phase 157 Theme E — Pure house-ad interstitial scheduler.
 *
 * No timers, no Electron, no I/O: `packages/runtime/src/ads/ad-cadence-service.ts`
 * tracks active minutes and calls `nextAdDue` / `pickCreative` from main.
 */

export interface AdScheduleState {
  activeMinutesSinceLast: number;
  shownToday: number;
  /** Local calendar day key (`YYYY-MM-DD`). */
  dayKey: string;
  /** Epoch ms when the user's first session started. */
  firstSessionStartedAt: number;
}

/** Formats `now` as `YYYY-MM-DD` in the machine's local timezone. */
export function localDayKey(now: Date | number = Date.now()): string {
  const d = now instanceof Date ? now : new Date(now);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns `true` when a house-ad interstitial should be shown now given the
 * persisted cadence state and remote `AdCadence` config.
 */
export function nextAdDue(state: AdScheduleState, cadence: AdCadence, now: number = Date.now()): boolean {
  if (!cadence.enabled) return false;
  if (cadence.creatives.length === 0) return false;
  if (cadence.maxPerDay <= 0) return false;

  if (cadence.graceFirstSessionMinutes > 0) {
    const graceMs = cadence.graceFirstSessionMinutes * 60_000;
    if (now - state.firstSessionStartedAt < graceMs) return false;
  }

  const today = localDayKey(now);
  const effectiveShownToday = state.dayKey === today ? state.shownToday : 0;
  if (effectiveShownToday >= cadence.maxPerDay) return false;

  // Floored here too, so a cadence that skipped AdCadenceSchema can never show ads more often.
  return state.activeMinutesSinceLast >= Math.max(AD_EVERY_ACTIVE_MINUTES_MIN, cadence.everyActiveMinutes);
}

/**
 * Selects a creative from `creatives` weighted by `weight` (1–100).
 * Returns `null` when `creatives` is empty.
 */
export function pickCreative(
  creatives: readonly AdCreative[],
  rng: () => number = Math.random,
): AdCreative | null {
  if (creatives.length === 0) return null;
  let totalWeight = 0;
  for (const creative of creatives) {
    totalWeight += creative.weight;
  }
  if (totalWeight <= 0) return creatives[0] ?? null;

  const clamped = Math.max(0, Math.min(0.999999999999, rng()));
  const target = clamped * totalWeight;
  let cumulative = 0;
  for (const creative of creatives) {
    cumulative += creative.weight;
    if (target < cumulative) return creative;
  }
  return creatives[creatives.length - 1] ?? null;
}
