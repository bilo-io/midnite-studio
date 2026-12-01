// @vitest-environment jsdom
// vitest/jsdom: DOM text, roles and clicks over a fake bridge — no browser capability needed.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import type { ForgeHostBridge, ForgeHostPickerRow, ForgeHostStatus } from '@midnite/studio-shared';

import { ForgeHostDashboard } from './dashboard-view';
import { MirrorPickerView } from './mirror-picker-view';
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
    expect((await screen.findByTestId('tile-mirrors')).textContent).toMatch(/Scheduled by Midnite Studio/);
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

describe('relativeTime', () => {
  it('reads minutes, hours and days, and passes an unparseable time through', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(relativeTime('2026-12-01T11:59:30Z', now)).toBe('just now');
    expect(relativeTime('2026-12-01T11:00:00Z', now)).toBe('1 hour ago');
    expect(relativeTime('2026-11-28T12:00:00Z', now)).toBe('3 days ago');
    expect(relativeTime('x', now)).toBe('x');
  });
});
