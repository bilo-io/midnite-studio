// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AccountSignInResponse } from '@midnite/studio-shared/account';

import type { LauncherBridge } from '../../common/bridge';
import { App } from '../app';
import { createMockBridge } from '../mock-bridge';
import { initialsOf } from './account-menu';

function mount(accountMode: string | null = null, tweak: (bridge: LauncherBridge) => void = () => {}) {
  const bridge = createMockBridge('installed', accountMode);
  tweak(bridge);
  window.midniteLauncher = bridge;
  render(<App />);
  return bridge;
}

const openMenu = async (name: RegExp) => fireEvent.click(await screen.findByRole('button', { name }));

afterEach(() => {
  cleanup();
  delete window.midniteLauncher;
  localStorage.clear();
});

describe('launcher account menu (Phase 156 Theme D)', () => {
  it('signed out: a placeholder avatar whose menu offers Sign in and Create a Midnyte Account', async () => {
    const bridge = mount();
    const signIn = vi.spyOn(bridge.account, 'signIn');
    const signUp = vi.spyOn(bridge.account, 'signUp');
    await openMenu(/^Midnyte Account$/);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(signIn).toHaveBeenCalledTimes(1);
    await openMenu(/^Midnyte Account$/);
    fireEvent.click(await screen.findByRole('button', { name: 'Create a Midnyte Account' }));
    expect(signUp).toHaveBeenCalledTimes(1);
  });

  it('signed in: initials, the email, the plan badge, Manage account and Sign out', async () => {
    const bridge = mount('pro');
    const manage = vi.spyOn(bridge.accountExtras, 'manage');
    const signOut = vi.spyOn(bridge.account, 'signOut');
    const avatar = await screen.findByRole('button', { name: 'Midnyte Account: ada@example.com' });
    expect(avatar.textContent).toBe('AL');
    fireEvent.click(avatar);
    expect(screen.getByText('ada@example.com')).toBeDefined();
    expect(await screen.findByText('Pro')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Manage account' }));
    expect(manage).toHaveBeenCalledTimes(1);
    fireEvent.click(avatar);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: /^Midnyte Account$/ })).toBeDefined();
  });

  it('shows the pending browser flow with Cancel, which ends it without an error', async () => {
    let finish: (result: AccountSignInResponse) => void = () => {};
    const bridge = mount(null, (b) => {
      b.account.signIn = () => new Promise((resolve) => (finish = resolve));
    });
    const signOut = vi.spyOn(bridge.account, 'signOut');
    const cancel = vi.spyOn(bridge.account, 'cancel');
    await openMenu(/^Midnyte Account$/);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await openMenu(/^Midnyte Account$/);
    expect(await screen.findByText('Finish signing in in your browser…')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();
    finish({ ok: false, kind: 'error', message: 'cancelled' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeDefined());
    expect(screen.queryByText('cancelled')).toBeNull();
  });

  it('moves focus into the panel on open, and Escape closes it back onto the avatar', async () => {
    mount();
    const avatar = await screen.findByRole('button', { name: /^Midnyte Account$/ });
    fireEvent.click(avatar);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sign in' })));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(document.activeElement).toBe(avatar);
  });

  it('spells initials from the name, else the email', () => {
    expect(initialsOf('Ada King Lovelace', 'a@x.test')).toBe('AK');
    expect(initialsOf(null, 'bob@x.test')).toBe('B');
    expect(initialsOf('  ', 'carol@x.test')).toBe('C');
  });
});

describe('signed-out account prompt', () => {
  const PROMPT = 'Create a free Midnyte Account to sync your plan across apps.';

  it('sits under the tiles while signed out, creates an account, and stays dismissed in this version', async () => {
    const bridge = mount();
    const signUp = vi.spyOn(bridge.account, 'signUp');
    expect(await screen.findByText(PROMPT)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(signUp).toHaveBeenCalledTimes(1);
    cleanup();

    mount();
    await screen.findByText(PROMPT);
    fireEvent.click(screen.getByRole('note').querySelector('button[aria-label="Dismiss"]')!);
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(localStorage.getItem('midnite-launcher.accountPromptDismissed')).toBe('0.0.1');
    cleanup();

    mount();
    await screen.findByRole('button', { name: /^Midnyte Account$/ });
    expect(screen.queryByText(PROMPT)).toBeNull();
  });

  it('is never shown while signed in', async () => {
    mount('free');
    await screen.findByRole('button', { name: 'Midnyte Account: ada@example.com' });
    expect(screen.queryByText(PROMPT)).toBeNull();
  });
});
