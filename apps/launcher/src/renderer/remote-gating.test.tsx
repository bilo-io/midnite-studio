// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defaultRemoteConfig, type RemoteConfig } from '@midnite/studio-shared/remote-config';

import type { LauncherBridge } from '../common/bridge';
import { APP_IDS } from '../common/catalog';
import { App } from './app';
import { createMockBridge } from './mock-bridge';

function makeConfig(flags: RemoteConfig['flags']): RemoteConfig {
  const base = defaultRemoteConfig({ appIds: APP_IDS });
  return {
    ...base,
    flags: { ...base.flags, ...flags },
  };
}

afterEach(() => {
  cleanup();
  delete window.midniteLauncher;
  localStorage.clear();
});

describe('launcher remote flags & auth.required', () => {
  it('hides tiles for apps with enabled: false', async () => {
    const bridge = createMockBridge('installed');
    bridge.remoteConfig.get = async () =>
      makeConfig({
        'app:money': { enabled: false, minTier: 'free' },
      });
    window.midniteLauncher = bridge as LauncherBridge;
    render(<App />);

    await screen.findByLabelText('Open Midnyte Agents');
    expect(screen.queryByLabelText('Open Midnyte Money')).toBeNull();
  });

  it('renders a lock badge + Pro/Team chip on locked apps and opens the upgrade gate instead of launching', async () => {
    const bridge = createMockBridge('installed');
    const open = vi.spyOn(bridge.apps, 'open');
    bridge.remoteConfig.get = async () =>
      makeConfig({
        'app:agents': { enabled: true, minTier: 'pro' },
        'app:money': { enabled: true, minTier: 'team' },
      });
    window.midniteLauncher = bridge as LauncherBridge;
    render(<App />);

    await screen.findByLabelText('Open Midnyte Agents');
    expect(screen.getByLabelText('Pro plan required')).toBeDefined();
    expect(screen.getByLabelText('Team plan required')).toBeDefined();

    fireEvent.click(screen.getByLabelText('Open Midnyte Agents'));
    expect(open).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Midnyte Agents' });
    expect(within(dialog).getByTestId('launcher-upgrade-tier-chip').textContent).toBe('Pro');
    expect(within(dialog).getByRole('button', { name: 'Upgrade to Pro' })).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog', { name: 'Midnyte Agents' })).toBeNull();
  });

  it('shows a blocking sign-in screen when auth.required is enabled and the user is signed out', async () => {
    const bridge = createMockBridge('installed');
    const signIn = vi.spyOn(bridge.account, 'signIn').mockResolvedValue({
      ok: true,
      value: {
        userId: 'user-1',
        email: 'ada@midnyte.dev',
        name: 'Ada',
        tenantId: '11111111-1111-4111-8111-111111111111',
        tenantName: 'Ada',
        role: 'admin',
        isPlatformAdmin: false,
      },
    });
    bridge.remoteConfig.get = async () =>
      makeConfig({
        'auth.required': { enabled: true, minTier: 'free' },
      });
    window.midniteLauncher = bridge as LauncherBridge;
    render(<App />);

    expect(await screen.findByText('Sign in to continue')).toBeDefined();
    expect(screen.queryByLabelText('Open Midnyte Agents')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    expect(await screen.findByLabelText('Open Midnyte Agents')).toBeDefined();
  });
});
