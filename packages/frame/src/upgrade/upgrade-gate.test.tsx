// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ANONYMOUS_ENTITLEMENTS,
  DEFAULT_REMOTE_CONFIG,
  FEATURE_FLAGS,
  UPGRADE_BENEFITS,
  type AccountSummary,
  type MidniteStudioBridge,
} from '@midnite/studio-shared';

import { useEntitlementsStore } from '../prefs/entitlements-store';
import { useRemoteConfigStore } from '../prefs/remote-config-store';
import { UpgradeGate, UpgradeGateHost, useUpgradeGate, useUpgradeGateStore } from './upgrade-gate';

const ADMIN_ACCOUNT: AccountSummary = {
  userId: 'user-1',
  email: 'ada@midnyte.dev',
  name: 'Ada',
  tenantId: '11111111-1111-4111-8111-111111111111',
  tenantName: 'Ada Workspace',
  role: 'admin',
  isPlatformAdmin: false,
};

const MEMBER_ACCOUNT: AccountSummary = {
  ...ADMIN_ACCOUNT,
  userId: 'user-2',
  email: 'bob@midnyte.dev',
  role: 'editor',
};

function installBridge(options: {
  account?: AccountSummary | null;
  signUpResult?: { ok: true; value: AccountSummary } | { ok: false; kind: 'error'; message: string };
} = {}) {
  const accountValue = options.account === undefined ? null : options.account;
  const get = vi.fn(async () => ({ ok: true as const, value: accountValue }));
  const signUp = vi.fn(
    async () => options.signUpResult ?? ({ ok: true as const, value: ADMIN_ACCOUNT }),
  );
  const onChanged = vi.fn(() => () => undefined);
  const checkout = vi.fn(async () => ({ ok: true as const }));

  (window as unknown as { midniteStudio: Partial<MidniteStudioBridge> }).midniteStudio = {
    account: {
      get,
      signIn: vi.fn(),
      signUp,
      signOut: vi.fn(),
      cancel: vi.fn(),
      onChanged,
    } as unknown as MidniteStudioBridge['account'],
    billing: {
      checkout,
      portal: vi.fn(),
    } as unknown as MidniteStudioBridge['billing'],
  };

  return { get, signUp, checkout };
}

beforeEach(() => {
  useRemoteConfigStore.setState({
    config: {
      ...DEFAULT_REMOTE_CONFIG,
      flags: {
        ...DEFAULT_REMOTE_CONFIG.flags,
        'feature:councils.pro': { enabled: true, minTier: 'pro' },
        'module:vanguard': { enabled: true, minTier: 'team' },
        'module:coder': { enabled: true, minTier: 'free' },
      },
    },
    loaded: true,
  });
  useEntitlementsStore.setState({
    entitlements: { ...ANONYMOUS_ENTITLEMENTS, features: [] },
    loaded: true,
  });
  useUpgradeGateStore.setState({ active: null });
});

afterEach(() => {
  cleanup();
  delete (window as { midniteStudio?: MidniteStudioBridge }).midniteStudio;
});

describe('UpgradeGate', () => {
  it('renders pro tier chip, surface copy, and up to 3 benefits', () => {
    installBridge({ account: ADMIN_ACCOUNT });
    render(<UpgradeGate flagKey="feature:councils.pro" minTier="pro" onClose={vi.fn()} />);

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByText(FEATURE_FLAGS['councils.pro'].label)).toBeDefined();
    expect(screen.getByText(FEATURE_FLAGS['councils.pro'].description)).toBeDefined();
    expect(screen.getByTestId('upgrade-tier-chip').textContent).toBe('Pro');
    for (const bullet of UPGRADE_BENEFITS.pro) {
      expect(screen.getByText(bullet)).toBeDefined();
    }
    expect(screen.getByRole('button', { name: 'Upgrade to Pro' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeDefined();
  });

  it('renders team tier chip and team benefits', () => {
    installBridge({ account: ADMIN_ACCOUNT });
    render(<UpgradeGate flagKey="module:vanguard" minTier="team" onClose={vi.fn()} />);

    expect(screen.getByTestId('upgrade-tier-chip').textContent).toBe('Team');
    for (const bullet of UPGRADE_BENEFITS.team) {
      expect(screen.getByText(bullet)).toBeDefined();
    }
    expect(screen.getByRole('button', { name: 'Upgrade to Team' })).toBeDefined();
  });

  it('closes on Escape key', () => {
    installBridge({ account: ADMIN_ACCOUNT });
    const onClose = vi.fn();
    render(<UpgradeGate flagKey="feature:councils.pro" minTier="pro" onClose={onClose} />);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('disables Upgrade button for non-admin team members', async () => {
    installBridge({ account: MEMBER_ACCOUNT });
    render(<UpgradeGate flagKey="module:vanguard" minTier="team" onClose={vi.fn()} />);

    const button = (await screen.findByRole('button', {
      name: 'Ask a team admin to upgrade',
    })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it('calls billing.checkout directly when signed in as admin', async () => {
    const { signUp, checkout } = installBridge({ account: ADMIN_ACCOUNT });
    render(<UpgradeGate flagKey="feature:councils.pro" minTier="pro" onClose={vi.fn()} />);

    const button = await screen.findByRole('button', { name: 'Upgrade to Pro' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ask a team admin to upgrade' })).toBeNull());
    fireEvent.click(button);

    await waitFor(() => expect(checkout).toHaveBeenCalledWith({ planId: 'pro' }));
    expect(signUp).not.toHaveBeenCalled();
  });

  it('calls account.signUp then billing.checkout when signed out', async () => {
    const { signUp, checkout } = installBridge({ account: null });
    render(<UpgradeGate flagKey="feature:councils.pro" minTier="pro" onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Upgrade to Pro' }));

    await waitFor(() => expect(signUp).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(checkout).toHaveBeenCalledWith({ planId: 'pro' }));
  });

  it('auto-closes once the key is no longer locked', async () => {
    installBridge({ account: ADMIN_ACCOUNT });
    const onClose = vi.fn();
    render(<UpgradeGate flagKey="feature:councils.pro" minTier="pro" onClose={onClose} />);

    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      useEntitlementsStore.getState().setEntitlements({
        ...ANONYMOUS_ENTITLEMENTS,
        planId: 'pro',
        status: 'active',
        anonymous: false,
        features: [],
      });
    });

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe('useUpgradeGate & UpgradeGateHost', () => {
  it('opens only one gate at a time and never opens when access is open', () => {
    installBridge({ account: ADMIN_ACCOUNT });
    const { result } = renderHook(() => useUpgradeGate());

    act(() => {
      result.current.openGate('module:coder');
    });
    expect(result.current.activeKey).toBeNull();

    act(() => {
      result.current.openGate('feature:councils.pro');
      result.current.openGate('module:vanguard');
    });
    expect(result.current.activeKey).toBe('feature:councils.pro');

    render(<UpgradeGateHost />);
    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.getByText('Councils Pro')).toBeDefined();
  });
});

describe('openGate resolves through resolveAccess', () => {
  const flags = {
    'feature:councils.pro': { enabled: true, minTier: 'pro' as const },
    'module:vanguard': { enabled: true, minTier: 'team' as const },
    'module:coder': { enabled: true, minTier: 'free' as const },
    'module:media': { enabled: false, minTier: 'pro' as const },
  };
  const tryOpen = (key: string, planId: 'free' | 'pro' | 'team', status: 'inactive' | 'active' | 'trialing' | 'canceled') => {
    useUpgradeGateStore.setState({ active: null });
    useRemoteConfigStore.setState({ config: { ...DEFAULT_REMOTE_CONFIG, flags } });
    useEntitlementsStore.setState({ entitlements: { ...ANONYMOUS_ENTITLEMENTS, planId, status } });
    const { result, unmount } = renderHook(() => useUpgradeGate());
    act(() => result.current.openGate(key));
    unmount();
    return useUpgradeGateStore.getState().active?.key ?? null;
  };

  it('opens for paid flags below the required tier, or with a lapsed subscription', () => {
    expect(tryOpen('feature:councils.pro', 'free', 'inactive')).toBe('feature:councils.pro');
    expect(tryOpen('module:vanguard', 'pro', 'active')).toBe('module:vanguard');
    expect(tryOpen('feature:councils.pro', 'pro', 'canceled')).toBe('feature:councils.pro');
  });

  it('stays shut for unknown, hidden, free or already-entitled keys', () => {
    expect(tryOpen('module:unknown', 'free', 'inactive')).toBeNull();
    expect(tryOpen('module:media', 'free', 'inactive')).toBeNull();
    expect(tryOpen('module:coder', 'free', 'inactive')).toBeNull();
    expect(tryOpen('feature:councils.pro', 'pro', 'active')).toBeNull();
    expect(tryOpen('feature:councils.pro', 'team', 'trialing')).toBeNull();
  });
});

describe('UpgradeGateHost — a surface with its own tier', () => {
  it('shows for a free plan, and clears the surface once the plan is paid', () => {
    installBridge({ account: ADMIN_ACCOUNT });
    render(<UpgradeGateHost />);
    act(() => useUpgradeGateStore.getState().open({ key: 'ads', minTier: 'pro', name: 'Ad-free Midnite' }));
    expect(screen.getByRole('dialog')).toBeDefined();

    act(() =>
      useEntitlementsStore.setState({
        entitlements: { ...ANONYMOUS_ENTITLEMENTS, planId: 'pro', anonymous: false, features: [] },
      }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useUpgradeGateStore.getState().active).toBeNull();
  });
});
