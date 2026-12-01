// vitest/jsdom: the host's rail and view router over a mock bridge — nothing here needs a real browser.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { moduleOfView, navConfigProblems, suiteShellTestBridge } from '@midnite/studio-frame';

import { GitHostApp, GIT_PANES } from './host-app';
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
  it('has a sound config, one group, and a pane for every group', () => {
    expect(navConfigProblems(GIT_HOST_NAV)).toEqual([]);
    expect(GIT_HOST_NAV.groups?.map((g) => g.id)).toEqual(['git']);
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
    for (const label of ['Host', 'Mirrors']) expect(within(rail).getByRole('link', { name: label })).toBeDefined();
    expect(await screen.findByTestId('git-host-dashboard')).toBeDefined();
    fireEvent.click(await screen.findByTestId('tile-mirrors'));
    expect(await screen.findByTestId('git-mirror-picker')).toBeDefined();
  });
});
