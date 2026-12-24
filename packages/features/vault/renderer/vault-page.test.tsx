// vitest/jsdom: DOM text, roles and the one-way write over a mock bridge.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { AGENT_SECRET_IDS } from '@midnite/studio-shared';

import { COOKIE_CANARY, mount, openSecret, openTab, resetVault } from './test-harness';

afterEach(resetVault);

describe('VaultPage — paired apps', () => {
  it('shows a pairing conflict, and Unpair (confirmed) clears it', async () => {
    const { vaultPairings } = mount();
    await openTab('Pairing');
    const section = await screen.findByRole('region', { name: 'Paired apps' });
    await waitFor(() => expect(within(section).getByRole('alert').textContent).toMatch(/Pairing conflict — 3 refused/));
    fireEvent.click(within(section).getByRole('button', { name: 'Unpair' }));
    const confirm = await screen.findByRole('dialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Unpair' }));
    await waitFor(() => expect(vaultPairings.unpair).toHaveBeenCalledWith({ appId: 'coder' }));
    await waitFor(() => expect(within(section).getByText('No app has paired yet.')).toBeDefined());
  });
});

describe('VaultPage', () => {
  it('lists secrets, accounts and logins as metadata, and never calls secrets.get', async () => {
    const { secrets } = mount();
    const list = screen.getByRole('navigation', { name: 'Secrets list' });
    await waitFor(() => expect(within(list).getAllByText('Not set')).toHaveLength(7 + AGENT_SECRET_IDS.length)); // the unset non-agent keys (TMDB in Theme R, Sketchfab in Phase 125 E), then the agents'
    expect(within(list).getAllByText('Set', { selector: 'span' })).toHaveLength(1);
    expect(screen.getByTestId('secrets-count').textContent).toBe(`1 of ${8 + AGENT_SECRET_IDS.length} set`);
    await openTab('Forge');
    expect(await screen.findByText('octo')).toBeTruthy();
    expect(screen.getByText('Token stored')).toBeTruthy();
    await openTab('Databases');
    expect(await screen.findByText('Prod')).toBeTruthy();
    expect(screen.getByText(/postgres · db.example · svc/)).toBeTruthy();
    expect(secrets.get).not.toHaveBeenCalled();
  });

  it('writes a new value one way through a password input', async () => {
    const { secrets } = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Set' }));
    const input = screen.getByLabelText(/New value for Twelve Data/) as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.change(input, { target: { value: 'td-123' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(secrets.set).toHaveBeenCalledWith({ key: 'finance.twelveData', value: 'td-123' });
    expect(screen.queryByDisplayValue('td-123')).toBeNull();
  });

  it('removes a secret only after the confirm', async () => {
    const { secrets } = mount();
    await openSecret('ollama.apiKey');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(secrets.set).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('1 stored credential will be deleted from the vault — this cannot be undone.');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1)!));
    expect(secrets.set).toHaveBeenCalledWith({ key: 'ollama.apiKey', value: '' });
  });

  it('grants an app a namespace, and revokes only after the confirm', async () => {
    const { vaultGrants } = mount();
    await openTab('Access');
    const box = (await screen.findByLabelText('Allow browser to use Secrets')) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.queryByLabelText('Allow vault to use Secrets')).toBeNull();
    await act(async () => fireEvent.click(box));
    expect(vaultGrants.set).toHaveBeenCalledWith({ appId: 'browser', namespace: 'secrets', scope: '*' });
    await waitFor(() => expect((screen.getByLabelText('Allow browser to use Secrets') as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByLabelText('Allow browser to use Secrets'));
    expect(vaultGrants.revoke).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Revoke' }).at(-1)!));
    expect(vaultGrants.revoke).toHaveBeenCalledWith({ appId: 'browser', namespace: 'secrets' });
  });

  it('lists LLM keys under their own heading', async () => {
    mount();
    expect(await screen.findByText('LLM keys')).toBeTruthy();
    expect(screen.queryByText('Not in the vault yet')).toBeNull();
    expect(screen.getByText('Claude API key')).toBeTruthy();
    expect(screen.queryByText(/LLM provider keys/)).toBeNull();
  });
});

describe('VaultPage — web-app sign-ins', () => {
  it('lists each web app’s cookie count and sites — never a value', async () => {
    const { webApps } = mount();
    await openTab('Web apps');
    const section = await screen.findByRole('region', { name: 'Web-app sign-ins' });
    await waitFor(() => expect(within(section).getByText('3 cookies · open.spotify.com, spotify.com')).toBeDefined());
    expect(within(section).getByText('Nothing stored — not signed in')).toBeDefined();
    expect(webApps.signIns).toHaveBeenCalledWith({});
    expect(section.textContent).not.toContain(COOKIE_CANARY);
    // Sign out only where something is stored; Sign in everywhere the host can open an app.
    expect(within(section).queryByRole('button', { name: 'Sign out of Google Calendar' })).toBeNull();
    expect(within(section).getAllByRole('button', { name: /^Sign in to/ })).toHaveLength(2);
  });

  it('Sign in opens that web app through the host', async () => {
    const { host } = mount();
    await openTab('Web apps');
    const section = await screen.findByRole('region', { name: 'Web-app sign-ins' });
    fireEvent.click(await within(section).findByRole('button', { name: 'Sign in to Google Calendar' }));
    expect(host.openWebApp).toHaveBeenCalledWith('google-calendar');
  });

  it('Sign out clears that one partition only after a confirm that shows the blast radius', async () => {
    const { webApps } = mount();
    await openTab('Web apps');
    const section = await screen.findByRole('region', { name: 'Web-app sign-ins' });
    fireEvent.click(await within(section).findByRole('button', { name: 'Sign out of Spotify' }));
    const confirm = await screen.findByRole('dialog', { name: 'Sign out of Spotify?' });
    expect(webApps.signOut).not.toHaveBeenCalled();
    expect(within(confirm).getByRole('status').textContent).toMatch(/3 cookies will be cleared/);
    expect(confirm.textContent).toContain('Signs you out of open.spotify.com, spotify.com.');
    await act(async () => fireEvent.click(within(confirm).getByRole('button', { name: 'Sign out' })));
    expect(webApps.signOut).toHaveBeenCalledTimes(1);
    expect(webApps.signOut).toHaveBeenCalledWith({ id: 'spotify' });
    await waitFor(() => expect(within(section).queryByRole('button', { name: 'Sign out of Spotify' })).toBeNull());
  });

  it('cancelling the confirm signs nobody out', async () => {
    const { webApps } = mount();
    await openTab('Web apps');
    const section = await screen.findByRole('region', { name: 'Web-app sign-ins' });
    fireEvent.click(await within(section).findByRole('button', { name: 'Sign out of Spotify' }));
    const confirm = await screen.findByRole('dialog', { name: 'Sign out of Spotify?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(webApps.signOut).not.toHaveBeenCalled();
  });

  it('says why where the partitions are another process’s, with no Sign in and no Sign out', async () => {
    mount({ openWebApp: null, forge: null }, { signInsUnavailable: 'Web-app sign-ins live in Midnyte Studio’s own browser sessions.' });
    await openTab('Web apps');
    const section = await screen.findByRole('region', { name: 'Web-app sign-ins' });
    expect(await within(section).findByText(/live in Midnyte Studio’s own browser sessions/)).toBeDefined();
    expect(within(section).queryAllByRole('button')).toHaveLength(0);
  });

  it('renders lock status and locks the vault upon clicking Lock Vault', async () => {
    mount();
    expect(await screen.findByText('Unlocked')).toBeDefined();
    const lockBtn = screen.getByRole('button', { name: 'Lock Vault' });
    fireEvent.click(lockBtn);
    expect(window.midniteStudio?.vaultLock?.lock).toHaveBeenCalled();
  });

  it('styles the Unlock button with primary-color hover and contrast foreground when locked', async () => {
    mount(undefined, { locked: true });
    expect(await screen.findByText('Locked')).toBeDefined();
    const unlockBtn = screen.getByRole('button', { name: 'Unlock' });
    expect(unlockBtn.className).toContain('enabled:hover:bg-primary');
    expect(unlockBtn.className).toContain('enabled:hover:border-primary');
    expect(unlockBtn.className).toContain('enabled:hover:text-primary-foreground');
    expect(unlockBtn.className).not.toContain('hover:bg-muted');
    expect(unlockBtn.className).toContain('focus-visible:ring-primary');
    expect(unlockBtn.className).toContain('disabled:opacity-50');
    expect(unlockBtn.querySelector('svg')).not.toBeNull();
    fireEvent.click(unlockBtn);
    await waitFor(() => {
      expect(window.midniteStudio?.vaultLock?.unlock).toHaveBeenCalledWith({
        passcode: undefined,
        useTouchId: false,
      });
    });
  });

  it('renders audit section with chain status and export affordance', async () => {
    mount();
    await openTab('Audit');
    expect(await screen.findByRole('region', { name: 'Audit Log' })).toBeDefined();
    expect(screen.getByText(/Chain verified/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Export log' })).toBeDefined();
  });

  it('supports reveal and copy for set secrets (Phase 118 Theme C)', async () => {
    mount();
    // ollama.apiKey is mock-seeded as hasKey: true
    await openSecret('ollama.apiKey');
    const revealBtn = await screen.findByRole('button', { name: 'Reveal' });
    expect(revealBtn).toBeDefined();

    const copyBtn = screen.getByRole('button', { name: 'Copy' });
    expect(copyBtn).toBeDefined();

    // Clicking copy invokes copyOnce
    fireEvent.click(copyBtn);
    expect(window.midniteStudio?.vaultSecrets?.copyOnce).toHaveBeenCalledWith({
      namespace: 'secrets',
      key: 'ollama.apiKey',
      timeoutSeconds: 30,
    });
    expect(await screen.findByText('Copied (clears in 30s)')).toBeDefined();

    // Clicking reveal invokes revealOnce and reveals the secret value in DOM
    fireEvent.click(revealBtn);
    expect(window.midniteStudio?.vaultSecrets?.revealOnce).toHaveBeenCalledWith({
      namespace: 'secrets',
      key: 'ollama.apiKey',
    });
    expect(await screen.findByText('revealed-secret-for-ollama.apiKey')).toBeDefined();
    // Button switches to Mask
    expect(screen.getByRole('button', { name: 'Mask' })).toBeDefined();
  });

  it('renders secret scanning section and scans repository history', async () => {
    mount();
    await openTab('Scan');
    expect(screen.getByText('Secret Scanning')).toBeDefined();
    expect(screen.getByText('Repository History Scan')).toBeDefined();

    const input = screen.getByPlaceholderText('/path/to/repository');
    fireEvent.change(input, { target: { value: '/repos/sample' } });

    const scanBtn = screen.getByTestId('scan-history-button');
    fireEvent.click(scanBtn);

    await waitFor(() => {
      expect(screen.getByText(/No secrets detected across 5 commits/)).toBeDefined();
    });
  });

  it('renders encrypted export and import section and executes backup export', async () => {
    mount();
    await openTab('Backup');
    expect(screen.getByText('Encrypted Backup & Restore')).toBeDefined();
    expect(screen.getByText('midnite-vault-export-v1')).toBeDefined();

    // Passphrase input
    const input = screen.getByPlaceholderText('Enter passphrase for backup encryption / decryption...');
    fireEvent.change(input, { target: { value: 'StrongPassphrase123!' } });

    const exportBtn = screen.getByRole('button', { name: 'Export Vault' });
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(screen.getByText(/Successfully exported 3 entries/)).toBeDefined();
    });
  });

  it('renders tamper alert banner when a tampered file is reported', async () => {
    mount(undefined, { tamperedFile: 'vault-grants.json' });
    await waitFor(() => {
      const banner = screen.getByTestId('tamper-alert');
      expect(banner.textContent).toContain('vault-grants.json');
    });
  });
});

const TAB_NAMES = ['Secrets', 'Forge', 'Databases', 'Web apps', 'Access', 'Pairing', 'Audit', 'Scan', 'Backup'];

describe('VaultPage — header and tabs', () => {
  it('has the nine tabs, each opening its own section in the one visible panel', async () => {
    mount();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(TAB_NAMES);
    const headings = ['Secrets', 'Forge accounts', 'Database logins', 'Web-app sign-ins', 'App access', 'Paired apps', 'Audit Log', 'Secret Scanning', 'Encrypted Backup & Restore'];
    for (const [i, name] of TAB_NAMES.entries()) {
      await openTab(name);
      const panel = screen.getByRole('tabpanel', { name }); // hidden panels are not in the tree
      expect(within(panel).getByRole('heading', { level: 2, name: headings[i]! })).toBeDefined();
      expect(screen.getByRole('tab', { name }).getAttribute('aria-controls')).toBe(panel.id);
    }
  });

  it('moves with the arrows, Home and End, wraps, and keeps one tab stop', async () => {
    mount();
    const press = async (key: string) => {
      await act(async () => fireEvent.keyDown(document.activeElement!, { key }));
      const open = screen.getByRole('tab', { selected: true });
      expect(document.activeElement).toBe(open);
      expect(screen.getAllByRole('tab').filter((t) => t.tabIndex === 0)).toEqual([open]);
      return open.textContent;
    };
    screen.getByRole('tab', { name: 'Secrets' }).focus();
    expect(await press('ArrowRight')).toBe('Forge');
    expect(await press('ArrowLeft')).toBe('Secrets');
    expect(await press('ArrowLeft')).toBe('Backup');
    expect(await press('ArrowRight')).toBe('Secrets');
    expect(await press('End')).toBe('Backup');
    expect(await press('Home')).toBe('Secrets');
  });

  it('keeps the tamper alert and an unlock error up on every tab, outside the scrolling panel', async () => {
    const { vaultLock } = mount(undefined, { tamperedFile: 'vault-grants.json' });
    vaultLock.unlock.mockResolvedValueOnce({ ok: false, error: 'Wrong passcode' });
    const unlock = await screen.findByRole('button', { name: 'Unlock' });
    await act(async () => fireEvent.click(unlock));
    for (const name of TAB_NAMES) {
      await openTab(name);
      const panel = screen.getByRole('tabpanel');
      for (const id of ['tamper-alert', 'unlock-error']) {
        expect(panel.contains(screen.getByTestId(id))).toBe(false);
      }
      expect(screen.getByRole('button', { name: 'Unlock' })).toBeDefined();
    }
    expect(screen.getByTestId('unlock-error').textContent).toBe('Wrong passcode');
  });

  it('keeps a finished scan when you leave its tab and come back', async () => {
    mount();
    await openTab('Scan');
    fireEvent.change(screen.getByLabelText('Repository path'), { target: { value: '/repos/sample' } });
    await act(async () => fireEvent.click(screen.getByTestId('scan-history-button')));
    await openTab('Audit');
    await openTab('Scan');
    expect(screen.getByText(/No secrets detected across 5 commits/)).toBeDefined();
  });

  it('drops a typed forge token and backup passphrase on leaving the tab and on locking', async () => {
    mount();
    for (const [tab, field] of [['Forge', 'Access token'], ['Backup', /Enter passphrase/]] as const) {
      const input = () => (typeof field === 'string' ? screen.getByLabelText(field) : screen.getByPlaceholderText(field)) as HTMLInputElement;
      await openTab(tab);
      fireEvent.change(input(), { target: { value: 'fake-draft-value' } });
      await openTab('Secrets');
      await openTab(tab);
      expect(input().value).toBe('');
      fireEvent.change(input(), { target: { value: 'fake-draft-value' } });
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Lock Vault' })));
      expect(input().value).toBe('');
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Unlock' })));
    }
  });
});
