import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdCadence, AdsShowPayload, Entitlements } from '@midnite/studio-shared';

import { AD_STATE_FILE, createAdCadenceService } from './ad-cadence-service';

const makeEntitlements = (overrides: Partial<Entitlements> = {}): Entitlements => ({
  planId: 'free',
  status: 'active',
  anonymous: false,
  features: [],
  fetchedAt: '2026-12-15T00:00:00.000Z',
  validUntil: '2026-12-22T00:00:00.000Z',
  ...overrides,
});

const makeCadence = (overrides: Partial<AdCadence> = {}): AdCadence => ({
  enabled: true,
  everyActiveMinutes: 5,
  maxPerDay: 2,
  skipAfterSeconds: 5,
  graceFirstSessionMinutes: 10,
  audience: { anonymous: true },
  creatives: [
    {
      id: 'pro-1',
      title: 'Go Pro',
      body: 'Unlock everything.',
      imageUrl: '/ads/pro.png',
      cta: { label: 'Upgrade', href: 'midnite-studio://upgrade' },
      weight: 100,
    },
  ],
  ...overrides,
});

describe('createAdCadenceService', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ad-cadence-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('never fires for pro or team users', async () => {
    let clock = new Date(2026, 11, 15, 10, 0, 0).getTime();
    let entitlements = makeEntitlements({ planId: 'pro' });
    const shown: AdsShowPayload[] = [];
    const service = createAdCadenceService({
      dataDir: dir,
      getCadence: () => makeCadence({ graceFirstSessionMinutes: 0 }),
      getEntitlements: () => entitlements,
      isWindowFocused: () => true,
      onShow: (p) => shown.push(p),
      now: () => clock,
    });

    await service.start();
    for (let i = 0; i < 6; i += 1) {
      clock += 60_000;
      service.recordActivity('window');
      expect(await service.tick()).toBe(false);
    }

    entitlements = makeEntitlements({ planId: 'team' });
    clock += 60_000;
    service.recordActivity('window');
    expect(await service.tick()).toBe(false);
    expect(shown).toHaveLength(0);
    service.stop();
  });

  it('never fires for anonymous users when audience.anonymous is false', async () => {
    let clock = new Date(2026, 11, 15, 10, 0, 0).getTime();
    const shown: AdsShowPayload[] = [];
    const service = createAdCadenceService({
      dataDir: dir,
      getCadence: () => makeCadence({ graceFirstSessionMinutes: 0, audience: { anonymous: false } }),
      getEntitlements: () => makeEntitlements({ planId: 'free', anonymous: true }),
      isWindowFocused: () => true,
      onShow: (p) => shown.push(p),
      now: () => clock,
    });

    await service.start();
    for (let i = 0; i < 6; i += 1) {
      clock += 60_000;
      service.recordActivity('window');
      expect(await service.tick()).toBe(false);
    }
    expect(shown).toHaveLength(0);
    service.stop();
  });

  it('respects the first-session grace window, then fires and persists ad-state.json', async () => {
    let clock = new Date(2026, 11, 15, 10, 0, 0).getTime();
    const shown: AdsShowPayload[] = [];
    const service = createAdCadenceService({
      dataDir: dir,
      getCadence: () => makeCadence({ everyActiveMinutes: 5, graceFirstSessionMinutes: 10 }),
      getEntitlements: () => makeEntitlements({ planId: 'free' }),
      isWindowFocused: () => true,
      onShow: (p) => shown.push(p),
      now: () => clock,
    });

    await service.start();

    // Minutes 1..9: still inside 10-minute grace window.
    for (let i = 0; i < 9; i += 1) {
      clock += 60_000;
      service.recordActivity('window');
      expect(await service.tick()).toBe(false);
    }
    expect(shown).toHaveLength(0);

    // Minute 10: grace window has elapsed and activeMinutesSinceLast >= 5.
    clock += 60_000;
    service.recordActivity('window');
    expect(await service.tick()).toBe(true);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.creative.id).toBe('pro-1');
    expect(shown[0]?.skipAfterSeconds).toBe(5);

    const disk = JSON.parse(await readFile(join(dir, AD_STATE_FILE), 'utf8'));
    expect(disk).toMatchObject({
      shownToday: 1,
      activeMinutesSinceLast: 0,
    });
    service.stop();
  });

  it('enforces the daily cap and does not fire while a gate is open or terminal/agent input is recent', async () => {
    let clock = new Date(2026, 11, 15, 10, 0, 0).getTime();
    const shown: AdsShowPayload[] = [];
    const service = createAdCadenceService({
      dataDir: dir,
      getCadence: () => makeCadence({ everyActiveMinutes: 5, maxPerDay: 1, graceFirstSessionMinutes: 0 }),
      getEntitlements: () => makeEntitlements({ planId: 'free' }),
      isWindowFocused: () => true,
      onShow: (p) => shown.push(p),
      now: () => clock,
    });

    await service.start();
    service.setGateOpen(true);

    for (let i = 0; i < 5; i += 1) {
      clock += 60_000;
      service.recordActivity('window');
      expect(await service.tick()).toBe(false);
    }
    expect(shown).toHaveLength(0);

    // Gate closes, but terminal keystroke happened 2s ago -> still suppressed.
    service.setGateOpen(false);
    clock += 58_000;
    service.recordActivity('terminal');
    clock += 2_000;
    expect(await service.tick()).toBe(false);
    expect(shown).toHaveLength(0);

    // 11s after terminal keystroke, window activity still within 60s -> fires.
    clock += 9_000;
    expect(await service.tick()).toBe(true);
    expect(shown).toHaveLength(1);
    service.dismissed('pro-1');

    // Second ad on the same day is blocked by maxPerDay: 1.
    for (let i = 0; i < 6; i += 1) {
      clock += 60_000;
      service.recordActivity('window');
      expect(await service.tick()).toBe(false);
    }
    expect(shown).toHaveLength(1);
    service.stop();
  });

  it('rolls over shownToday at local midnight when loading persisted state', async () => {
    const yesterday = new Date(2026, 11, 14, 23, 50, 0).getTime();
    await writeFile(
      join(dir, AD_STATE_FILE),
      JSON.stringify({
        shownToday: 2,
        dayKey: '2026-12-14',
        activeMinutesSinceLast: 5,
        firstSessionStartedAt: yesterday - 60 * 60_000,
      }),
      'utf8',
    );

    const clock = new Date(2026, 11, 15, 0, 5, 0).getTime();
    const shown: AdsShowPayload[] = [];
    const service = createAdCadenceService({
      dataDir: dir,
      getCadence: () => makeCadence({ everyActiveMinutes: 5, maxPerDay: 2, graceFirstSessionMinutes: 0 }),
      getEntitlements: () => makeEntitlements({ planId: 'free' }),
      isWindowFocused: () => true,
      onShow: (p) => shown.push(p),
      now: () => clock,
    });

    await service.start();
    expect(service.state().shownToday).toBe(0);
    service.recordActivity('window');
    expect(await service.tick()).toBe(true);
    expect(shown).toHaveLength(1);
    service.stop();
  });
});
