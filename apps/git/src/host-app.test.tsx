// vitest/jsdom: the host's rail and view router over a mock bridge — nothing here needs a real browser.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { moduleOfView, navConfigProblems, suiteShellTestBridge } from '@midnite/studio-frame';
import { capabilitiesFor } from '@midnite/studio-shared';

import { GitHostApp, GIT_PANES } from './host-app';
import { forgeKindOfKey } from './git-forge';
import { GIT_HOST_NAV } from './host-nav';

const STATUS = {
  runtime: { state: 'not-set-up', theme: 'B' },
  forge: { state: 'not-set-up', theme: 'B' },
  runners: { state: 'not-set-up', theme: 'D' },
  mirrors: { selected: 0, ok: 0, degraded: 0, failed: 0, pending: 0, lastRunAt: null, interval: 'daily' },
  storage: { roots: [{ label: 'Mirrors', path: '/m', bytes: null, truncated: false }] },
};

beforeEach(() => {
  window.midniteStudio = suiteShellTestBridge({
    report: {
      logPath: vi.fn().mockResolvedValue({ path: '/tmp/git.log' }),
      bundle: vi.fn().mockResolvedValue({ text: 'boot' }),
      ghStatus: vi.fn().mockResolvedValue({ reason: 'ready', binPath: '/usr/bin/gh', hint: '' }),
      onOpen: () => () => undefined,
    },
    forgeHost: {
      status: vi.fn().mockResolvedValue({ ok: true, value: STATUS }),
      picker: vi.fn().mockResolvedValue({ ok: true, value: { rows: [], interval: 'daily', root: '/m' } }),
    },
  }) as unknown as typeof window.midniteStudio;
});

afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
});

describe('Midnite Git nav', () => {
  it('has a sound config, the host and forge groups, and a pane for every group', () => {
    expect(navConfigProblems(GIT_HOST_NAV)).toEqual([]);
    expect(GIT_HOST_NAV.groups?.map((g) => g.id)).toEqual(['git', 'forge']);
    for (const group of GIT_HOST_NAV.groups ?? []) {
      expect(GIT_PANES[group.id]).toBeTypeOf('function');
      for (const view of group.views) expect(moduleOfView(GIT_HOST_NAV, view.id)).toBe(group.id);
    }
  });
});

describe('Midnite Git host', () => {
  it('opens on the dashboard and reaches the mirror picker from the rail and the mirrors tile', async () => {
    render(<GitHostApp />);
    const rail = screen.getByRole('navigation', { name: 'Views' });
    for (const label of ['Host', 'Mirrors', 'Runs', 'Pull requests', 'Checks', 'Issues']) expect(within(rail).getByRole('link', { name: label })).toBeDefined();
    expect(await screen.findByTestId('git-host-dashboard')).toBeDefined();
    fireEvent.click(await screen.findByTestId('tile-mirrors'));
    expect(await screen.findByTestId('git-mirror-picker')).toBeDefined();
  });

  it('shows the forge feature’s view once a mirror is chosen, and a prompt until then', async () => {
    window.midniteStudio = suiteShellTestBridge({
      report: { logPath: vi.fn(), bundle: vi.fn(), ghStatus: vi.fn(), onOpen: () => () => undefined },
      forge: { runs: vi.fn().mockResolvedValue({ runs: [], source: 'none' }), workflows: vi.fn().mockResolvedValue([]), pulls: vi.fn().mockResolvedValue({ pulls: [], source: 'none' }) },
      forgeHost: {
        status: vi.fn().mockResolvedValue({ ok: true, value: STATUS }),
        picker: vi.fn().mockResolvedValue({
          ok: true,
          value: { rows: [{ key: 'github.com/me/app', host: 'github.com', owner: 'me', repo: 'app', url: 'https://github.com/me/app.git', source: 'added', selected: true, private: false }], interval: 'daily', root: '/m' },
        }),
      },
    }) as unknown as typeof window.midniteStudio;
    render(<GitHostApp />);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Views' })).getByRole('link', { name: 'Pull requests' }));
    expect(await screen.findByTestId('forge-no-repo')).toBeDefined();
    const select = (await screen.findByRole('option', { name: 'github.com/me/app' })).closest('select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'github.com/me/app' } });
    expect(screen.queryByTestId('forge-no-repo')).toBeNull();
  });
});

describe('Midnite Git Issues', () => {
  it('shows the tasks feature’s issue list for the chosen mirror, reading its remotes from main', async () => {
    const cli = { reason: 'ready', binPath: null, hint: '' };
    const remotes = vi.fn().mockResolvedValue([
      { name: 'origin', fetchUrl: 'https://github.com/me/app.git', pushUrl: 'https://github.com/me/app.git', forge: { kind: 'github', host: 'github.com', owner: 'me', repo: 'app' } },
    ]);
    const issue = { id: 'I1', number: 7, title: 'Mirror the wiki too', state: 'open', author: 'me', labels: [], assignees: [], updatedAt: '2026-12-01T00:00:00Z', createdAt: null, url: 'https://github.com/me/app/issues/7', milestone: null };
    window.midniteStudio = suiteShellTestBridge({
      report: { logPath: vi.fn(), bundle: vi.fn(), ghStatus: vi.fn(), onOpen: () => () => undefined },
      remotes: { list: remotes },
      forge: {
        issues: vi.fn().mockResolvedValue({ cli, issues: [issue], disabled: false, error: null }),
        subscribe: vi.fn(),
        unsubscribe: vi.fn(),
        onChanged: () => () => undefined,
      },
      forgeAccounts: { capabilities: vi.fn().mockResolvedValue(capabilitiesFor('github')) },
      forgeProject: { list: vi.fn().mockResolvedValue({ cli, projects: [], error: null, kind: 'ok' }) },
      forgeHost: {
        status: vi.fn().mockResolvedValue({ ok: true, value: STATUS }),
        picker: vi.fn().mockResolvedValue({
          ok: true,
          value: { rows: [{ key: 'github.com/me/app', host: 'github.com', owner: 'me', repo: 'app', url: 'https://github.com/me/app.git', source: 'added', selected: true, private: false }], interval: 'daily', root: '/m' },
        }),
      },
    }) as unknown as typeof window.midniteStudio;
    render(<GitHostApp />);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Views' })).getByRole('link', { name: 'Issues' }));
    const select = (await screen.findByRole('option', { name: 'github.com/me/app' })).closest('select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'github.com/me/app' } });
    expect(await screen.findByText('Mirror the wiki too', {}, { timeout: 4000 })).toBeDefined();
    expect(remotes).toHaveBeenCalledWith({ repoId: 'github.com/me/app' });
  });
});

describe('forgeKindOfKey', () => {
  it('reads the forge kind off the mirror key’s host', () => {
    expect(forgeKindOfKey('github.com/a/b')).toBe('github');
    expect(forgeKindOfKey('127.0.0.1:3000/a/b')).toBe('forgejo');
    expect(forgeKindOfKey('example.com/a/b')).toBeNull();
    expect(forgeKindOfKey(null)).toBeNull();
  });
});
