import { describe, expect, it } from 'vitest';

import { localDayKey, nextAdDue, pickCreative, type AdScheduleState } from './ad-schedule';
import type { AdCadence, AdCreative } from './remote-config';

const creative = (id: string, weight = 50): AdCreative => ({
  id,
  title: `Title ${id}`,
  body: `Body ${id}`,
  imageUrl: `/ads/${id}.png`,
  cta: { label: 'Upgrade', href: 'midnite-studio://upgrade' },
  weight,
});

const baseCadence = (overrides: Partial<AdCadence> = {}): AdCadence => ({
  enabled: true,
  everyActiveMinutes: 30,
  maxPerDay: 3,
  skipAfterSeconds: 5,
  graceFirstSessionMinutes: 15,
  audience: { anonymous: true },
  creatives: [creative('c1')],
  ...overrides,
});

const localTime = (year: number, month: number, day: number, hour: number, minute = 0) =>
  new Date(year, month - 1, day, hour, minute, 0, 0).getTime();

describe('nextAdDue', () => {
  const now = localTime(2026, 12, 15, 14, 0);
  const today = localDayKey(now);
  const pastGrace = now - 20 * 60_000;

  const cases: ReadonlyArray<{
    name: string;
    state: AdScheduleState;
    cadence: AdCadence;
    at?: number;
    expected: boolean;
  }> = [
    {
      name: 'false when ads are disabled',
      state: { activeMinutesSinceLast: 60, shownToday: 0, dayKey: today, firstSessionStartedAt: pastGrace },
      cadence: baseCadence({ enabled: false }),
      expected: false,
    },
    {
      name: 'false when creatives list is empty',
      state: { activeMinutesSinceLast: 60, shownToday: 0, dayKey: today, firstSessionStartedAt: pastGrace },
      cadence: baseCadence({ creatives: [] }),
      expected: false,
    },
    {
      name: 'false when maxPerDay is 0',
      state: { activeMinutesSinceLast: 60, shownToday: 0, dayKey: today, firstSessionStartedAt: pastGrace },
      cadence: baseCadence({ maxPerDay: 0 }),
      expected: false,
    },
    {
      name: 'false during first-session grace window',
      state: {
        activeMinutesSinceLast: 30,
        shownToday: 0,
        dayKey: today,
        firstSessionStartedAt: now - 10 * 60_000,
      },
      cadence: baseCadence({ graceFirstSessionMinutes: 15 }),
      expected: false,
    },
    {
      name: 'true right after first-session grace window elapses',
      state: {
        activeMinutesSinceLast: 30,
        shownToday: 0,
        dayKey: today,
        firstSessionStartedAt: now - 15 * 60_000,
      },
      cadence: baseCadence({ graceFirstSessionMinutes: 15 }),
      expected: true,
    },
    {
      name: 'false when activeMinutesSinceLast is below everyActiveMinutes',
      state: { activeMinutesSinceLast: 29, shownToday: 0, dayKey: today, firstSessionStartedAt: pastGrace },
      cadence: baseCadence({ everyActiveMinutes: 30 }),
      expected: false,
    },
    {
      name: 'true when activeMinutesSinceLast reaches everyActiveMinutes',
      state: { activeMinutesSinceLast: 30, shownToday: 2, dayKey: today, firstSessionStartedAt: pastGrace },
      cadence: baseCadence({ everyActiveMinutes: 30, maxPerDay: 3 }),
      expected: true,
    },
    {
      name: 'floors everyActiveMinutes at 5 when a cadence bypassed the schema',
      state: { activeMinutesSinceLast: 4, shownToday: 0, dayKey: today, firstSessionStartedAt: pastGrace },
      cadence: baseCadence({ everyActiveMinutes: 2 }),
      expected: false,
    },
    {
      name: 'true at the 5-minute floor',
      state: { activeMinutesSinceLast: 5, shownToday: 0, dayKey: today, firstSessionStartedAt: pastGrace },
      cadence: baseCadence({ everyActiveMinutes: 2 }),
      expected: true,
    },
    {
      name: 'false when daily cap is reached on the same local day',
      state: { activeMinutesSinceLast: 30, shownToday: 3, dayKey: today, firstSessionStartedAt: pastGrace },
      cadence: baseCadence({ maxPerDay: 3 }),
      expected: false,
    },
    {
      name: 'false at 23:59:59 on the same local day when cap is reached',
      state: {
        activeMinutesSinceLast: 30,
        shownToday: 3,
        dayKey: localDayKey(localTime(2026, 12, 15, 23, 59)),
        firstSessionStartedAt: pastGrace,
      },
      cadence: baseCadence({ maxPerDay: 3 }),
      at: localTime(2026, 12, 15, 23, 59) + 59_000,
      expected: false,
    },
    {
      name: 'true at 00:00:00 local midnight rollover even when previous day hit cap',
      state: {
        activeMinutesSinceLast: 30,
        shownToday: 3,
        dayKey: localDayKey(localTime(2026, 12, 15, 23, 59)),
        firstSessionStartedAt: pastGrace,
      },
      cadence: baseCadence({ maxPerDay: 3 }),
      at: localTime(2026, 12, 16, 0, 0),
      expected: true,
    },
  ];

  it.each(cases)('$name', ({ state, cadence, at, expected }) => {
    expect(nextAdDue(state, cadence, at ?? now)).toBe(expected);
  });
});

describe('pickCreative', () => {
  it('returns null for an empty list', () => {
    expect(pickCreative([])).toBeNull();
  });

  it('selects creatives according to their weights', () => {
    const a = creative('a', 10);
    const b = creative('b', 30);
    const c = creative('c', 60);
    const list = [a, b, c];

    expect(pickCreative(list, () => 0)).toEqual(a);
    expect(pickCreative(list, () => 0.09)).toEqual(a);
    expect(pickCreative(list, () => 0.1)).toEqual(b);
    expect(pickCreative(list, () => 0.39)).toEqual(b);
    expect(pickCreative(list, () => 0.4)).toEqual(c);
    expect(pickCreative(list, () => 0.999)).toEqual(c);
  });
});
