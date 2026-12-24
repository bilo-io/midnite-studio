import type { AccountSummary, MidniteStudioBridge, SubscriptionSummary } from '@midnite/studio-shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountPage } from './account-page';

const TENANT = '00000000-0000-4000-8000-000000000002';

const account = (role: AccountSummary['role']): AccountSummary => ({
  userId: 'u-ada',
  email: 'ada@example.com',
  name: 'Ada',
  tenantId: TENANT,
  tenantName: 'Analytical Engines',
  role,
  isPlatformAdmin: false,
});

const paid = (planId: 'pro' | 'team'): SubscriptionSummary => ({
  planId,
  status: 'active',
  statusReason: null,
  startDate: '2026-12-01T00:00:00.000Z',
  endDate: '2027-01-01T00:00:00.000Z',
  cancelAtPeriodEnd: false,
});

function mount(role: AccountSummary['role'], subscription: SubscriptionSummary | null, opts: { billing?: boolean } = {}) {
  const billing = {
    checkout: vi.fn(async () => ({ ok: true as const })),
    portal: vi.fn(async () => ({ ok: false as const, kind: 'conflict', message: 'No billing account yet' })),
  };
  let push: (value: unknown) => void = () => {};
  const entitlements = {
    get: vi.fn(),
    onChanged: vi.fn((listener: (value: unknown) => void) => {
      push = listener;
      return () => {};
    }),
  };
  const read = vi.fn(async () => ({ ok: true as const, value: subscription }));
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    account: {
      get: async () => ({ ok: true as const, value: account(role) }),
      signIn: vi.fn(),
      signUp: vi.fn(),
      signOut: vi.fn(),
      cancel: vi.fn(),
      onChanged: () => () => {},
    },
    tenants: {
      list: async () => ({ ok: true as const, value: [] }),
      members: vi.fn(),
      subscription: read,
    } as unknown as MidniteStudioBridge['tenants'],
    ...(opts.billing === false ? {} : { billing, entitlements }),
  };
  render(<AccountPage />);
  return { billing, read, push: (value: unknown) => push(value) };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

describe('Settings ▸ Account billing (Phase 156 Theme E hand-off)', () => {
  it('free: Upgrade opens checkout for Pro; no Manage billing', async () => {
    const { billing } = mount('admin', null);
    fireEvent.click(await screen.findByRole('button', { name: 'Upgrade' }));
    expect(billing.checkout).toHaveBeenCalledWith({ planId: 'pro' });
    expect(screen.queryByRole('button', { name: 'Manage billing' })).toBeNull();
  });

  it('pro, as an admin: Manage billing opens the portal, and a refusal is shown', async () => {
    const { billing } = mount('admin', paid('pro'));
    fireEvent.click(await screen.findByRole('button', { name: 'Manage billing' }));
    expect(billing.portal).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('No billing account yet')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Upgrade' })).toBeNull();
  });

  it('team, as a viewer: no Manage billing and no Upgrade', async () => {
    mount('viewer', paid('team'));
    expect(await screen.findByText('Team', { selector: 'dd' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Manage billing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Upgrade' })).toBeNull();
  });

  it('free, as a viewer: no Upgrade — checkout changes billing for the whole workspace', async () => {
    mount('viewer', null);
    expect(await screen.findByText('Free', { selector: 'dd' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Upgrade' })).toBeNull();
  });

  it('renders the plan without buttons when the billing bridge is absent', async () => {
    mount('admin', null, { billing: false });
    expect(await screen.findByText('Free', { selector: 'dd' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Upgrade' })).toBeNull();
  });

  it('re-reads the plan when entitlements change', async () => {
    const { read, push } = mount('admin', null);
    await screen.findByRole('button', { name: 'Upgrade' });
    act(() => push({}));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  });
});
