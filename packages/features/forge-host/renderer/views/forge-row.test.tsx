// @vitest-environment jsdom
// vitest/jsdom: DOM text, roles and clicks over a fake bridge — no browser capability needed.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import type { ForgeHostBridge, ForgeHostStatus } from '@midnite/studio-shared';

import { ForgeHostDashboard } from './dashboard-view';
import { ForgejoSettingsView } from './forgejo-settings-view';

const kit = createFrameChrome();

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

const status = (rows: Pick<ForgeHostStatus, 'runtime' | 'forge'>): ForgeHostStatus => ({
  ...rows,
  runners: { state: 'not-set-up', theme: 'D' },
  mirrors: { selected: 0, ok: 0, degraded: 0, failed: 0, pending: 0, lastRunAt: null, interval: 'daily' },
  storage: { roots: [] },
});

describe('the runtime and forge rows (Theme B)', () => {
  it('shows a detected runtime and a running forge, with Stop and Import', async () => {
    const forgeStop = vi.fn(async () => ({ ok: true }) as const);
    const results = [
      { key: 'github.com/a/b', ok: true, detail: 'u' },
      { key: 'github.com/a/c', ok: false, detail: 'Not mirrored yet' },
    ];
    const importMirrors = vi.fn(async () => ({ ok: true as const, value: { results } }));
    const running = status({
      runtime: { state: 'detected', kind: 'apple-container', version: '0.6.0' },
      forge: { state: 'running', url: 'http://127.0.0.1:3939/', port: 3939, version: '15.0.12', owned: false },
    });
    renderWith({ status: async () => ({ ok: true, value: running }), forgeStop, importMirrors }, <ForgeHostDashboard />);
    const forge = await screen.findByTestId('tile-forge');
    expect(screen.getByTestId('tile-runtime').textContent).toBe('Container runtimeApple container 0.6.0 · running');
    expect(forge.textContent).toMatch(/Forgejo 15\.0\.12 at http:\/\/127\.0\.0\.1:3939\//);
    expect(forge.textContent).toMatch(/Started by the other midnite app/);
    fireEvent.click(screen.getByRole('button', { name: 'Import mirrors' }));
    expect((await screen.findByTestId('forge-import-result')).textContent).toMatch(/Imported 1 of 2\.github\.com\/a\/c: Not mirrored yet/);
    // Stop goes through the blast-radius confirm (Theme C): nothing stops until it is confirmed.
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.getByText(/Any CI job running on it now is cancelled/)).toBeTruthy();
    expect(forgeStop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Stop forge' }));
    await waitFor(() => expect(forgeStop).toHaveBeenCalledOnce());
  });

  it('a stopped forge offers Start; a missing runtime shows why', async () => {
    const forgeStart = vi.fn(async () => ({ ok: false, kind: 'error', message: 'No container runtime is running.' }) as const);
    const stopped = status({
      runtime: { state: 'missing', reason: 'Docker is not installed.' },
      forge: { state: 'stopped', startMode: 'manual' },
    });
    renderWith({ status: async () => ({ ok: true, value: stopped }), forgeStart }, <ForgeHostDashboard />);
    expect((await screen.findByTestId('tile-runtime')).textContent).toBe('Container runtimeDocker is not installed.');
    expect(screen.getByTestId('tile-forge').textContent).toMatch(/Stopped\. Starts only from here\./);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect((await screen.findByRole('alert')).textContent).toBe('No container runtime is running.');
  });

  it('starting shows its step; an error shows the retry', async () => {
    const retryAt = new Date(Date.now() + 30_000).toISOString();
    const failing = status({ runtime: { state: 'not-set-up', theme: 'B' }, forge: { state: 'error', message: 'pull failed', retryAt } });
    renderWith({ status: async () => ({ ok: true, value: failing }) }, <ForgeHostDashboard />);
    const forge = await screen.findByTestId('tile-forge');
    expect(forge.textContent).toMatch(/pull failed/);
    expect(forge.textContent).toMatch(/Retrying/);
    expect(screen.getByRole('button', { name: 'Start again' })).toBeTruthy();
  });
});

describe('ForgejoSettingsView', () => {
  it('reads the start mode and saves a change', async () => {
    const saveSettings = vi.fn(async (req: { settings: { startMode: string } }) => ({ ok: true, value: req.settings }) as never);
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }), saveSettings }, <ForgejoSettingsView />);
    const manual = await screen.findByRole('radio', { name: /Manually/ });
    expect((manual as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /While the app is open/ }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ settings: { startMode: 'while-open' } }));
    expect((screen.getByRole('radio', { name: /While the app is open/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('shows the runner sandbox switch off by default and saves it on (Theme E, opt-in)', async () => {
    const saveSettings = vi.fn(async (req: { settings: { startMode: string } }) => ({ ok: true, value: req.settings }) as never);
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }), saveSettings }, <ForgejoSettingsView />);
    const box = (await screen.findByRole('checkbox', { name: /Sandbox the Actions runner \(experimental\)/ })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ settings: { startMode: 'manual', runnerSandbox: true } }));
  });

  it('hides the egress allowlist while the sandbox is off', async () => {
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }) }, <ForgejoSettingsView />);
    await screen.findByRole('checkbox', { name: /Sandbox the Actions runner/ });
    expect(screen.queryByTestId('git-settings-runner-egress')).toBeNull();
  });

  it('edits the per-repo egress allowlist, refusing an IP and saving normalised hosts', async () => {
    const saveSettings = vi.fn(async (req: { settings: { startMode: string } }) => ({ ok: true, value: req.settings }) as never);
    const settings = { startMode: 'manual' as const, runnerSandbox: true, runnerEgress: [{ repo: 'me/app', hosts: ['crates.io'] }] };
    renderWith({ settings: async () => ({ ok: true, value: settings }), saveSettings }, <ForgejoSettingsView />);
    const hosts = (await screen.findByRole('textbox', { name: 'Hosts for repository 1' })) as HTMLTextAreaElement;
    expect(hosts.value).toBe('crates.io');
    fireEvent.change(hosts, { target: { value: 'crates.io\n10.0.0.1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save allowlist' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/10\.0\.0\.1/);
    expect(saveSettings).not.toHaveBeenCalled();
    fireEvent.change(hosts, { target: { value: 'Crates.IO, .static.crates.io' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add repository' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Repository 2' }), { target: { value: 'me/site' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Hosts for repository 2' }), { target: { value: 'pkg.go.dev' } });
    expect(screen.getByTestId('git-settings-runner-egress-effective').textContent).toMatch(/me\/app's own jobs: plus \.static\.crates\.io, crates\.io\. me\/site's own jobs: plus pkg\.go\.dev\.$/);
    fireEvent.click(screen.getByRole('button', { name: 'Save allowlist' }));
    await waitFor(() =>
      expect(saveSettings).toHaveBeenCalledWith({
        settings: {
          ...settings,
          runnerEgress: [
            { repo: 'me/app', hosts: ['crates.io', '.static.crates.io'] },
            { repo: 'me/site', hosts: ['pkg.go.dev'] },
          ],
        },
      }),
    );
  });

  it('rolls back and shows the error when a save fails', async () => {
    const saveSettings = vi.fn(async () => ({ ok: false, kind: 'error', message: 'disk full' }) as const);
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }), saveSettings }, <ForgejoSettingsView />);
    fireEvent.click(await screen.findByRole('radio', { name: /Always/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('disk full');
    expect((screen.getByRole('radio', { name: /Manually/ }) as HTMLInputElement).checked).toBe(true);
  });
});
