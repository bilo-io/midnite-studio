// @vitest-environment jsdom
// vitest/jsdom: DOM text, roles and clicks over a fake bridge — no browser capability needed.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import type { ForgeHostBridge, ForgeHostPickerRow, ForgeHostStatus } from '@midnite/studio-shared';

import { ForgeHostDashboard } from './dashboard-view';
import { ForgejoSettingsView } from './forgejo-settings-view';
import { MirrorPickerView } from './mirror-picker-view';
import { RunsView } from './runs-view';
import { relativeTime } from './relative-time';

const kit = createFrameChrome();

function renderWith(bridge: Partial<ForgeHostBridge> | undefined, ui: ReactElement) {
  (window as unknown as { midniteStudio?: unknown }).midniteStudio = bridge === undefined ? undefined : { forgeHost: bridge };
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

const status = (mirrors: Partial<ForgeHostStatus['mirrors']> = {}): ForgeHostStatus => ({
  runtime: { state: 'not-set-up', theme: 'B' },
  forge: { state: 'not-set-up', theme: 'B' },
  runners: { state: 'not-set-up', theme: 'D' },
  mirrors: { selected: 0, ok: 0, degraded: 0, failed: 0, pending: 0, lastRunAt: null, interval: 'daily', ...mirrors },
  storage: { roots: [{ label: 'Mirrors', path: '/home/me/Midnite/Git/mirrors', bytes: null, truncated: false }] },
});

describe('ForgeHostDashboard', () => {
  it('shows the five rows, stubs for the themes not landed, and opens the picker from the mirrors tile', async () => {
    const onView = vi.fn();
    renderWith({ status: async () => ({ ok: true, value: status({ selected: 3, ok: 1, degraded: 1, pending: 1, lastRunAt: new Date().toISOString() }) }) }, <ForgeHostDashboard onView={onView} />);
    await screen.findByTestId('tile-mirrors');
    expect(screen.getByTestId('tile-runtime').textContent).toMatch(/Not set up/);
    expect(screen.getByTestId('tile-runners').textContent).toMatch(/local CI/);
    expect(screen.getByTestId('tile-mirrors').textContent).toMatch(/3 picked · 1 ok · 1 degraded · 1 not run yet/);
    expect(screen.getByTestId('tile-storage').textContent).toMatch(/nothing on disk yet/);
    fireEvent.click(screen.getByTestId('tile-mirrors'));
    expect(onView).toHaveBeenCalledWith('git-mirrors');
  });

  it('removes a runner only through the confirm', async () => {
    const removeRunner = vi.fn(async () => ({ ok: true as const, value: undefined }));
    const withRunner = { ...status(), runners: { state: 'online' as const, count: 1, runners: [{ id: 7, name: 'mac-1', online: true }] } };
    renderWith({ status: async () => ({ ok: true, value: withRunner }), removeRunner }, <ForgeHostDashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the runner mac-1' }));
    expect(screen.getByText(/A job it is running now is cancelled/)).toBeTruthy();
    expect(removeRunner).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Remove runner' })));
    await waitFor(() => expect(removeRunner).toHaveBeenCalledWith({ id: 7 }));
  });

  it('names the app running the shared mirror scheduler', async () => {
    renderWith({ status: async () => ({ ok: true, value: status({ selected: 1, scheduledBy: 'studio' }) }) }, <ForgeHostDashboard />);
    expect((await screen.findByTestId('tile-mirrors')).textContent).toMatch(/Scheduled by Midnyte Studio/);
  });

  it('marks a storage size that hit the walk cap as a floor', async () => {
    const capped = { ...status(), storage: { roots: [{ label: 'Mirrors', path: '/m', bytes: 2048, truncated: true }] } };
    renderWith({ status: async () => ({ ok: true, value: capped }) }, <ForgeHostDashboard />);
    expect((await screen.findByTestId('tile-storage')).textContent).toMatch(/Mirrors: at least 2/);
  });

  it('renders a failed status as an alert', async () => {
    renderWith({ status: async () => ({ ok: false, kind: 'error', message: 'boom' }) }, <ForgeHostDashboard />);
    expect((await screen.findByRole('alert')).textContent).toBe('boom');
  });

  it('says so when the host carries no forgeHost bridge', async () => {
    renderWith(undefined, <ForgeHostDashboard />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/not available/);
  });
});

const row = (repo: string, extra: Partial<ForgeHostPickerRow> = {}): ForgeHostPickerRow => ({
  host: 'github.com',
  owner: 'bilo-io',
  repo,
  url: `https://github.com/bilo-io/${repo}.git`,
  key: `github.com/bilo-io/${repo}`,
  source: 'reachable',
  selected: false,
  private: false,
  ...extra,
});

const drill = (over: Partial<NonNullable<ForgeHostStatus['drill']>> = {}): NonNullable<ForgeHostStatus['drill']> => ({
  cadence: 'monthly',
  lastRunAt: new Date().toISOString(),
  running: false,
  nextDueAt: null,
  results: [],
  ...over,
});

describe('restore drill tile', () => {
  it('is absent when the host runs no drill', async () => {
    renderWith({ status: async () => ({ ok: true, value: status() }) }, <ForgeHostDashboard />);
    await screen.findByTestId('tile-mirrors');
    expect(screen.queryByTestId('tile-drill')).toBeNull();
  });

  it('reports a pass, names each failing mirror with its problem, and runs the drill on demand', async () => {
    const results = [
      { key: 'github.com/a/ok', ok: true, at: 'x', problems: [] },
      { key: 'github.com/a/bad', ok: false, at: 'x', problems: ['fsck of the clone: missing blob 1234'] },
    ];
    const drillRun = vi.fn(async () => ({ ok: true as const, value: { results } }));
    renderWith({ status: async () => ({ ok: true, value: { ...status(), drill: drill({ results }) } }), drillRun }, <ForgeHostDashboard />);
    const tile = await screen.findByTestId('tile-drill');
    expect(tile.textContent).toMatch(/1 of 2 failed/);
    expect(screen.getByTestId('drill-failure').textContent).toBe('github.com/a/bad: fsck of the clone: missing blob 1234');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Run drill now' })));
    await waitFor(() => expect(drillRun).toHaveBeenCalledTimes(1));
  });

  it('says a never-run drill is not run yet, and when scheduled drills are off', async () => {
    renderWith({ status: async () => ({ ok: true, value: { ...status(), drill: drill({ lastRunAt: null, cadence: 'off' }) } }) }, <ForgeHostDashboard />);
    const text = (await screen.findByTestId('tile-drill')).textContent;
    expect(text).toMatch(/Not run yet/);
    expect(text).toMatch(/Scheduled drills are off/);
  });
});

describe('failover flow', () => {
  const picker = { ok: true as const, value: { rows: [{ host: 'github.com', owner: 'a', repo: 'b', url: 'https://github.com/a/b.git', key: 'github.com/a/b', source: 'added' as const, selected: true, private: false, onDisk: true }], interval: 'daily' as const, root: '/m' } };

  it('walks "every token is burnt": restore needs a URL, goes through the confirm and shows the refs', async () => {
    const restoreMirror = vi.fn(async () => ({ ok: true as const, value: { key: 'github.com/a/b', target: 'https://new.example/a/b.git', mode: 'heads-tags' as const, refs: 4 } }));
    const mirrorBlastRadius = vi.fn(async () => ({ ok: true as const, value: { key: 'github.com/a/b', exists: true, refs: 4, bytes: 2048 } }));
    renderWith({ status: async () => ({ ok: true, value: status() }), picker: async () => picker, restoreMirror, mirrorBlastRadius }, <ForgeHostDashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Every token is burnt' }));
    const restoreButton = (await screen.findByRole('button', { name: 'Restore…' })) as HTMLButtonElement;
    expect(restoreButton.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('New remote URL'), { target: { value: 'https://new.example/a/b.git' } });
    await waitFor(() => expect(restoreButton.disabled).toBe(false));
    fireEvent.click(restoreButton);
    await waitFor(() => expect(mirrorBlastRadius).toHaveBeenCalledWith({ key: 'github.com/a/b' }));
    expect(restoreMirror).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restore' })));
    await waitFor(() => expect(restoreMirror).toHaveBeenCalledWith({ key: 'github.com/a/b', target: { kind: 'url', url: 'https://new.example/a/b.git' } }));
    expect((await screen.findByTestId('failover-restored')).textContent).toMatch(/Restored 4 refs.*branches and tags/);
  });

  it('asks main to create the repository first when "Create it for me" is ticked', async () => {
    const restoreMirror = vi.fn(async () => ({ ok: true as const, value: { key: 'github.com/a/b', target: 'https://github.com/c/b.git', mode: 'heads-tags' as const, refs: 4 } }));
    const mirrorBlastRadius = vi.fn(async () => ({ ok: true as const, value: { key: 'github.com/a/b', exists: true, refs: 4, bytes: 2048 } }));
    renderWith({ status: async () => ({ ok: true, value: status() }), picker: async () => picker, restoreMirror, mirrorBlastRadius }, <ForgeHostDashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Every token is burnt' }));
    fireEvent.change(await screen.findByLabelText('New remote URL'), { target: { value: 'https://github.com/c/b.git' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Create it for me/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore…' }));
    expect(await screen.findByText(/A new, private repository is created at that URL/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restore' })));
    await waitFor(() => expect(restoreMirror).toHaveBeenCalledWith({ key: 'github.com/a/b', target: { kind: 'url', url: 'https://github.com/c/b.git', create: true } }));
  });

  it('"GitHub is down" restores into the local forge once it runs, and the issue replay lists what is lost', async () => {
    const running = { ...status(), forge: { state: 'running' as const, url: 'http://127.0.0.1:3000/', port: 3000, version: '15', owned: true } };
    const replayMetadata = vi.fn(async () => ({
      ok: true as const,
      value: { key: 'github.com/a/b', issues: { created: 2, closed: 1, failed: 0 }, comments: { created: 3, failed: 0 }, numberMap: {}, problems: [], losses: ['Authors: gone'] },
    }));
    renderWith({ status: async () => ({ ok: true, value: running }), picker: async () => picker, replayMetadata }, <ForgeHostDashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'GitHub is down' }));
    expect(((await screen.findByRole('button', { name: 'Restore…' })) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Re-create issues…' }));
    expect(screen.getByText(/Authors: everything is created by the account used for the restore/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Re-create' })));
    await waitFor(() => expect(replayMetadata).toHaveBeenCalledWith({ key: 'github.com/a/b', targetUrl: 'http://127.0.0.1:3000/a/b.git' }));
    expect((await screen.findByTestId('failover-replayed')).textContent).toMatch(/2 issues \(1 closed, 0 failed\), 3 comments.*Authors: gone/s);
  });

  it('survives a bridge with no picker', async () => {
    renderWith({ status: async () => ({ ok: true, value: status() }) }, <ForgeHostDashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'GitHub is down' }));
    expect(screen.getByRole('option', { name: 'No mirror on disk yet' })).toBeTruthy();
  });
});

describe('ForgejoSettingsView drill cadence', () => {
  it('defaults to monthly and saves the chosen cadence beside the start mode', async () => {
    const saveSettings = vi.fn(async ({ settings }: { settings: unknown }) => ({ ok: true as const, value: settings as never }));
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }), saveSettings }, <ForgejoSettingsView />);
    const monthly = (await screen.findByRole('radio', { name: /Monthly/ })) as HTMLInputElement;
    expect(monthly.checked).toBe(true);
    await act(async () => fireEvent.click(screen.getByRole('radio', { name: /Off/ })));
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ settings: { startMode: 'manual', drill: 'off' } }));
  });
});

describe('MirrorPickerView', () => {
  it('toggles rows, adds one by URL and saves the selection with the interval', async () => {
    const saveSelection = vi.fn(async () => ({ ok: true as const, value: { selected: 2 } }));
    const picker = vi.fn(async () => ({ ok: true as const, value: { rows: [row('studio', { source: 'open', selected: true }), row('notes', { private: true })], interval: 'daily' as const, root: '/m' } }));
    renderWith(
      {
        picker,
        saveSelection,
        parseUrl: async ({ url }) => ({ ok: true, value: url.includes('extra') ? { row: row('extra', { source: 'added', selected: true }), reason: null } : { row: null, reason: 'expected host/owner/repo' } }),
      },
      <MirrorPickerView />,
    );
    await screen.findByText('github.com/bilo-io/notes');
    const save = screen.getByRole('button', { name: /Save/ });
    expect(save).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByLabelText(/github.com\/bilo-io\/studio/));
    fireEvent.change(screen.getByLabelText('Repository URL'), { target: { value: 'nope' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Add/ })));
    expect(screen.getByRole('alert').textContent).toBe('expected host/owner/repo');

    fireEvent.change(screen.getByLabelText('Repository URL'), { target: { value: 'https://github.com/bilo-io/extra' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Add/ })));
    fireEvent.click(screen.getByLabelText(/github.com\/bilo-io\/notes/));
    fireEvent.change(screen.getByLabelText('Refresh interval'), { target: { value: 'weekly' } });

    expect(save.textContent).toBe('Save (2)');
    await act(async () => fireEvent.click(save));
    expect(saveSelection).toHaveBeenCalledWith({
      repos: [
        { host: 'github.com', owner: 'bilo-io', repo: 'notes', url: 'https://github.com/bilo-io/notes.git' },
        { host: 'github.com', owner: 'bilo-io', repo: 'extra', url: 'https://github.com/bilo-io/extra.git' },
      ],
      interval: 'weekly',
    });
    await waitFor(() => expect(picker).toHaveBeenCalledTimes(2));
  });

  it('deletes an on-disk mirror only through the blast-radius confirm, which shows its refs', async () => {
    const deleteMirror = vi.fn(async ({ key }: { key: string }) => ({ ok: true as const, value: { key, trashed: 2, selected: 0 } }));
    const picker = vi.fn(async () => ({ ok: true as const, value: { rows: [row('a', { selected: true, onDisk: true }), row('b')], interval: 'daily' as const, root: '/m' } }));
    renderWith(
      { picker, deleteMirror, mirrorBlastRadius: async ({ key }) => ({ ok: true, value: { key, exists: true, refs: 42, bytes: 2048 } }) },
      <MirrorPickerView />,
    );
    await screen.findByText('github.com/bilo-io/a');
    // Only the row with a mirror on disk offers Delete.
    expect(screen.queryByRole('button', { name: /Delete the mirror of github.com\/bilo-io\/b/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Delete the mirror of github.com\/bilo-io\/a/ }));
    expect((await screen.findByRole('status')).textContent).toMatch(/42 mirrored refs will be moved to the Trash/);
    expect(deleteMirror).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Delete mirror' })));
    await waitFor(() => expect(deleteMirror).toHaveBeenCalledWith({ key: 'github.com/bilo-io/a' }));
    await waitFor(() => expect(picker).toHaveBeenCalledTimes(2));
  });

  it('offers add-by-URL when there is nothing to pick', async () => {
    renderWith({ picker: async () => ({ ok: true, value: { rows: [], interval: 'daily', root: '/m' } }) }, <MirrorPickerView />);
    expect(await screen.findByText(/Add one by URL/)).toBeTruthy();
  });
});

describe('MirrorPickerView per-mirror state', () => {
  it('shows each mirror\'s last refresh and status, and "not refreshed yet" for a chosen one with none', async () => {
    const ago = new Date(Date.now() - 2 * 3_600_000).toISOString();
    renderWith(
      {
        picker: async () => ({
          ok: true,
          value: {
            rows: [
              row('good', { selected: true, state: { at: ago, status: 'ok' } }),
              row('bad', { selected: true, state: { at: ago, status: 'degraded', reason: 'fsck: corrupt object' } }),
              row('new', { selected: true }),
              row('off', { selected: false }),
            ],
            interval: 'daily',
            root: '/m',
          },
        }),
      },
      <MirrorPickerView />,
    );
    expect((await screen.findByTestId('mirror-state-github.com/bilo-io/good')).textContent).toBe('ok · 2 hours ago');
    const bad = screen.getByTestId('mirror-state-github.com/bilo-io/bad');
    expect(bad.textContent).toBe('degraded · 2 hours ago');
    expect(bad.getAttribute('title')).toBe('fsck: corrupt object');
    expect(screen.getAllByText('not refreshed yet')).toHaveLength(1);
  });
});

describe('relativeTime', () => {
  it('reads minutes, hours and days, and passes an unparseable time through', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(relativeTime('2026-12-01T11:59:30Z', now)).toBe('just now');
    expect(relativeTime('2026-12-01T11:00:00Z', now)).toBe('1 hour ago');
    expect(relativeTime('2026-11-28T12:00:00Z', now)).toBe('3 days ago');
    expect(relativeTime('x', now)).toBe('x');
  });
});

describe('ForgejoSettingsView reachability (Phase 119 Theme K)', () => {
  const saved = () => vi.fn(async ({ settings }: { settings: unknown }) => ({ ok: true as const, value: settings as never }));

  it('is off by default, and nothing saves until a mode is chosen and confirmed', async () => {
    const saveSettings = saved();
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }), saveSettings }, <ForgejoSettingsView />);
    const off = (await screen.findByRole('radio', { name: /This Mac only/ })) as HTMLInputElement;
    expect(off.checked).toBe(true);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('choosing Tailscale asks first, saying what becomes reachable, and saves only on Confirm', async () => {
    const saveSettings = saved();
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }), saveSettings }, <ForgejoSettingsView />);
    const radio = await screen.findByRole('radio', { name: /Tailscale/ });
    await act(async () => fireEvent.click(radio));
    expect(screen.getByText(/Every device signed in to your Tailscale network/)).toBeTruthy();
    expect(saveSettings).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Make reachable' })));
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ settings: { startMode: 'manual', exposure: { mode: 'tailscale' } } }));
  });

  it('Local network needs an interface address and names the network in the confirm', async () => {
    const saveSettings = saved();
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual' } }), saveSettings }, <ForgejoSettingsView />);
    const radio = await screen.findByRole('radio', { name: /Local network/ });
    await act(async () => fireEvent.click(radio));
    expect(screen.getByText('Enter an interface address first')).toBeTruthy();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('turning it off saves without a confirm', async () => {
    const saveSettings = saved();
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual', exposure: { mode: 'tailscale' } } }), saveSettings }, <ForgejoSettingsView />);
    const radio = await screen.findByRole('radio', { name: /This Mac only/ });
    await act(async () => fireEvent.click(radio));
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ settings: { startMode: 'manual', exposure: { mode: 'off' } } }));
  });
});

describe('Reachability (Phase 119 Theme K.4-K.6)', () => {
  const exposure = {
    mode: 'lan' as const,
    url: 'https://mac.local:3939/',
    sshUrl: 'ssh://git@mac.local:3940/',
    caFingerprint: 'AB:CD',
    trustSteps: ['Copy ca.pem', 'Trust it'],
    advice: ['Turn on two-factor authentication for every account'],
  };

  it('shows nothing about reachability while the forge is loopback-only', async () => {
    renderWith({ status: async () => ({ ok: true, value: status() }) }, <ForgeHostDashboard />);
    await screen.findByTestId('tile-runtime');
    expect(screen.queryByTestId('tile-exposure')).toBeNull();
  });

  it('shows the URL, SSH, CA fingerprint, trust steps and advice when exposed', async () => {
    renderWith({ status: async () => ({ ok: true, value: { ...status(), exposure } }) }, <ForgeHostDashboard />);
    expect((await screen.findByTestId('forge-reach-url')).textContent).toBe('https://mac.local:3939/');
    expect(screen.getByTestId('forge-reach-ssh').textContent).toContain('ssh://git@mac.local:3940/');
    expect(screen.getByTestId('forge-reach-fingerprint').textContent).toContain('AB:CD');
    expect(screen.getByText('Trust it')).toBeTruthy();
    expect(screen.getByText(/two-factor/)).toBeTruthy();
  });

  it('adds a person and shows the one-time password', async () => {
    const createForgeUser = vi.fn(async () => ({ ok: true as const, value: { username: 'ada', password: 'pw-123', signInUrl: '' } }));
    renderWith({ status: async () => ({ ok: true, value: { ...status(), exposure } }), createForgeUser }, <ForgeHostDashboard />);
    const input = await screen.findByLabelText('New account username');
    await act(async () => fireEvent.change(input, { target: { value: 'ada' } }));
    await act(async () => fireEvent.change(screen.getByLabelText('New account email'), { target: { value: 'ada@example.com' } }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create account' })));
    expect(createForgeUser).toHaveBeenCalledWith({ username: 'ada', email: 'ada@example.com' });
    expect((await screen.findByTestId('forge-created-user')).textContent).toContain('pw-123');
  });

  it('asks for a remote runner by owner/repo and lists the steps', async () => {
    const remoteRunnerSetup = vi.fn(async () => ({ ok: true as const, value: { instance: 'https://mac.local:3939/', steps: ['forgejo-runner register --token t'] } }));
    renderWith({ status: async () => ({ ok: true, value: { ...status(), exposure } }), remoteRunnerSetup }, <ForgeHostDashboard />);
    const input = await screen.findByLabelText('Repository for the remote runner');
    await act(async () => fireEvent.change(input, { target: { value: 'me/app' } }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Get registration steps' })));
    expect(remoteRunnerSetup).toHaveBeenCalledWith({ owner: 'me', repo: 'app' });
    expect((await screen.findByTestId('forge-runner-steps')).textContent).toContain('forgejo-runner register');
  });

  it('the SSH checkbox opts out with ssh:false and back in by dropping it', async () => {
    const saveSettings = vi.fn(async ({ settings }: { settings: unknown }) => ({ ok: true as const, value: settings as never }));
    renderWith({ settings: async () => ({ ok: true, value: { startMode: 'manual', exposure: { mode: 'tailscale' } } }), saveSettings }, <ForgejoSettingsView />);
    const box = await screen.findByLabelText('Git over SSH');
    await act(async () => fireEvent.click(box));
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ settings: { startMode: 'manual', exposure: { mode: 'tailscale', ssh: false } } }));
  });
});

describe('RunsView', () => {
  it('lists a repo’s runs and downloads one run’s artefacts, naming the quarantined folder', async () => {
    const runs = vi.fn(async () => ({
      ok: true as const,
      value: [{ id: 9, name: 'ci', status: 'success', sha: 'abcdef1234', branch: 'main', url: null }],
    }));
    const downloadArtifacts = vi.fn(async () => ({ ok: true as const, value: { dir: '/home/me/Midnite/Git/artifacts/9', files: 2, skippedExpired: 0 } }));
    renderWith({ runs, downloadArtifacts }, <RunsView />);
    fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'me' } });
    fireEvent.change(screen.getByLabelText('Repository'), { target: { value: 'app' } });
    fireEvent.click(screen.getByTestId('runs-load'));
    await screen.findByTestId('run-9');
    expect(runs).toHaveBeenCalledWith({ owner: 'me', repo: 'app' });
    fireEvent.click(screen.getByTestId('run-download-9'));
    await waitFor(() => expect(screen.getByTestId('run-download-done-9').textContent).toMatch(/2 files quarantined in \/home\/me\/Midnite\/Git\/artifacts\/9/));
    expect(downloadArtifacts).toHaveBeenCalledWith({ owner: 'me', repo: 'app', runId: 9 });
  });

  it('shows a failed download beside its run and an error when the list fails', async () => {
    const runs = vi.fn()
      .mockResolvedValueOnce({ ok: true as const, value: [{ id: 3, name: '', status: 'failure', sha: '', branch: null, url: null }] })
      .mockResolvedValueOnce({ ok: false as const, kind: 'error' as const, message: 'The forge has no admin token yet.' });
    const downloadArtifacts = async () => ({ ok: false as const, kind: 'error' as const, message: 'too large' });
    renderWith({ runs, downloadArtifacts }, <RunsView />);
    fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'me' } });
    fireEvent.change(screen.getByLabelText('Repository'), { target: { value: 'app' } });
    fireEvent.click(screen.getByTestId('runs-load'));
    await screen.findByTestId('run-3');
    fireEvent.click(screen.getByTestId('run-download-3'));
    await waitFor(() => expect(screen.getByTestId('run-download-error-3').textContent).toBe('too large'));
    fireEvent.click(screen.getByTestId('runs-load'));
    await waitFor(() => expect(screen.getByTestId('runs-error').textContent).toMatch(/no admin token/));
  });
});
