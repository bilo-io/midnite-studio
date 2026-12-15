// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ANONYMOUS_ENTITLEMENTS, DEFAULT_REMOTE_CONFIG, type Entitlements, type RemoteConfig } from '@midnite/studio-shared';

import { useEntitlementsStore } from './entitlements-store';
import { useRemoteConfigStore } from './remote-config-store';
import { useAccess } from './use-access';

const makeEntitlements = (over: Partial<Entitlements> = {}): Entitlements => ({
  ...ANONYMOUS_ENTITLEMENTS,
  features: [],
  ...over,
});

const makeConfig = (flags: RemoteConfig['flags']): RemoteConfig => ({
  ...DEFAULT_REMOTE_CONFIG,
  flags: { ...DEFAULT_REMOTE_CONFIG.flags, ...flags },
});

beforeEach(() => {
  useRemoteConfigStore.setState({ config: DEFAULT_REMOTE_CONFIG, loaded: false });
  useEntitlementsStore.setState({ entitlements: makeEntitlements(), loaded: false });
});

describe('useAccess', () => {
  it('returns open for unknown flag keys', () => {
    const { result } = renderHook(() => useAccess('feature:unknown.key'));
    expect(result.current).toEqual({ state: 'open' });
  });

  it('returns hidden when the remote flag has enabled: false', () => {
    useRemoteConfigStore.setState({
      config: makeConfig({ 'module:capture': { enabled: false, minTier: 'free' } }),
      loaded: true,
    });
    useEntitlementsStore.setState({
      entitlements: makeEntitlements({ planId: 'team', status: 'active', anonymous: false }),
      loaded: true,
    });
    const { result } = renderHook(() => useAccess('module:capture'));
    expect(result.current).toEqual({ state: 'hidden' });
  });

  it('returns locked for a stale cache with an expired entitlement on a pro-only feature', () => {
    useRemoteConfigStore.setState({
      config: makeConfig({ 'feature:councils.pro': { enabled: true, minTier: 'pro' } }),
      loaded: true,
    });
    useEntitlementsStore.setState({
      entitlements: makeEntitlements({ planId: 'pro', status: 'canceled', anonymous: false }),
      loaded: true,
    });
    const { result } = renderHook(() => useAccess('feature:councils.pro'));
    expect(result.current).toEqual({ state: 'locked', minTier: 'pro' });
  });

  it('returns open when entitlement meets minTier and is active', () => {
    useRemoteConfigStore.setState({
      config: makeConfig({ 'feature:councils.pro': { enabled: true, minTier: 'pro' } }),
      loaded: true,
    });
    useEntitlementsStore.setState({
      entitlements: makeEntitlements({ planId: 'pro', status: 'active', anonymous: false }),
      loaded: true,
    });
    const { result } = renderHook(() => useAccess('feature:councils.pro'));
    expect(result.current).toEqual({ state: 'open' });
  });
});
