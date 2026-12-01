// @vitest-environment jsdom
// vitest/jsdom: DOM text, roles and clicks over a fake bridge — no browser capability needed.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import type { ForgeHostBridge, ForgeHostStatus, StorageCategoryStatus } from '@midnite/studio-shared';

import { ForgeHostDashboard } from './dashboard-view';
import { ForgejoSettingsView } from './forgejo-settings-view';

const kit = createFrameChrome();
const GB = 1024 ** 3;

function renderWith(bridge: Partial<ForgeHostBridge>, ui: ReactElement) {
  (window as unknown as { midniteStudio?: unknown }).midniteStudio = { forgeHost: bridge };
  return render(
    <FrameChromeProvider chrome={kit.chrome}>
      {ui}
      <kit.DialogHost />
    </FrameChromeProvider>,
  );
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

const row = (over: Partial<StorageCategoryStatus>): StorageCategoryStatus => ({
  category: 'mirrors',
  path: '/Volumes/Ext/Git/mirrors',
  ownVolume: false,
  online: true,
  freeBytes: 100 * GB,
  bytes: 2 * GB,
  truncated: false,
  growthBytes: null,
  low: false,
  ...over,
});

const status = (storage: Partial<ForgeHostStatus['storage']>): ForgeHostStatus => ({
  runtime: { state: 'not-set-up', theme: 'B' },
  forge: { state: 'not-set-up', theme: 'B' },
  runners: { state: 'not-set-up', theme: 'D' },
  mirrors: { selected: 0, ok: 0, degraded: 0, failed: 0, pending: 0, lastRunAt: null, interval: 'daily' },
  storage: { roots: [{ label: 'Mirrors', path: '/x', bytes: null, truncated: false }], ...storage },
});

describe('dashboard storage (Phase 119 Theme J)', () => {
  it('shows each category, says `volume offline`, and why mirrors are paused', async () => {
    const value = status({
      categories: [row({ online: false, bytes: null, freeBytes: null }), row({ category: 'lfs', path: '/Volumes/Big/lfs', ownVolume: true, low: true, freeBytes: GB })],
      paused: 'volume offline: /Volumes/Ext (mirrors)',
    });
    renderWith({ status: async () => ({ ok: true, value }) }, <ForgeHostDashboard />);
    expect((await screen.findByTestId('storage-paused')).textContent).toMatch(/Mirrors paused: volume offline: \/Volumes\/Ext/);
    expect(screen.getByTestId('storage-mirrors').textContent).toMatch(/volume offline/);
    expect(screen.getByTestId('storage-lfs').textContent).toMatch(/free, below the threshold/);
  });

  it('keeps the old Mirrors line for a host that reports no categories', async () => {
    renderWith({ status: async () => ({ ok: true, value: status({}) }) }, <ForgeHostDashboard />);
    expect((await screen.findByTestId('tile-storage')).textContent).toMatch(/Mirrors: nothing on disk yet/);
    expect(screen.queryByTestId('storage-categories')).toBeNull();
  });
});

describe('Settings storage section', () => {
  it('shows the default root, checks a folder and reports its warnings', async () => {
    const storageInspect = vi.fn(async ({ path }: { path: string }) => ({
      ok: true as const,
      value: {
        path,
        checkedPath: '/Volumes/Stick',
        mountPoint: '/Volumes/Stick',
        online: true,
        fileSystem: 'ExFAT',
        freeBytes: 10 * GB,
        totalBytes: 64 * GB,
        removable: true,
        internal: false,
        network: false,
        posixPermissions: false,
        warnings: ['ExFAT has no POSIX permissions: the private (0600/0700) files Midnite Git writes cannot stay private here.'],
      },
    }));
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }), storageInspect }, <ForgejoSettingsView />);
    expect((await screen.findByTestId('storage-settings')).textContent).toMatch(/~\/Midnite\/Git \(the default\)/);
    fireEvent.change(screen.getByLabelText('Folder to check'), { target: { value: '/Volumes/Stick/Git' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check' })));
    const report = await screen.findByTestId('storage-volume-report');
    expect(storageInspect).toHaveBeenCalledWith({ path: '/Volumes/Stick/Git' });
    expect(report.textContent).toMatch(/ExFAT/);
    expect(report.textContent).toMatch(/no POSIX permissions/);
  });

  it('saves a space threshold beside the other settings, and Never removes it', async () => {
    const saveSettings = vi.fn(async ({ settings }: { settings: unknown }) => ({ ok: true as const, value: settings as never }));
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }), saveSettings }, <ForgejoSettingsView />);
    const never = (await screen.findByRole('radio', { name: 'Never' })) as HTMLInputElement;
    expect(never.checked).toBe(true);
    await act(async () => fireEvent.click(screen.getByRole('radio', { name: /^10/ })));
    await waitFor(() => expect(saveSettings).toHaveBeenLastCalledWith({ settings: { startMode: 'manual', storage: { minFreeBytes: 10 * GB } } }));
    await act(async () => fireEvent.click(screen.getByRole('radio', { name: 'Never' })));
    await waitFor(() => expect(saveSettings).toHaveBeenLastCalledWith({ settings: { startMode: 'manual', storage: undefined } }));
  });

  it('moves only through the confirm, which shows the plan, and reports where the old copy stays', async () => {
    const info = {
      path: '/Volumes/Ext/Git',
      checkedPath: '/Volumes/Ext',
      mountPoint: '/Volumes/Ext',
      online: true,
      fileSystem: 'APFS',
      freeBytes: 500 * GB,
      totalBytes: 1000 * GB,
      removable: true,
      internal: false,
      network: false,
      posixPermissions: true,
      warnings: [],
    };
    const storageMove = vi.fn(async () => ({
      ok: true as const,
      value: { from: '/Users/me/Midnite/Git', to: '/Volumes/Ext/Git', files: 12, bytes: 3 * GB, fsckChecked: 2, manifest: '/Volumes/Ext/Git/.midnite-storage-move.json', oldCopy: '/Users/me/Midnite/Git' },
    }));
    renderWith(
      {
        settings: async () => ({ ok: true, value: { startMode: 'manual' } }),
        storageInspect: async () => ({ ok: true as const, value: info }),
        storageMovePlan: async () => ({
          ok: true as const,
          value: { from: '/Users/me/Midnite/Git', to: '/Volumes/Ext/Git', files: 12, bytes: 3 * GB, moves: ['mirrors', 'forge', 'lfs', 'runner'], stays: [], target: info },
        }),
        storageMove,
      },
      <ForgejoSettingsView />,
    );
    await screen.findByTestId('storage-settings');
    fireEvent.change(screen.getByLabelText('Folder to check'), { target: { value: '/Volumes/Ext/Git' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check' })));
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Move data here…' })));
    expect(await screen.findByText(/from \/Users\/me\/Midnite\/Git/)).toBeTruthy();
    expect(storageMove).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Move data' })));
    await waitFor(() => expect(storageMove).toHaveBeenCalledWith({ root: '/Volumes/Ext/Git' }));
    expect((await screen.findByTestId('storage-moved')).textContent).toMatch(/old copy is still at \/Users\/me\/Midnite\/Git/);
  });
});
