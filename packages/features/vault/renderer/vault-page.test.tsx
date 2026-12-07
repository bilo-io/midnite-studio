// vitest/jsdom: DOM text, roles and the one-way write over a mock bridge.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import { AGENT_SECRET_IDS } from '@midnite/studio-shared';

import { VaultHostProvider, type VaultHost } from './host';
import { VaultPage } from './vault-page';

afterEach(() => {
  cleanup();
  delete (window as { midniteStudio?: unknown }).midniteStudio;
});

const account = {
  id: 'github:github.com:octo', kind: 'github', host: 'github.com', login: 'octo', displayName: 'octo',
  avatarUrl: null, addedAt: 1, hasToken: true, delegated: null,
};

const COOKIE_CANARY = 'sp_dc-value-never-shown';

function mount(
  host: VaultHost = { openWebApp: vi.fn(), forge: null },
  opts: { signInsUnavailable?: string; tamperedFile?: string | null; locked?: boolean } = {},
) {
  const secrets = {
    get: vi.fn(() => Promise.reject(new Error('Vault must never read a value'))),
    has: vi.fn(async ({ key }: { key: string }) => ({ hasKey: key === 'ollama.apiKey' })),
    set: vi.fn(async () => undefined),
  };
  const forgeAccounts = {
    list: vi.fn(async () => [account]),
    add: vi.fn(async () => ({ ok: true, account })),
    remove: vi.fn(async () => ({ ok: true })),
  };
  const db = {
    listConnections: vi.fn(async () => [{ id: 'c1', name: 'Prod', provider: 'postgres', host: 'db.example', database: 'app', username: 'svc' }]),
    deleteConnection: vi.fn(async () => ({ ok: true })),
  };
  let granted: Record<string, Record<string, '*'>> = {};
  const vaultGrants = {
    list: vi.fn(async () => ({ grants: granted, corrupt: false })),
    set: vi.fn(async (req: { appId: string; namespace: string }) => {
      granted = { ...granted, [req.appId]: { ...granted[req.appId], [req.namespace]: '*' } };
      return { ok: true };
    }),
    revoke: vi.fn(async (_req: { appId: string; namespace?: string }) => {
      granted = {};
      return { ok: true };
    }),
  };
  let paired = [{ appId: 'coder', pairedAt: 1, conflict: { at: 2, count: 3 } as { at: number; count: number } | null }];
  const vaultPairings = {
    list: vi.fn(async () => ({ apps: paired })),
    unpair: vi.fn(async (req: { appId: string }) => {
      paired = paired.filter((p) => p.appId !== req.appId);
      return { ok: true };
    }),
  };
  let spotifyCookies = 3;
  const webApps = {
    signIns: vi.fn(async () => opts.signInsUnavailable ? { available: false, reason: opts.signInsUnavailable, apps: [] } : ({
      available: true,
      apps: [
        { id: 'spotify', label: 'Spotify', partition: 'persist:app-spotify', cookieCount: spotifyCookies, origins: spotifyCookies ? ['open.spotify.com', 'spotify.com'] : [] },
        { id: 'google-calendar', label: 'Google Calendar', partition: 'persist:app-google-calendar', cookieCount: 0, origins: [] },
      ],
    }) as const),
    signOut: vi.fn(async (_req: { id: string }) => {
      spotifyCookies = 0;
      return { ok: true };
    }),
  };
  const vaultLock = {
    status: vi.fn(async () => ({
      locked: opts.locked ?? (opts.tamperedFile ? true : false),
      hasPasscode: false,
      canPromptTouchId: false,
      recentUnlockAt: null,
      tamperedFile: opts.tamperedFile ?? null,
    })),
    lock: vi.fn(async () => ({ ok: true })),
    unlock: vi.fn(async () => ({ ok: true })),
  };
  const vaultAudit = {
    list: vi.fn(async () => ({ entries: [], valid: true, total: 0 })),
    verify: vi.fn(async () => ({ valid: true, total: 0 })),
    export: vi.fn(async () => ({ ok: true, path: '/tmp/audit.ndjson' })),
  };
  const vaultBreach = {
    check: vi.fn(async () => ({ breached: false, count: 0, checkedAt: Date.now() })),
  };
  const vaultSecrets = {
    revealOnce: vi.fn(async ({ key }: { key: string }) => ({ ok: true, revealed: `revealed-secret-for-${key}` })),
    copyOnce: vi.fn(async () => ({ ok: true, timeoutSeconds: 30 })),
  };
  const vaultScan = {
    history: vi.fn(async () => ({ ok: true, scannedCommits: 5, findings: [], advice: '' })),
    hookStatus: vi.fn(async () => ({ installed: false })),
    hookInstall: vi.fn(async () => ({ ok: true })),
    hookUninstall: vi.fn(async () => ({ ok: true })),
  };
  const vaultBackup = {
    export: vi.fn(async () => ({ ok: true, path: '/tmp/backup.json', entryCount: 3 })),
    importPreview: vi.fn(async () => ({
      ok: true,
      totalEntries: 2,
      entries: [
        { namespace: 'secrets', key: 'anthropic', existsLocally: true, hasFingerprint: false },
        { namespace: 'db-credentials', key: 'prod', existsLocally: false, hasFingerprint: true },
      ],
    })),
    import: vi.fn(async () => ({ ok: true, importedCount: 1, skippedCount: 1 })),
    pickExportPath: vi.fn(async () => ({ path: '/tmp/backup.json' })),
    pickImportPath: vi.fn(async () => ({ path: '/tmp/backup.json' })),
  };
  window.midniteStudio = {
    secrets,
    forgeAccounts,
    db,
    vaultGrants,
    vaultPairings,
    webApps,
    vaultLock,
    vaultAudit,
    vaultBreach,
    vaultSecrets,
    vaultScan,
    vaultBackup,
  } as unknown as typeof window.midniteStudio;
  const kit = createFrameChrome();
  render(
    <FrameChromeProvider chrome={kit.chrome}>
      <VaultHostProvider host={host}>
        <VaultPage />
      </VaultHostProvider>
      <kit.DialogHost />
    </FrameChromeProvider>,
  );
  return { secrets, forgeAccounts, db, vaultGrants, vaultPairings, webApps, host };
}

describe('VaultPage — paired apps', () => {
  it('shows a pairing conflict, and Unpair (confirmed) clears it', async () => {
    const { vaultPairings } = mount();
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
    expect(await screen.findByText('octo')).toBeTruthy();
    expect(screen.getByText('Token stored')).toBeTruthy();
    expect(screen.getByText('Prod')).toBeTruthy();
    expect(screen.getByText(/postgres · db.example · svc/)).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('Not set')).toHaveLength(7 + AGENT_SECRET_IDS.length)); // the unset non-agent keys (TMDB in Theme R, Sketchfab in Phase 125 E), then the agents'
    expect(screen.getAllByText('Set', { selector: 'span' })).toHaveLength(1);
    expect(secrets.get).not.toHaveBeenCalled();
  });

  it('writes a new value one way through a password input', async () => {
    const { secrets } = mount();
    await screen.findByText('Rotate');
    fireEvent.click(screen.getAllByRole('button', { name: 'Set' })[0]!);
    const input = screen.getByLabelText(/New value for Twelve Data/) as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.change(input, { target: { value: 'td-123' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(secrets.set).toHaveBeenCalledWith({ key: 'finance.twelveData', value: 'td-123' });
    expect(screen.queryByDisplayValue('td-123')).toBeNull();
  });

  it('removes a secret only after the confirm', async () => {
    const { secrets } = mount();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Remove' }))[0]!);
    expect(secrets.set).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('1 stored credential will be deleted from the vault — this cannot be undone.');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1)!));
    expect(secrets.set).toHaveBeenCalledWith({ key: 'ollama.apiKey', value: '' });
  });

  it('grants an app a namespace, and revokes only after the confirm', async () => {
    const { vaultGrants } = mount();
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
    const section = await screen.findByRole('region', { name: 'Web-app sign-ins' });
    fireEvent.click(await within(section).findByRole('button', { name: 'Sign in to Google Calendar' }));
    expect(host.openWebApp).toHaveBeenCalledWith('google-calendar');
  });

  it('Sign out clears that one partition only after a confirm that shows the blast radius', async () => {
    const { webApps } = mount();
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
    const section = await screen.findByRole('region', { name: 'Web-app sign-ins' });
    fireEvent.click(await within(section).findByRole('button', { name: 'Sign out of Spotify' }));
    const confirm = await screen.findByRole('dialog', { name: 'Sign out of Spotify?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(webApps.signOut).not.toHaveBeenCalled();
  });

  it('says why where the partitions are another process’s, with no Sign in and no Sign out', async () => {
    mount({ openWebApp: null, forge: null }, { signInsUnavailable: 'Web-app sign-ins live in Midnite Studio’s own browser sessions.' });
    const section = await screen.findByRole('region', { name: 'Web-app sign-ins' });
    expect(await within(section).findByText(/live in Midnite Studio’s own browser sessions/)).toBeDefined();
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
    expect(await screen.findByRole('region', { name: 'Audit Log' })).toBeDefined();
    expect(screen.getByText(/Chain verified/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Export log' })).toBeDefined();
  });

  it('supports reveal and copy for set secrets (Phase 118 Theme C)', async () => {
    mount();
    // ollama.apiKey is mock-seeded as hasKey: true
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
