import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { GraphView } from '@midnite/studio-frame/graph';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';

/**
 * Migrated from `e2e/graph-selection.spec.ts` (Phase 116 Theme C, wave 2b): the selection halo
 * and the ways a selection ends. Pure DOM (attributes, `data-graph-glow` groups, roles), so they
 * run under jsdom through the real mock bridge. The three that stay in Playwright (lane-hue row
 * tint, lane-tinted ink, and the Gravatar-free paint) read `getComputedStyle` off the real stylesheet.
 */
const AUTHORS = [
  { name: 'Ada Lovelace', email: 'ada@example.com' },
  { name: 'Grace Hopper', email: 'grace@example.com' },
];

const sha = (i: number) => `${i}`.padStart(40, 'a');

const commit = (i: number, parents: string[], subject: string) => {
  const author = AUTHORS[i % AUTHORS.length]!;
  return {
    sha: sha(i),
    parents,
    authorName: author.name,
    authorEmail: author.email,
    authorDate: 1_787_000_000 - i * 3600,
    committerDate: 1_787_000_000 - i * 3600,
    subject,
    refs: [],
  };
};

/**
 * Two lanes that run alongside each other for several rows.
 *
 * The highlight's whole claim is that it follows the BRANCH, so the fixture has
 * to contain rows that share the selection's lane and rows that do not — a
 * single-lane history would light up entirely whatever the rule was.
 */
const GRAPH_ROWS = [
  {
    row: 0,
    lane: 0,
    colorIdx: 0,
    through: [],
    laneCount: 2,
    edges: [
      { fromLane: 0, toLane: 0, type: 'branch', colorIdx: 0 },
      { fromLane: 0, toLane: 0, type: 'merge', colorIdx: 0 },
      { fromLane: 0, toLane: 1, type: 'merge', colorIdx: 1 },
    ],
    commit: commit(0, [sha(1), sha(2)], 'feat(graph): merge the feature branch'),
  },
  {
    row: 1,
    lane: 1,
    colorIdx: 1,
    through: [],
    laneCount: 2,
    edges: [
      { fromLane: 0, toLane: 0, type: 'straight', colorIdx: 0 },
      { fromLane: 1, toLane: 1, type: 'branch', colorIdx: 1 },
      { fromLane: 1, toLane: 1, type: 'merge', colorIdx: 1 },
    ],
    commit: commit(1, [sha(2)], 'feat(graph): resizable columns'),
  },
  {
    row: 2,
    lane: 1,
    colorIdx: 1,
    through: [],
    laneCount: 2,
    edges: [
      { fromLane: 0, toLane: 0, type: 'straight', colorIdx: 0 },
      { fromLane: 1, toLane: 1, type: 'branch', colorIdx: 1 },
      { fromLane: 1, toLane: 1, type: 'merge', colorIdx: 1 },
    ],
    commit: commit(2, [sha(3)], 'fix(graph): lane recycling off by one'),
  },
  {
    row: 3,
    lane: 0,
    colorIdx: 0,
    through: [],
    laneCount: 2,
    edges: [
      { fromLane: 0, toLane: 0, type: 'branch', colorIdx: 0 },
      { fromLane: 1, toLane: 0, type: 'branch', colorIdx: 1 },
      { fromLane: 0, toLane: 0, type: 'merge', colorIdx: 0 },
    ],
    commit: commit(3, [sha(4)], 'chore: the commit both lanes came from'),
  },
  {
    row: 4,
    lane: 0,
    colorIdx: 0,
    through: [],
    laneCount: 1,
    edges: [{ fromLane: 0, toLane: 0, type: 'branch', colorIdx: 0 }],
    commit: commit(4, [], 'initial commit'),
  },
];

const REFS = [
  {
    name: 'main',
    fullName: 'refs/heads/main',
    kind: 'localBranch',
    sha: sha(0),
    upstream: { name: 'origin/main', ahead: 0, behind: 0, gone: false },
    isHead: true,
    worktreePath: null,
  },
  {
    name: 'feat/lane-highlight',
    fullName: 'refs/heads/feat/lane-highlight',
    kind: 'localBranch',
    sha: sha(1),
    upstream: null,
    isHead: false,
    worktreePath: null,
  },
];

const selectionFixtures: MockFixtures = { ...fixtures, graphRows: GRAPH_ROWS, refs: REFS };

const open = () =>
  renderView(<GraphView />, {
    fixtures: selectionFixtures,
    uiState: { selectedRepoId: 'repo-1', activeView: 'graph', graphSelection: null },
  });

/** The graph row — an open panel repeats the subject in its message. */
const rowFor = (subject: string) => {
  const row = screen
    .getAllByRole('row')
    .find((candidate) => (candidate.textContent ?? '').includes(subject));
  if (!row) throw new Error(`no row for ${subject}`);
  return row;
};

const RESIZABLE = 'feat(graph): resizable columns';

afterEach(() => {
  cleanup();
  useUiStore.setState({ graphSelection: null });
});

describe('commit selection colour', () => {
  it('haloes every row on the branch, and only that branch', async () => {
    open();
    await waitFor(() => rowFor(RESIZABLE));

    expect(document.querySelectorAll('[data-graph-glow]').length).toBe(0);

    // Row 1 sits on lane 1, and so does row 2.
    fireEvent.click(rowFor(RESIZABLE));

    await waitFor(() => {
      const onLane = rowFor('fix(graph): lane recycling off by one');
      expect(onLane.querySelectorAll('[data-graph-glow] circle')).toHaveLength(1);
    });
    const onLane = rowFor('fix(graph): lane recycling off by one');
    expect(onLane.querySelector('[data-graph-rail]')?.getAttribute('class')).toMatch(/graph-rail-glow/);

    // The initial commit is lane 0 alone: no lane-1 edge passes through it.
    const offLane = rowFor('initial commit');
    expect(offLane.querySelectorAll('[data-graph-glow] circle')).toHaveLength(0);
    expect(offLane.querySelectorAll('[data-graph-glow] line, [data-graph-glow] path')).toHaveLength(0);
    expect(offLane.querySelector('[data-graph-rail]')?.getAttribute('class') ?? '').not.toMatch(/graph-rail-glow/);

    // Selecting across to lane 0 moves the whole halo with it.
    fireEvent.click(rowFor('initial commit'));
    await waitFor(() => {
      expect(rowFor('initial commit').querySelectorAll('[data-graph-glow] circle')).toHaveLength(1);
      expect(rowFor('fix(graph): lane recycling off by one').querySelectorAll('[data-graph-glow] circle')).toHaveLength(0);
    });
  });
});

describe('deselecting a commit', () => {
  it('the close button clears the selection and hides the detail panel', async () => {
    open();
    await waitFor(() => rowFor(RESIZABLE));

    fireEvent.click(rowFor(RESIZABLE));
    await waitFor(() => expect(rowFor(RESIZABLE).getAttribute('aria-selected')).toBe('true'));
    const close = await screen.findByRole('button', { name: 'Close' });

    fireEvent.click(close);

    await waitFor(() => expect(rowFor(RESIZABLE).getAttribute('aria-selected')).toBe('false'));
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('Escape clears the selection the same way', async () => {
    open();
    await waitFor(() => rowFor(RESIZABLE));

    fireEvent.click(rowFor(RESIZABLE));
    await waitFor(() => expect(rowFor(RESIZABLE).getAttribute('aria-selected')).toBe('true'));

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(rowFor(RESIZABLE).getAttribute('aria-selected')).toBe('false'));
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('Escape is a no-op with nothing selected', async () => {
    open();
    await waitFor(() => rowFor(RESIZABLE));

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(useUiStore.getState().graphSelection).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Commit message' })).toBeTruthy();
  });

  // Migrated from `e2e/overlay-stacking.spec.ts` (Phase 116 C): one Escape, one dismissal. The
  // context menu is a blocking dismiss entry and the selection a passive one, so the menu hears it first.
  it('Escape closes a context menu without clearing the graph selection', async () => {
    open();
    await waitFor(() => rowFor(RESIZABLE));

    fireEvent.click(rowFor(RESIZABLE));
    await waitFor(() => expect(rowFor(RESIZABLE).getAttribute('aria-selected')).toBe('true'));

    fireEvent.contextMenu(rowFor(RESIZABLE));
    const menu = await screen.findByRole('menu');
    expect(menu.textContent).toContain('Create branch here');

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(rowFor(RESIZABLE).getAttribute('aria-selected')).toBe('true');

    // A second press is now the selection's: an ordering fix, not a swallowed key.
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(rowFor(RESIZABLE).getAttribute('aria-selected')).toBe('false'));
  });
});
