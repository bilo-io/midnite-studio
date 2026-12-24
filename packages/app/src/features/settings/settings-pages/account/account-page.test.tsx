import type { AccountSummary, MidniteStudioBridge, SubscriptionSummary, TenantMembers, TenantSummary } from '@midnite/studio-shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountPage } from './account-page';
import { formatPlanDate } from './plan-section';

const TEAM_ID = '00000000-0000-4000-8000-000000000002';
const PERSONAL_ID = '00000000-0000-4000-8000-000000000001';

const account = (overrides: Partial<AccountSummary> = {}): AccountSummary => ({
  userId: 'u-ada',
  email: 'ada@example.com',
  name: 'Ada',
  tenantId: TEAM_ID,
  tenantName: 'Analytical Engines',
  role: 'admin',
  isPlatformAdmin: false,
  ...overrides,
});

function tenantsBridge(role: TenantSummary['role'], extra: Partial<MidniteStudioBridge['tenants']> = {}) {
  const tenants: TenantSummary[] = [
    { id: PERSONAL_ID, name: "Ada's workspace", kind: 'personal', role: 'admin', isDefault: false },
    { id: TEAM_ID, name: 'Analytical Engines', kind: 'team', role, isDefault: true },
  ];
  const members: TenantMembers = {
    tenantId: TEAM_ID,
    kind: 'team',
    seats: 5,
    members: [
      { userId: 'u-ada', email: 'ada@example.com', name: 'Ada', role, joinedAt: '2026-12-01T00:00:00.000Z' },
      { userId: 'u-charles', email: 'charles@example.com', name: null, role: 'editor', joinedAt: '2026-12-02T00:00:00.000Z' },
    ],
  };
  return {
    list: vi.fn(async () => ({ ok: true as const, value: tenants })),
    members: vi.fn(async () => ({ ok: true as const, value: members })),
    create: vi.fn(),
    invite: vi.fn(async ({ email }: { email: string }) => ({
      ok: true as const,
      value: { inviteId: 'i1', tenantId: TEAM_ID, email, role: 'viewer' as const, link: 'https://account.example.test/invite/tok', expiresAt: '2026-12-19T00:00:00.000Z' },
    })),
    setRole: vi.fn(async () => ({ ok: true as const, value: null })),
    removeMember: vi.fn(),
    setDefault: vi.fn(async () => ({ ok: true as const, value: null })),
    subscription: vi.fn(async () => ({ ok: true as const, value: null })),
    ...extra,
  } as unknown as MidniteStudioBridge['tenants'];
}

function mount(signedIn: AccountSummary | null, tenants = tenantsBridge(signedIn?.role ?? 'viewer')) {
  const accountBridge = {
    get: vi.fn(async () => ({ ok: true as const, value: signedIn })),
    signIn: vi.fn(async () => ({ ok: true as const, value: account() })),
    signUp: vi.fn(async () => ({ ok: false as const, kind: 'error' as const, message: 'timed out' })),
    signOut: vi.fn(async () => ({ ok: true as const })),
    cancel: vi.fn(async () => ({ ok: true as const })),
    onChanged: vi.fn(() => () => {}),
  };
  (window as unknown as { midniteStudio: Partial<MidniteStudioBridge> }).midniteStudio = { account: accountBridge, tenants };
  render(<AccountPage />);
  return { accountBridge, tenants };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

describe('Settings ▸ Account (Phase 156 Theme D)', () => {
  it('signed out: explains the alpha and offers Sign in and Create account', async () => {
    const { accountBridge } = mount(null);
    expect(await screen.findByText(/Optional during the alpha\. Signing in shows your plan here and in every Midnite app\./)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'timed out');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(accountBridge.signIn).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('ada@example.com', { selector: 'dd' })).toBeDefined();
  });

  it('renders signed out with no account bridge at all', async () => {
    (window as unknown as { midniteStudio: Partial<MidniteStudioBridge> }).midniteStudio = {};
    render(<AccountPage />);
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeDefined();
  });

  it('signed in: email, workspace, role and Sign out', async () => {
    const { accountBridge } = mount(account());
    expect(await screen.findByText('ada@example.com', { selector: 'dd' })).toBeDefined();
    expect(screen.getByText('Analytical Engines', { selector: 'dd' })).toBeDefined();
    expect(screen.getByText('Admin', { selector: 'dd' })).toBeDefined();
    expect(screen.queryByRole('button', { name: /Delete account/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(accountBridge.signOut).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeDefined();
  });

  it('Team, as an admin: members with a role select each, an invite field, and a workspace switcher', async () => {
    const { tenants } = mount(account());
    const list = await screen.findByRole('list', { name: 'Members' });
    expect(within(list).getByText('(you)', { exact: false })).toBeDefined();
    fireEvent.change(await screen.findByLabelText('Role for charles@example.com'), { target: { value: 'admin' } });
    await waitFor(() => expect(tenants.setRole).toHaveBeenCalledWith({ tenantId: TEAM_ID, userId: 'u-charles', role: 'admin' }));
    expect(screen.queryByLabelText('Role for ada@example.com')).toBeNull();

    fireEvent.change(screen.getByLabelText('Invite by email'), { target: { value: 'grace@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }));
    await waitFor(() => expect(tenants.invite).toHaveBeenCalledWith({ tenantId: TEAM_ID, email: 'grace@example.com', role: 'viewer' }));
    expect(await screen.findByText('https://account.example.test/invite/tok')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Workspace'), { target: { value: PERSONAL_ID } });
    await waitFor(() => expect(tenants.setDefault).toHaveBeenCalledWith({ tenantId: PERSONAL_ID }));
    // Plan follows the new default tenant.
    await waitFor(() => expect(tenants.subscription).toHaveBeenCalledTimes(2));
  });

  it('keeps the workspace when switching fails', async () => {
    const tenants = tenantsBridge('admin', {
      setDefault: vi.fn(async () => ({ ok: false as const, kind: 'forbidden' as const, message: 'Not a member' })),
    });
    mount(account(), tenants);
    await screen.findByRole('list', { name: 'Members' });
    fireEvent.change(screen.getByLabelText('Workspace'), { target: { value: PERSONAL_ID } });
    expect(await screen.findByText('Not a member')).toBeDefined();
    expect((screen.getByLabelText('Workspace') as HTMLSelectElement).value).toBe(TEAM_ID);
    expect(tenants.members).toHaveBeenCalledTimes(1);
  });

  it("drops a slow members answer for a workspace that is no longer shown", async () => {
    let releaseTeam: () => void = () => {};
    const team: TenantMembers = {
      tenantId: TEAM_ID,
      kind: 'team',
      seats: 5,
      members: [{ userId: 'u-stale', email: 'stale@example.com', name: null, role: 'editor', joinedAt: '2026-12-01T00:00:00.000Z' }],
    };
    const personal: TenantMembers = {
      tenantId: PERSONAL_ID,
      kind: 'personal',
      seats: null,
      members: [{ userId: 'u-ada', email: 'ada@example.com', name: 'Ada', role: 'admin', joinedAt: '2026-12-01T00:00:00.000Z' }],
    };
    const tenants = tenantsBridge('admin', {
      members: vi.fn(({ tenantId }: { tenantId: string }) =>
        tenantId === TEAM_ID
          ? new Promise((resolve) => (releaseTeam = () => resolve({ ok: true as const, value: team })))
          : Promise.resolve({ ok: true as const, value: personal }),
      ) as never,
    });
    mount(account(), tenants);
    fireEvent.change(await screen.findByLabelText('Workspace'), { target: { value: PERSONAL_ID } });
    await screen.findByRole('list', { name: 'Members' });
    releaseTeam();
    await waitFor(() => expect(tenants.members).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('stale@example.com')).toBeNull();
  });

  it('cancels a pending sign-in without signing out', async () => {
    const { accountBridge } = mount(null);
    accountBridge.signIn.mockImplementationOnce(() => new Promise(() => {}));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(accountBridge.cancel).toHaveBeenCalledTimes(1);
    expect(accountBridge.signOut).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Sign in' })).toHaveProperty('disabled', false);
  });

  it('Team, as a viewer: roles as text, no invite field', async () => {
    mount(account({ role: 'viewer' }));
    await screen.findByRole('list', { name: 'Members' });
    expect(await screen.findByText('Editor')).toBeDefined();
    expect(screen.queryByLabelText('Role for charles@example.com')).toBeNull();
    expect(screen.queryByLabelText('Invite by email')).toBeNull();
  });

  it('shows a server refusal as a line of text', async () => {
    const tenants = tenantsBridge('admin', {
      setRole: vi.fn(async () => ({ ok: false as const, kind: 'conflict' as const, message: 'A team needs at least one admin' })),
    });
    mount(account(), tenants);
    fireEvent.change(await screen.findByLabelText('Role for charles@example.com'), { target: { value: 'viewer' } });
    expect(await screen.findByText('A team needs at least one admin')).toBeDefined();
  });
});

const sub = (overrides: Partial<SubscriptionSummary> = {}): SubscriptionSummary => ({
  planId: 'pro',
  status: 'active',
  statusReason: null,
  startDate: '2026-12-01T00:00:00.000Z',
  endDate: '2027-01-01T00:00:00.000Z',
  cancelAtPeriodEnd: false,
  ...overrides,
});

const withSub = (value: SubscriptionSummary | null, role: TenantSummary['role'] = 'admin') =>
  tenantsBridge(role, { subscription: vi.fn(async () => ({ ok: true as const, value })) });

const planRow = (label: string) => screen.findByText(label, { selector: 'dt' }).then((dt) => dt.nextElementSibling?.textContent);

describe('Settings ▸ Account ▸ Plan', () => {
  it('a workspace with no subscription reads as Free and Active, with no renewal', async () => {
    mount(account(), withSub(null));
    expect(await planRow('Plan')).toBe('Free');
    expect(await planRow('Status')).toBe('Active');
    expect(screen.queryByText('Renews', { selector: 'dt' })).toBeNull();
  });

  it('a renewing Pro plan shows Active and the renewal date', async () => {
    mount(account(), withSub(sub()));
    expect(await planRow('Plan')).toBe('Pro');
    expect(await planRow('Status')).toBe('Active');
    expect(await planRow('Renews')).toBe(formatPlanDate('2027-01-01T00:00:00.000Z'));
  });

  it('a plan set to cancel says when, and does not renew', async () => {
    mount(account(), withSub(sub({ cancelAtPeriodEnd: true })));
    expect(await planRow('Status')).toBe(`Cancels on ${formatPlanDate('2027-01-01T00:00:00.000Z')}`);
    expect(screen.queryByText('Renews', { selector: 'dt' })).toBeNull();
  });

  it('an unreadable plan shows only the reason — never Free with an Upgrade button', async () => {
    mount(account(), tenantsBridge('admin', { subscription: vi.fn(async () => ({ ok: false as const, kind: 'error' as const, message: 'Could not reach Midnyte Account' })) }));
    expect(await screen.findByText('Could not reach Midnyte Account')).toBeDefined();
    expect(screen.queryByText('Plan', { selector: 'dt' })).toBeNull();
  });

  it('a failed payment reads Past due', async () => {
    mount(account({ role: 'viewer' }), withSub(sub({ planId: 'team', status: 'past_due' }), 'viewer'));
    expect(await planRow('Plan')).toBe('Team');
    expect(await planRow('Status')).toBe('Past due');
  });
});
