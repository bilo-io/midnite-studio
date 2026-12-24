// The Vault page over a mock bridge, shared by its test files. Every value in here is made up.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';

import { VaultHostProvider, type VaultHost } from './host';
import { VaultPage } from './vault-page';

export function resetVault() {
  cleanup();
  delete (window as { midniteStudio?: unknown }).midniteStudio;
}

/** Opens a page tab and lets its first reads settle. */
export async function openTab(name: string) {
  await act(async () => fireEvent.click(screen.getByRole('tab', { name })));
}

/** Selects a secret in the list. */
export async function openSecret(key: string) {
  const row = await screen.findByTestId(`secret-row-${key}`);
  await act(async () => fireEvent.click(row));
}

const account = {
  id: 'github:github.com:octo', kind: 'github', host: 'github.com', login: 'octo', displayName: 'octo',
  avatarUrl: null, addedAt: 1, hasToken: true, delegated: null,
};

export const COOKIE_CANARY = 'sp_dc-value-never-shown';

export function mount(
  host: VaultHost = { openWebApp: vi.fn(), forge: null },
  opts: { signInsUnavailable?: string; tamperedFile?: string | null; locked?: boolean; stored?: string[] } = {},
) {
  const secrets = {
    get: vi.fn(() => Promise.reject(new Error('Vault must never read a value'))),
    has: vi.fn(async ({ key }: { key: string }) => ({ hasKey: (opts.stored ?? ['ollama.apiKey']).includes(key) })),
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
  let isLocked = opts.locked ?? Boolean(opts.tamperedFile);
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
      locked: isLocked,
      hasPasscode: false,
      canPromptTouchId: false,
      recentUnlockAt: null,
      tamperedFile: opts.tamperedFile ?? null,
    })),
    lock: vi.fn(async () => {
      isLocked = true;
      return { ok: true };
    }),
    unlock: vi.fn(async (): Promise<{ ok: boolean; error?: string }> => {
      isLocked = false;
      return { ok: true };
    }),
  };
  const vaultAudit = {
    list: vi.fn(async () => ({ entries: [], valid: true, total: 0 })),
    verify: vi.fn(async () => ({ valid: true, total: 0 })),
    export: vi.fn(async () => ({ ok: true, path: '/tmp/audit.ndjson' })),
  };
  const vaultBreach = {
    check: vi.fn(async (_req: { password: string }) => ({ breached: false, count: 0, checkedAt: Date.now() })),
  };
  const vaultSecrets = {
    revealOnce: vi.fn(async ({ key }: { key: string }): Promise<{ ok: boolean; revealed?: string; error?: string }> => ({ ok: true, revealed: `revealed-secret-for-${key}` })),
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
  const view = render(
    <FrameChromeProvider chrome={kit.chrome}>
      <VaultHostProvider host={host}>
        <VaultPage />
      </VaultHostProvider>
      <kit.DialogHost />
    </FrameChromeProvider>,
  );
  return { secrets, forgeAccounts, db, vaultGrants, vaultPairings, webApps, vaultLock, vaultBreach, vaultSecrets, vaultScan, host, view };
}
