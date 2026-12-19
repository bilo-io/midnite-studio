// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AccountSummary } from '@midnite/studio-shared/account';
import { UPGRADE_BENEFITS } from '@midnite/studio-shared/remote-config';

import { APPS } from '../../common/catalog';
import { LauncherUpgradeGate, type LauncherUpgradeGateProps } from './upgrade-gate';

const ADMIN: AccountSummary = {
  userId: 'user-1',
  email: 'ada@midnyte.dev',
  name: 'Ada',
  tenantId: '11111111-1111-4111-8111-111111111111',
  tenantName: 'Ada Workspace',
  role: 'admin',
  isPlatformAdmin: false,
};

const app = APPS.find((a) => a.id === 'agents')!;

function renderGate(overrides: Partial<LauncherUpgradeGateProps> = {}) {
  const props: LauncherUpgradeGateProps = {
    app,
    minTier: 'pro',
    accessState: 'locked',
    account: ADMIN,
    onSignUp: vi.fn().mockResolvedValue({ ok: true, value: ADMIN }),
    onManage: vi.fn().mockResolvedValue({ ok: true }),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<LauncherUpgradeGate {...props} />);
  return props;
}

describe('LauncherUpgradeGate', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows the app, the tier chip and the shared benefits, and Escape closes', () => {
    const { onClose } = renderGate();
    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.getByText(`Midnyte ${app.name}`)).toBeDefined();
    expect(screen.getByTestId('launcher-upgrade-tier-chip').textContent).toBe('Pro');
    for (const benefit of UPGRADE_BENEFITS.pro) {
      expect(screen.getByText(benefit)).toBeDefined();
    }
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('signs up first when signed out, then opens the upgrade page', async () => {
    const { onSignUp, onManage } = renderGate({ account: null, minTier: 'team' });
    fireEvent.click(screen.getByRole('button', { name: 'Upgrade to Team' }));
    await waitFor(() => expect(onSignUp).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onManage).toHaveBeenCalledTimes(1));
  });

  it('disables Upgrade for a non-admin member', () => {
    const { onManage } = renderGate({ account: { ...ADMIN, role: 'viewer' } });
    const btn = screen.getByRole('button', { name: 'Ask a team admin to upgrade' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(onManage).not.toHaveBeenCalled();
  });

  it('shows the failure message when the upgrade page cannot open', async () => {
    renderGate({ onManage: vi.fn().mockResolvedValue({ ok: false, message: 'Offline' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Upgrade to Pro' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Offline');
  });

  it.each(['open', 'hidden'] as const)('closes itself once access is %s', (accessState) => {
    const { onClose } = renderGate({ accessState });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
