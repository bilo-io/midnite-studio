import { describe, expect, it } from 'vitest';

import { FEATURE_FLAG_IDS } from './feature-flags';
import { MODULE_IDS } from './modules';
import {
  AD_EVERY_ACTIVE_MINUTES_MIN,
  BannerSchema,
  DEFAULT_REMOTE_CONFIG,
  defaultRemoteConfig,
  parseRemoteConfig,
  selectBanner,
  UPGRADE_BENEFITS,
  type Banner,
} from './remote-config';
import { MIDNITE_SERVER_ORIGIN } from './server-origin';
import { appendDismissedBanner, BANNERS_DISMISSED_CAP, defaultSuitePrefs } from './suite-prefs';

function makeBanner(overrides: Partial<Banner> = {}): Banner {
  return {
    id: 'launch-week',
    preset: 'announcement',
    title: 'Midnyte Studio 1.0',
    body: 'Now with remote config.',
    cta: { label: 'Learn more', href: 'https://account.midnyte.studio/changelog' },
    imageUrl: `${MIDNITE_SERVER_ORIGIN}/banners/launch.png`,
    startsAt: '2026-12-10T00:00:00.000Z',
    endsAt: '2026-12-20T00:00:00.000Z',
    audience: { tiers: [], anonymous: true, apps: ['launcher', 'studio'] },
    priority: 10,
    dismissible: true,
    ...overrides,
  };
}

describe('remote-config', () => {
  it('parses DEFAULT_REMOTE_CONFIG and includes every module, feature flag, and auth.required', () => {
    expect(parseRemoteConfig(DEFAULT_REMOTE_CONFIG)).toEqual(DEFAULT_REMOTE_CONFIG);
    for (const id of MODULE_IDS) {
      expect(DEFAULT_REMOTE_CONFIG.flags[`module:${id}`]).toEqual({ enabled: true, minTier: 'free' });
    }
    for (const id of FEATURE_FLAG_IDS) {
      expect(DEFAULT_REMOTE_CONFIG.flags[`feature:${id}`]).toEqual({
        enabled: true,
        minTier: id === 'councils.pro' ? 'pro' : 'free',
      });
    }
    expect(DEFAULT_REMOTE_CONFIG.flags['auth.required']).toEqual({ enabled: false, minTier: 'free' });
    expect(DEFAULT_REMOTE_CONFIG.ads.enabled).toBe(false);
    expect(DEFAULT_REMOTE_CONFIG.banners).toEqual([]);
  });

  it('seeds app:<id> flags when appIds are provided', () => {
    const cfg = defaultRemoteConfig({ appIds: ['agents', 'media'] });
    expect(cfg.flags['app:agents']).toEqual({ enabled: true, minTier: 'free' });
    expect(cfg.flags['app:media']).toEqual({ enabled: true, minTier: 'free' });
    expect(parseRemoteConfig(cfg)).toEqual(cfg);
  });

  it('rejects an unknown flag key shape', () => {
    const invalid = {
      ...DEFAULT_REMOTE_CONFIG,
      flags: {
        ...DEFAULT_REMOTE_CONFIG.flags,
        'bogus:key': { enabled: true, minTier: 'free' },
      },
    };
    expect(parseRemoteConfig(invalid)).toBeNull();
  });

  it('rejects schemaVersion 2', () => {
    const invalid = {
      ...DEFAULT_REMOTE_CONFIG,
      schemaVersion: 2,
    };
    expect(parseRemoteConfig(invalid)).toBeNull();
  });

  it('returns null for non-object or malformed payloads', () => {
    expect(parseRemoteConfig(null)).toBeNull();
    expect(parseRemoteConfig('not-json')).toBeNull();
    expect(parseRemoteConfig({})).toBeNull();
  });

  it('validates AdCadence bounds and server-origin creative imageUrl', () => {
    const valid = {
      ...DEFAULT_REMOTE_CONFIG,
      ads: {
        enabled: true,
        everyActiveMinutes: 15,
        maxPerDay: 5,
        skipAfterSeconds: 5,
        graceFirstSessionMinutes: 10,
        audience: { anonymous: true },
        creatives: [
          {
            id: 'pro-launch',
            title: 'Go Pro',
            body: 'Unlock everything.',
            imageUrl: 'https://account.midnyte.studio/ads/pro.png',
            cta: { label: 'Upgrade', href: 'midnite-studio://upgrade' },
            weight: 50,
          },
          {
            id: 'pro-rel',
            title: 'Go Pro',
            body: 'Unlock everything.',
            imageUrl: '/ads/pro.png',
            cta: { label: 'Upgrade', href: 'midnite-studio://upgrade' },
            weight: 25,
          },
        ],
      },
    };
    expect(parseRemoteConfig(valid)).toEqual(valid);

    const thirdPartyImg = {
      ...valid,
      ads: {
        ...valid.ads,
        creatives: [{ ...valid.ads.creatives[0], imageUrl: 'https://evil.example/ad.png' }],
      },
    };
    expect(parseRemoteConfig(thirdPartyImg)).toBeNull();

    const protocolRelativeImg = {
      ...valid,
      ads: {
        ...valid.ads,
        creatives: [{ ...valid.ads.creatives[0], imageUrl: '//evil.example/ad.png' }],
      },
    };
    expect(parseRemoteConfig(protocolRelativeImg)).toBeNull();

    const outOfRange = {
      ...valid,
      ads: { ...valid.ads, everyActiveMinutes: 4 },
    };
    expect(parseRemoteConfig(outOfRange)).toBeNull();

    const atFloor = { ...valid, ads: { ...valid.ads, everyActiveMinutes: AD_EVERY_ACTIVE_MINUTES_MIN } };
    expect(parseRemoteConfig(atFloor)?.ads.everyActiveMinutes).toBe(5);
  });
});

describe('BannerSchema', () => {
  it('accepts a valid banner with https:// or midnite-studio:// CTA and same-origin imageUrl', () => {
    expect(BannerSchema.safeParse(makeBanner()).success).toBe(true);
    expect(
      BannerSchema.safeParse(
        makeBanner({
          preset: 'promo',
          cta: { label: 'Open Sessions', href: 'midnite-studio://view?id=sessions' },
          imageUrl: null,
        }),
      ).success,
    ).toBe(true);
  });

  it('rejects endsAt <= startsAt', () => {
    expect(
      BannerSchema.safeParse(
        makeBanner({ startsAt: '2026-12-15T00:00:00.000Z', endsAt: '2026-12-15T00:00:00.000Z' }),
      ).success,
    ).toBe(false);
    expect(
      BannerSchema.safeParse(
        makeBanner({ startsAt: '2026-12-16T00:00:00.000Z', endsAt: '2026-12-15T00:00:00.000Z' }),
      ).success,
    ).toBe(false);
  });

  it('rejects javascript:, http:, and data: CTA hrefs', () => {
    for (const href of ['javascript:alert(1)', 'http://example.com', 'data:text/html,hi', 'not-a-url']) {
      expect(BannerSchema.safeParse(makeBanner({ cta: { label: 'Click', href } })).success).toBe(false);
    }
  });

  it('rejects off-origin imageUrl', () => {
    for (const imageUrl of [
      'https://evil.example.com/a.png',
      'http://account.midnyte.studio/a.png',
      'data:image/png;base64,abc',
    ]) {
      expect(BannerSchema.safeParse(makeBanner({ imageUrl })).success).toBe(false);
    }
  });

  it('enforces title, body, and cta.label max lengths', () => {
    expect(BannerSchema.safeParse(makeBanner({ title: 'x'.repeat(61) })).success).toBe(false);
    expect(BannerSchema.safeParse(makeBanner({ body: 'x'.repeat(141) })).success).toBe(false);
    expect(
      BannerSchema.safeParse(makeBanner({ cta: { label: 'x'.repeat(25), href: 'https://midnyte.studio' } })).success,
    ).toBe(false);
  });
});

describe('selectBanner', () => {
  const now = '2026-12-15T12:00:00.000Z';
  const freeSignedIn = { planId: 'free' as const, anonymous: false };
  const proSignedIn = { planId: 'pro' as const, anonymous: false };
  const anon = { planId: 'free' as const, anonymous: true };

  it('returns null when there are no banners', () => {
    expect(selectBanner([], { now, app: 'studio', entitlements: freeSignedIn, dismissedIds: [] })).toBeNull();
  });

  it.each([
    {
      name: 'filters out future banners (startsAt > now)',
      banner: makeBanner({ startsAt: '2026-12-16T00:00:00.000Z' }),
      ctx: { now, app: 'studio' as const, entitlements: freeSignedIn, dismissedIds: [] },
      expected: null,
    },
    {
      name: 'filters out expired banners (now >= endsAt)',
      banner: makeBanner({ endsAt: '2026-12-15T12:00:00.000Z' }),
      ctx: { now, app: 'studio' as const, entitlements: freeSignedIn, dismissedIds: [] },
      expected: null,
    },
    {
      name: 'filters out dismissed banners',
      banner: makeBanner({ id: 'seen' }),
      ctx: { now, app: 'studio' as const, entitlements: freeSignedIn, dismissedIds: ['seen'] },
      expected: null,
    },
    {
      name: 'filters out banners for other apps',
      banner: makeBanner({ audience: { tiers: [], anonymous: true, apps: ['launcher'] } }),
      ctx: { now, app: 'studio' as const, entitlements: freeSignedIn, dismissedIds: [] },
      expected: null,
    },
    {
      name: 'filters out anonymous users when anonymous=false',
      banner: makeBanner({ audience: { tiers: [], anonymous: false, apps: ['studio'] } }),
      ctx: { now, app: 'studio' as const, entitlements: anon, dismissedIds: [] },
      expected: null,
    },
    {
      name: 'filters out non-matching tiers',
      banner: makeBanner({ audience: { tiers: ['pro', 'team'], anonymous: false, apps: ['studio'] } }),
      ctx: { now, app: 'studio' as const, entitlements: freeSignedIn, dismissedIds: [] },
      expected: null,
    },
    {
      name: 'matches when tier, app, anonymous, and range match',
      banner: makeBanner({ id: 'pro-hit', audience: { tiers: ['pro'], anonymous: false, apps: ['studio'] } }),
      ctx: { now, app: 'studio' as const, entitlements: proSignedIn, dismissedIds: [] },
      expected: 'pro-hit',
    },
  ])('$name', ({ banner, ctx, expected }) => {
    const picked = selectBanner([banner], ctx);
    expect(picked?.id ?? null).toBe(expected);
  });

  it('picks highest priority, breaking ties by startsAt descending', () => {
    const low = makeBanner({ id: 'low', priority: 1, startsAt: '2026-12-14T00:00:00.000Z' });
    const highOld = makeBanner({ id: 'high-old', priority: 10, startsAt: '2026-12-11T00:00:00.000Z' });
    const highNew = makeBanner({ id: 'high-new', priority: 10, startsAt: '2026-12-13T00:00:00.000Z' });
    const picked = selectBanner([low, highOld, highNew], {
      now,
      app: 'launcher',
      entitlements: anon,
      dismissedIds: [],
    });
    expect(picked?.id).toBe('high-new');
  });
});

describe('suite-prefs banners', () => {
  it('defaults banners.dismissed to [] and caps appendDismissedBanner at 200 newest', () => {
    expect(defaultSuitePrefs().banners).toEqual({ dismissed: [] });
    const initial = Array.from({ length: BANNERS_DISMISSED_CAP }, (_, i) => `b-${i}`);
    const next = appendDismissedBanner(initial, 'b-new');
    expect(next).toHaveLength(BANNERS_DISMISSED_CAP);
    expect(next[0]).toBe('b-1');
    expect(next.at(-1)).toBe('b-new');
    expect(appendDismissedBanner(['a', 'b'], 'a')).toEqual(['b', 'a']);
  });
});

describe('UPGRADE_BENEFITS', () => {
  it('defines up to 3 upgrade benefits for pro and team tiers', () => {
    expect(UPGRADE_BENEFITS.free).toEqual([]);
    expect(UPGRADE_BENEFITS.pro.length).toBeGreaterThan(0);
    expect(UPGRADE_BENEFITS.pro.length).toBeLessThanOrEqual(3);
    expect(UPGRADE_BENEFITS.team.length).toBeGreaterThan(0);
    expect(UPGRADE_BENEFITS.team.length).toBeLessThanOrEqual(3);
  });
});
