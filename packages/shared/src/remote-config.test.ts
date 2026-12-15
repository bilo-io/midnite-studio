import { describe, expect, it } from 'vitest';

import { FEATURE_FLAG_IDS } from './feature-flags';
import { MODULE_IDS } from './modules';
import { DEFAULT_REMOTE_CONFIG, defaultRemoteConfig, parseRemoteConfig } from './remote-config';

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
  });
});
