// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ANONYMOUS_ENTITLEMENTS,
  DEFAULT_REMOTE_CONFIG,
  type Entitlements,
  type RemoteConfig,
} from '@midnite/studio-shared';
import { useEntitlementsStore, useRemoteConfigStore, useUpgradeGateStore } from '@midnite/studio-frame';

import { useUiStore } from '../store/ui-store';
import { accessForRailItem, moduleForView } from './module-access';
import { ModuleUnavailableState, ModuleUpgradeGate, StudioAuthGate } from './module-gate-states';
import { ALL_RAIL_ITEMS } from './nav-groups';

const makeConfig = (flags: RemoteConfig['flags']): RemoteConfig => ({
  ...DEFAULT_REMOTE_CONFIG,
  flags: { ...DEFAULT_REMOTE_CONFIG.flags, ...flags },
});

const makeEntitlements = (over: Partial<Entitlements> = {}): Entitlements => ({
  ...ANONYMOUS_ENTITLEMENTS,
  features: [],
  ...over,
});

afterEach(() => {
  cleanup();
});

describe('moduleForView & accessForRailItem', () => {
  it('maps media tabs to media (library) and creator (doc/image/audio/video)', () => {
    expect(moduleForView('media', 'library')).toBe('media');
    expect(moduleForView('media', 'doc')).toBe('creator');
    expect(moduleForView('media', 'video')).toBe('creator');
    expect(moduleForView('dashboard')).toBeNull();
    expect(moduleForView('capture')).toBe('capture');
  });

  it('drops hidden modules from the rail and keeps locked modules', () => {
    const config = makeConfig({
      'module:capture': { enabled: false, minTier: 'free' },
      'module:vanguard': { enabled: true, minTier: 'pro' },
    });
    const free = makeEntitlements();
    const visible = ALL_RAIL_ITEMS.filter((item) => accessForRailItem(item, config, free).state !== 'hidden');
    expect(visible.some((item) => item.view === 'capture')).toBe(false);
    expect(visible.some((item) => item.view === 'vanguard')).toBe(true);

    const vanguardItem = ALL_RAIL_ITEMS.find((item) => item.view === 'vanguard')!;
    expect(accessForRailItem(vanguardItem, config, free)).toEqual({ state: 'locked', minTier: 'pro' });
  });

  it('locks pro modules when entitlement cache is expired (canceled)', () => {
    const config = makeConfig({
      'module:vanguard': { enabled: true, minTier: 'pro' },
    });
    const expired = makeEntitlements({ planId: 'pro', status: 'canceled', anonymous: false });
    const vanguardItem = ALL_RAIL_ITEMS.find((item) => item.view === 'vanguard')!;
    expect(accessForRailItem(vanguardItem, config, expired)).toEqual({ state: 'locked', minTier: 'pro' });
  });
});

describe('Studio module & auth gate states', () => {
  it('renders Not available for hidden modules and returns to Dashboard on click', () => {
    useUiStore.setState({ activeView: 'capture' });
    render(<ModuleUnavailableState />);
    expect(screen.getByText('Not available')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Dashboard' }));
    expect(useUiStore.getState().activeView).toBe('dashboard');
  });

  it('opens the upgrade gate for a locked module on arrival, reopens it from Upgrade, and Not now leaves', () => {
    useRemoteConfigStore.setState({ config: makeConfig({ 'module:vanguard': { enabled: true, minTier: 'pro' } }) });
    useEntitlementsStore.setState({ entitlements: makeEntitlements() });
    useUpgradeGateStore.setState({ active: null });
    useUiStore.setState({ activeView: 'vanguard' });
    render(<ModuleUpgradeGate flagKey="module:vanguard" minTier="pro" label="Guardian" />);
    expect(screen.getByText('Guardian requires Pro')).toBeDefined();
    expect(useUpgradeGateStore.getState().active).toEqual({ key: 'module:vanguard', name: 'Guardian', description: undefined });

    act(() => useUpgradeGateStore.getState().close());
    fireEvent.click(screen.getByRole('button', { name: 'Upgrade' }));
    expect(useUpgradeGateStore.getState().active?.key).toBe('module:vanguard');

    act(() => useUpgradeGateStore.getState().close());
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(useUiStore.getState().activeView).toBe('dashboard');
  });

  it('renders the blocking sign-in screen when auth.required is active and wires Sign in / Create account', () => {
    const signIn = vi.fn(async () => undefined);
    const signUp = vi.fn(async () => undefined);
    const cancel = vi.fn(async () => undefined);
    const signOut = vi.fn(async () => undefined);
    render(
      <StudioAuthGate
        account={{
          state: { status: 'signed-out', error: null },
          signIn,
          signUp,
          cancel,
          signOut,
        }}
      />,
    );
    expect(screen.getByText('Sign in to continue')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(signUp).toHaveBeenCalledTimes(1);
  });
});
