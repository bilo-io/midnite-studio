import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { GraphView } from '@midnite/studio-frame/graph';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';

/**
 * Migrated from `e2e/ref-sync.spec.ts` (Phase 116 Theme C, wave C4): the ref chip's hover sync
 * strip and the graph row polish. All of it is DOM, roles, attributes and recorded git ops, so it
 * runs under jsdom through the real mock bridge. The one test that stays in Playwright is "expanding
 * the strip does not move anything else in the row" (it reads `getBoundingClientRect` after a real
 * layout). Hover is `mouseenter` on the chip's wrapper, the same event `ref-badge.test.tsx` drives.
 */
const sha = (i: number) => `${i}`.padStart(40, 'b');

const commit = (i: number, parents: string[], subject: string) => ({
  sha: sha(i),
  parents,
  authorName: 'Ada Lovelace',
  authorEmail: 'ada@example.com',
  authorDate: 1_787_000_000 - i * 3600,
  committerDate: 1_787_000_000 - i * 3600,
  subject,
  refs: [],
});

const row = (i: number, parents: string[], subject: string) => ({
  row: i,
  commit: commit(i, parents, subject),
  lane: 0,
  through: [],
  laneCount: 1,
  colorIdx: 0,
  edges:
    parents.length > 0 ? [{ type: 'straight' as const, fromLane: 0, toLane: 0, colorIdx: 0 }] : [],
});

/** Diverged, ahead only, behind only, and no upstream: one row each so no two chips can be confused. */
const REFS = [
  {
    name: 'main',
    fullName: 'refs/heads/main',
    kind: 'localBranch',
    sha: sha(0),
    isHead: true,
    worktreePath: '/tmp/repo',
    upstream: { name: 'origin/main', ahead: 2, behind: 5, gone: false },
  },
  {
    name: 'feature/ahead',
    fullName: 'refs/heads/feature/ahead',
    kind: 'localBranch',
    sha: sha(2),
    isHead: false,
    worktreePath: null,
    upstream: { name: 'origin/feature/ahead', ahead: 3, behind: 0, gone: false },
  },
  {
    name: 'feature/behind',
    fullName: 'refs/heads/feature/behind',
    kind: 'localBranch',
    sha: sha(4),
    isHead: false,
    worktreePath: null,
    upstream: { name: 'origin/feature/behind', ahead: 0, behind: 4, gone: false },
  },
  {
    name: 'feature/solo',
    fullName: 'refs/heads/feature/solo',
    kind: 'localBranch',
    sha: sha(6),
    isHead: false,
    worktreePath: null,
    upstream: null,
  },
];

const FIXTURES: MockFixtures = {
  ...fixtures,
  graphRows: [
    row(0, [sha(1)], 'the tip'),
    row(1, [sha(2)], 'filler'),
    row(2, [sha(3)], 'ahead only'),
    row(3, [sha(4)], 'filler'),
    row(4, [sha(5)], 'behind only'),
    row(5, [sha(6)], 'filler'),
    row(6, [], 'no upstream'),
  ],
  refs: REFS,
  remotes: [
    {
      name: 'origin',
      fetchUrl: 'https://github.com/bilo-io/midnite-studio.git',
      pushUrl: 'https://github.com/bilo-io/midnite-studio.git',
      forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
    },
  ],
  statusEntries: [],
};

const entry = (path: string, staged: string, unstaged: string) => ({
  path,
  origPath: null,
  staged,
  unstaged,
  conflicted: false,
  similarity: null,
});

const DIRTY_ONE = [entry('packages/app/src/features/graph/ref-badge.tsx', 'modified', 'unmodified')];
const DIRTY_TWO = [
  ...DIRTY_ONE,
  entry('packages/app/src/features/graph/graph-row.tsx', 'unmodified', 'modified'),
];

const open = (data: MockFixtures = FIXTURES) =>
  renderView(<GraphView />, {
    fixtures: data,
    uiState: { selectedRepoId: 'repo-1', activeView: 'graph', graphSelection: null },
  });

const ops = () => (window as unknown as { __mstudioOps: Array<{ op: string; args: unknown }> }).__mstudioOps;

/** The chip carrying a branch name, in the graph grid (the sidebar lists the same branches). */
const chip = async (name: string): Promise<HTMLElement> => {
  const grid = await screen.findByRole('grid');
  const found = await waitFor(() => {
    const button = within(grid)
      .getAllByRole('button')
      .find((candidate) => new RegExp(`^${name}\\b`).test(candidate.textContent ?? ''));
    if (!button) throw new Error(`no chip for ${name}`);
    return button;
  });
  return found;
};

/** `mouseenter` on the wrapper the chip sits in, which is what opens the hover strip. */
const hover = async (name: string): Promise<void> => {
  const el = await chip(name);
  fireEvent.mouseEnter(el.closest('[data-ref]')?.parentElement ?? el.parentElement ?? el);
};

const strip = (branch: string) => screen.queryByRole('group', { name: `Sync ${branch}` });
const syncButton = (branch: string, name: string | RegExp) =>
  within(screen.getByRole('group', { name: `Sync ${branch}` })).queryByRole('button', { name });

afterEach(() => {
  cleanup();
  useUiStore.setState({ graphSelection: null, occluders: 0 });
});

describe('ref badge sync controls', () => {
  it('a diverged branch expands into both a pull and a push', async () => {
    open();
    await chip('main');
    expect(strip('main')).toBeNull();

    await hover('main');

    await waitFor(() => expect(syncButton('main', 'Pull 5 commits from origin/main')).toBeTruthy());
    expect(syncButton('main', 'Push 2 commits to origin/main')).toBeTruthy();
  });

  it('an in-sync-in-one-direction branch offers only the verb it needs', async () => {
    open();
    await hover('feature/ahead');

    await waitFor(() =>
      expect(syncButton('feature/ahead', 'Push 3 commits to origin/feature/ahead')).toBeTruthy(),
    );
    expect(syncButton('feature/ahead', /^Pull/)).toBeNull();
  });

  it('a branch with no upstream never expands', async () => {
    open();
    await hover('feature/solo');
    expect(strip('feature/solo')).toBeNull();
  });

  it('pushing from the chip reaches git scoped to that branch', async () => {
    open();
    await hover('feature/ahead');
    await waitFor(() =>
      expect(syncButton('feature/ahead', 'Push 3 commits to origin/feature/ahead')).toBeTruthy(),
    );

    fireEvent.click(syncButton('feature/ahead', 'Push 3 commits to origin/feature/ahead')!);

    await waitFor(() =>
      expect(ops()).toContainEqual(
        expect.objectContaining({
          op: 'push',
          args: expect.objectContaining({ branch: 'feature/ahead', remote: 'origin' }),
        }),
      ),
    );
  });

  it('a pull you cannot run stays visible and says why', async () => {
    open();
    await hover('feature/behind');
    await waitFor(() => expect(syncButton('feature/behind', /^Pull 4 commits/)).toBeTruthy());
    const pull = syncButton('feature/behind', /^Pull 4 commits/)!;
    expect(pull.getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(pull);

    expect(ops().filter((op) => op.op === 'pull')).toHaveLength(0);
  });

  it('the context menu carries the same verbs, plus the ones with no count', async () => {
    open();
    fireEvent.contextMenu(await chip('feature/solo'));

    expect(
      await screen.findByRole('menuitem', { name: 'Publish feature/solo to origin (sets upstream)' }),
    ).toBeTruthy();
  });
});

describe('graph row polish', () => {
  const tipRow = () => {
    const found = screen
      .getAllByRole('row')
      .find((candidate) => (candidate.textContent ?? '').includes('the tip'));
    if (!found) throw new Error('no tip row');
    return found;
  };

  it('the selected row is marked by more than a tint', async () => {
    open();
    await waitFor(() => tipRow());

    fireEvent.click(tipRow());

    await waitFor(() => expect(tipRow().getAttribute('aria-selected')).toBe('true'));
    expect(tipRow().querySelectorAll('span[aria-hidden].absolute.inset-y-0.left-0')).toHaveLength(1);
  });

  it('uncommitted work appears as a row above the first commit', async () => {
    open({ ...FIXTURES, statusEntries: DIRTY_TWO });

    const working = await screen.findByRole('button', { name: /^2 uncommitted changes/ });
    const tip = screen.getByText('the tip', { exact: true });
    // DOM order stands in for the pixel order the e2e measured: the pseudo-row precedes the first commit.
    expect(working.compareDocumentPosition(tip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a clean worktree gets no pseudo-row at all', async () => {
    open();
    await chip('main');
    expect(screen.queryByRole('button', { name: /uncommitted change/ })).toBeNull();
  });

  it('the working-copy row expands its changes inline and selects nothing', async () => {
    open({ ...FIXTURES, statusEntries: DIRTY_ONE });
    const working = await screen.findByRole('button', { name: /^1 uncommitted change\b/ });
    expect(working.hasAttribute('aria-selected')).toBe(false);
    expect(working.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(working);

    await waitFor(() => expect(working.getAttribute('aria-expanded')).toBe('true'));
    expect(await screen.findByRole('region', { name: 'Working copy changes' })).toBeTruthy();
    expect(screen.getAllByRole('grid')).toHaveLength(1);
  });
});
