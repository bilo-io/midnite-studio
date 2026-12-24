import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_REMOTE_CONFIG, type RemoteConfig, type RemoteConfigBridge } from '@midnite/studio-shared';

import { startRemoteConfigSync, useRemoteConfigStore } from './remote-config-store';

function resetStore(): void {
  useRemoteConfigStore.setState({ config: DEFAULT_REMOTE_CONFIG, loaded: false });
}

describe('remote-config-store', () => {
  it('hydrates from bridge.get and updates on push', async () => {
    resetStore();
    const initial: RemoteConfig = {
      schemaVersion: 1,
      version: 2,
      publishedAt: '2026-12-11T00:00:00.000Z',
      flags: { 'feature:councils.pro': { enabled: true, minTier: 'pro' } },
      banners: [],
      ads: { enabled: true, everyActiveMinutes: 12, maxPerDay: 2, skipAfterSeconds: 5, graceFirstSessionMinutes: 15, audience: { anonymous: true }, creatives: [] },
    };
    const pushed: RemoteConfig = {
      schemaVersion: 1,
      version: 3,
      publishedAt: '2026-12-11T01:00:00.000Z',
      flags: { 'feature:councils.pro': { enabled: false, minTier: 'free' } },
      banners: [],
      ads: { enabled: false, everyActiveMinutes: 6, maxPerDay: 4, skipAfterSeconds: 5, graceFirstSessionMinutes: 15, audience: { anonymous: true }, creatives: [] },
    };

    let listener: ((config: RemoteConfig) => void) | null = null;
    const unsubscribe = vi.fn();
    const api: RemoteConfigBridge = {
      get: vi.fn(async () => initial),
      onChanged: vi.fn((fn) => {
        listener = fn;
        return unsubscribe;
      }),
    };

    const stop = startRemoteConfigSync(api);
    await vi.waitFor(() => expect(useRemoteConfigStore.getState().loaded).toBe(true));
    expect(useRemoteConfigStore.getState().config).toEqual(initial);

    listener!(pushed);
    expect(useRemoteConfigStore.getState().config).toEqual(pushed);

    stop();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('prefers an earlier push over a slower get() response', async () => {
    resetStore();
    const pushed: RemoteConfig = {
      schemaVersion: 1,
      version: 5,
      publishedAt: '2026-12-11T02:00:00.000Z',
      flags: {},
      banners: [],
      ads: { enabled: true, everyActiveMinutes: 8, maxPerDay: 3, skipAfterSeconds: 5, graceFirstSessionMinutes: 15, audience: { anonymous: true }, creatives: [] },
    };
    const stale: RemoteConfig = {
      schemaVersion: 1,
      version: 1,
      publishedAt: '2026-12-11T00:00:00.000Z',
      flags: {},
      banners: [],
      ads: { enabled: false, everyActiveMinutes: 24, maxPerDay: 1, skipAfterSeconds: 5, graceFirstSessionMinutes: 15, audience: { anonymous: true }, creatives: [] },
    };

    let resolveGet!: (c: RemoteConfig) => void;
    let listener: ((config: RemoteConfig) => void) | null = null;
    const api: RemoteConfigBridge = {
      get: () =>
        new Promise<RemoteConfig>((r) => {
          resolveGet = r;
        }),
      onChanged: (fn) => {
        listener = fn;
        return () => undefined;
      },
    };

    const stop = startRemoteConfigSync(api);
    listener!(pushed);
    resolveGet(stale);
    await Promise.resolve();
    await Promise.resolve();

    expect(useRemoteConfigStore.getState().config).toEqual(pushed);
    stop();
  });
});
