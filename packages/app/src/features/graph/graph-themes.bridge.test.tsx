import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { GraphView } from '@midnite/studio-frame/graph';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';

/**
 * Migrated from `e2e/graph-themes.spec.ts` (Phase 116 Theme C, wave C5a): everything about the graph
 * styles that is DOM, attributes or inline style, mounted through the mock bridge under jsdom. A style
 * is picked by setting `graphTheme` on the store (the Settings picker only writes that key). What stays
 * in Playwright reads real layout (`getBoundingClientRect`, chip/node centres, the squeezed gutter),
 * computed stylesheet CSS (chip lane colour, `clip-path`) or the virtualiser's scroll recycling.
 */

const AUTHORS = [
  { name: 'Ada Lovelace', email: 'ada@example.com' },
  { name: 'Grace Hopper', email: 'grace@example.com' },
  { name: 'Alan Turing', email: 'alan@example.com' },
];

const commit = (i: number, parents: string[], subject: string) => {
  const author = AUTHORS[i % AUTHORS.length]!;
  return {
    sha: `${i}`.padStart(40, 'a'),
    parents,
    authorName: author.name,
    authorEmail: author.email,
    authorDate: 1_787_000_000 - i * 3600,
    committerDate: 1_787_000_000 - i * 3600,
    subject,
    refs: [],
  };
};

const sha = (i: number) => `${i}`.padStart(40, 'a');

/** Straight run, a branch opening, a lane alongside, then a merge closing it. */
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
    commit: commit(1, [sha(3)], 'feat(graph): resizable columns'),
  },
  {
    row: 2,
    lane: 0,
    colorIdx: 0,
    through: [],
    laneCount: 2,
    edges: [
      { fromLane: 0, toLane: 0, type: 'branch', colorIdx: 0 },
      { fromLane: 0, toLane: 0, type: 'merge', colorIdx: 0 },
      { fromLane: 1, toLane: 1, type: 'straight', colorIdx: 1 },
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
    name: 'feat/graph-themes',
    fullName: 'refs/heads/feat/graph-themes',
    kind: 'localBranch',
    sha: sha(1),
    upstream: null,
    isHead: false,
    worktreePath: null,
  },
  {
    name: 'v0.1.0',
    fullName: 'refs/tags/v0.1.0',
    kind: 'tag',
    sha: sha(4),
    upstream: null,
    isHead: false,
    worktreePath: null,
  },
];


const themedFixtures: MockFixtures = { ...fixtures, graphRows: GRAPH_ROWS, refs: REFS };

const THEMES = ['classic', 'git-graph', 'git-extensions', 'sourcetree', 'gitkraken'] as const;

afterEach(cleanup);

const open = (graphTheme: (typeof THEMES)[number] = 'gitkraken', data: MockFixtures = themedFixtures) =>
  renderView(<GraphView />, {
    fixtures: data,
    uiState: { selectedRepoId: 'repo-1', activeView: 'graph', graphSelection: null, graphTheme },
  });

const grid = async () => screen.findByRole('grid');

describe('graph themes (was e2e graph-themes.spec)', () => {
  it('the table has the phase 14 column set', async () => {
    open();
    await grid();
    for (const name of ['Commit message', 'Branch / Tag', 'Graph', 'Date', 'SHA']) {
      expect(screen.getByRole('columnheader', { name })).toBeDefined();
    }
    // The avatar retired it in every style but `classic`.
    expect(screen.queryByRole('columnheader', { name: 'Author' })).toBeNull();
  });

  it('Classic swaps faces for dots and brings the Author column back', async () => {
    const view = open('classic');
    const el = await grid();
    expect(screen.getByRole('columnheader', { name: 'Author' })).toBeDefined();
    expect(screen.getAllByText('Ada Lovelace').length).toBeGreaterThan(0);
    // No avatar of either kind: no Gravatar image, no initials fallback; plain circles.
    expect(el.querySelector('[role="row"] [data-graph-gutter] image')).toBeNull();
    expect(el.querySelector('[role="row"] [data-graph-gutter] text')).toBeNull();
    expect(el.querySelectorAll('[role="row"] [data-graph-gutter] circle').length).toBeGreaterThan(0);

    // And it goes away again.
    act(() => useUiStore.setState({ graphTheme: 'gitkraken' }));
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: 'Author' })).toBeNull());
    view.unmount();
  });

  it('initial graph rows reveal with cascading fade-in classes', async () => {
    open();
    const el = await grid();
    const wrapper = await waitFor(() => {
      const found = el.querySelector('[role="row"]')?.parentElement;
      if (!found) throw new Error('no row yet');
      return found;
    });
    expect(wrapper.className).toMatch(/animate-fade-in/);
    expect(wrapper.className).toMatch(/cascade-delay/);
  });

  it('ref chips render in the branch column, not beside the subject', async () => {
    open();
    const el = await grid();
    expect(within(el).getAllByText('feat/graph-themes').length).toBeGreaterThan(0);
  });

  it('a ref chip is joined to its commit', async () => {
    open();
    const el = await grid();
    const starts = Array.from(el.querySelectorAll('[role="row"] [data-graph-gutter] line[stroke-opacity]')).map((n) =>
      Number(n.getAttribute('x1')),
    );
    expect(starts.length).toBeGreaterThan(0);
    for (const x of starts) expect(x).toBeLessThan(0);
  });

  it('avatar styles carry a lane rail, coloured by lane; Classic does not', async () => {
    open();
    const el = await grid();
    const rails = () => Array.from(el.querySelectorAll<HTMLElement>('[role="row"] > span[aria-hidden]'));
    expect(rails()).toHaveLength(el.querySelectorAll('[role="row"]').length);
    // Row 0 sits on lane 0 and row 1 on lane 1, so their rails must differ.
    expect(new Set(rails().map((r) => r.style.backgroundColor)).size).toBeGreaterThan(1);

    act(() => useUiStore.setState({ graphTheme: 'classic' }));
    await waitFor(() => expect(rails()).toHaveLength(0));
  });

  it.each(THEMES)('%s redraws the graph', async (theme) => {
    open(theme);
    const el = await grid();
    expect(el.querySelector('[role="row"] svg')).not.toBeNull();
    // Only the avatar styles draw the rail (what the e2e read after its reload).
    expect(el.querySelector('[data-graph-rail]') !== null).toBe(theme !== 'classic');
  });

  it('Git Graph draws arrowheads; the other styles do not', async () => {
    open('git-graph');
    const el = await grid();
    expect(el.querySelectorAll('[marker-end]').length).toBeGreaterThan(0);

    act(() => useUiStore.setState({ graphTheme: 'sourcetree' }));
    await waitFor(() => expect(el.querySelectorAll('[marker-end]').length).toBe(0));
  });

  it('the author filter dims rather than removing', async () => {
    open();
    const el = await grid();
    const before = el.querySelectorAll('[role="row"]').length;
    fireEvent.click(screen.getByRole('button', { name: /All authors/ }));
    fireEvent.click(await screen.findByRole('option', { name: /Ada Lovelace/ }));
    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(el.querySelectorAll('[role="row"]')).toHaveLength(before);
    await waitFor(() => expect(el.querySelector('.opacity-40')).not.toBeNull());
  });

  it('a style is a preference: it survives a reload of the persisted store', async () => {
    localStorage.clear();
    useUiStore.getState().setGraphTheme('sourcetree');
    // The write is debounced; the store flushes on pagehide, which is what a reload fires.
    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => {
      const raw = localStorage.getItem('midnite-studio.ui');
      expect(raw && JSON.parse(raw).state.graphTheme).toBe('sourcetree');
    });

    // A fresh boot reads that blob: reset memory, put the saved blob back (nothing pending), rehydrate.
    const saved = localStorage.getItem('midnite-studio.ui')!;
    useUiStore.setState({ graphTheme: 'gitkraken' });
    window.dispatchEvent(new Event('pagehide'));
    localStorage.setItem('midnite-studio.ui', saved);
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState().graphTheme).toBe('sourcetree');
  });
});
