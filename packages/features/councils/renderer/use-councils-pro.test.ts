// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { useEntitlementsStore, useFeatureFlagsStore, useRemoteConfigStore } from '@midnite/studio-frame';
import { ANONYMOUS_ENTITLEMENTS, DEFAULT_REMOTE_CONFIG, type Entitlements } from '@midnite/studio-shared';

import { useCouncilsPro } from './use-councils-pro';

const makeEntitlements = (over: Partial<Entitlements> = {}): Entitlements => ({
  ...ANONYMOUS_ENTITLEMENTS,
  features: [],
  ...over,
});

beforeEach(() => {
  useFeatureFlagsStore.setState({ flags: { 'councils.pro': false } });
  useRemoteConfigStore.setState({ config: DEFAULT_REMOTE_CONFIG, loaded: false });
  useEntitlementsStore.setState({ entitlements: makeEntitlements(), loaded: false });
});

describe('useCouncilsPro', () => {
  it('returns false when signed out on free plan and local toggle is off', () => {
    const { result } = renderHook(() => useCouncilsPro(false));
    expect(result.current).toBe(false);
  });

  it('ignores the local Settings toggle in packaged builds (isDev=false)', () => {
    useFeatureFlagsStore.setState({ flags: { 'councils.pro': true } });
    const { result } = renderHook(() => useCouncilsPro(false));
    expect(result.current).toBe(false);
  });

  it('honours the local Settings toggle in dev builds (isDev=true)', () => {
    useFeatureFlagsStore.setState({ flags: { 'councils.pro': true } });
    const { result } = renderHook(() => useCouncilsPro(true));
    expect(result.current).toBe(true);
  });

  it('unlocks in packaged builds when entitlements are active pro/team', () => {
    useEntitlementsStore.setState({
      entitlements: makeEntitlements({ planId: 'pro', status: 'active', anonymous: false }),
      loaded: true,
    });
    const { result } = renderHook(() => useCouncilsPro(false));
    expect(result.current).toBe(true);
  });

  it('locks in packaged builds when entitlement is expired (canceled)', () => {
    useEntitlementsStore.setState({
      entitlements: makeEntitlements({ planId: 'pro', status: 'canceled', anonymous: false }),
      loaded: true,
    });
    const { result } = renderHook(() => useCouncilsPro(false));
    expect(result.current).toBe(false);
  });
});
