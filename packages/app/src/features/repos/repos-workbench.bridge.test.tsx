import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { GraphView } from '@midnite/studio-frame/graph';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';
import { ReposPanel } from './repos-panel';

/**
 * Migrated from `e2e/repos-workbench.spec.ts` (Phase 116 Theme C, wave C4): the two multi-view
 * "View all changes" flows. The sidebar's button on a dirty worktree lands the graph on that
 * checkout with its working-copy panel open, and the accordion totals the checkout from numstat
 * without running a diff. `ReposPanel` and `GraphView` mount side by side over the same
 * `useUiStore` singleton, which is all the e2e's navigation was. The four tests that stay in
 * Playwright read computed colour or `getBoundingClientRect`.
 */

const MAIN = '/tmp/midnite-studio';
const FEATURE = '/tmp/midnite-studio-feature';

const entry = (path: string, unstaged = 'modified') => ({
  path,
  origPath: null,
  staged: 'unmodified',
  unstaged,
  conflicted: false,
  similarity: null,
});

const localRef = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  fullName: `refs/heads/${name}`,
  kind: 'localBranch',
  sha: 'a'.repeat(40),
  upstream: null,
  isHead: false,
  worktreePath: null,
  ...over,
});

/**
 * A minimal one-hunk diff.
 *
 * The mock falls back to a well-formed EMPTY `FileDiff` for any path it has no
 * fixture for, and an empty diff legitimately renders the "nothing to show"
 * card rather than the diff view — so a spec asserting that expanding a file
 * shows a diff has to supply one that actually has content.
 */
const diffFor = (path: string) => ({
  path,
  oldPath: path,
  change: 'modified',
  binary: false,
  oldMode: null,
  newMode: null,
  hunks: [
    {
      heading: `@@ -1,2 +1,2 @@`,
      oldStart: 1,
      oldLines: 2,
      newStart: 1,
      newLines: 2,
      lines: [
        { kind: 'del', oldNo: 1, newNo: null, text: 'const a = 1;', ranges: [], noNewline: false },
        { kind: 'add', oldNo: null, newNo: 1, text: 'const a = 2;', ranges: [], noNewline: false },
        {
          kind: 'ctx',
          oldNo: 2,
          newNo: 2,
          text: 'export default a;',
          ranges: [],
          noNewline: false,
        },
      ],
    },
  ],
  insertions: 1,
  deletions: 1,
  contextLines: 3,
  combined: false,
  truncated: false,
  droppedLines: 0,
});

const REMOTES = [
  {
    name: 'origin',
    fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
    pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
    forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
  },
];

/**
 * Two checkouts that disagree: main is clean, the feature worktree has three
 * changed files. Every assertion below depends on that asymmetry — a fixture
 * where both are dirty could not tell a correct count from a broadcast one.
 */
const base: MockFixtures = {
  ...fixtures,
  refs: [
    localRef('main', { isHead: true, worktreePath: MAIN }),
    localRef('feature/x', { worktreePath: FEATURE }),
    localRef('shelved'),
  ],
  remotes: REMOTES,
  diffs: {
    ...fixtures.diffs,
    'wt:src/a.ts': diffFor('src/a.ts'),
    'wt:src/b.ts': diffFor('src/b.ts'),
    'wt:README.md': diffFor('README.md'),
  },
  worktrees: [{ path: FEATURE, branch: 'feature/x' }],
  statusEntries: [],
  statusByWorktree: {
    [MAIN]: [],
    [FEATURE]: [entry('src/a.ts'), entry('src/b.ts'), entry('README.md', 'untracked')],
  },
  // Deliberately uneven, so the header's total can only be a real sum:
  // 1+20+300 = 321 in, 1+2+0 = 3 out.
  statusCounts: {
    'unstaged:src/a.ts': { insertions: 1, deletions: 1 },
    'unstaged:src/b.ts': { insertions: 20, deletions: 2 },
    'unstaged:README.md': { insertions: 300, deletions: 0 },
  },
};

const open = (data: MockFixtures = base) =>
  renderView(
    <>
      <ReposPanel />
      <GraphView />
    </>,
    {
      fixtures: data,
      uiState: { selectedRepoId: 'repo-1', activeView: 'graph', graphSelection: null },
    },
  );

/** "View all changes" on the dirty worktree: the graph, on that checkout, with its working-copy panel open. */
async function viewFeatureChanges(): Promise<void> {
  // The button is inert (aria-disabled) until the checkout's status has loaded; a click before that is ignored.
  const button = await waitFor(() => {
    const [found] = screen.getAllByRole('button', { name: 'View all changes in worktree feature/x' });
    expect(found!.getAttribute('aria-disabled')).toBeNull();
    return found!;
  });
  fireEvent.click(button);
  await screen.findByRole('region', { name: 'Working copy changes' });
}

const diffViews = () => screen.queryAllByTestId('diff-view');
/** The accordion's row: the only button for the path that is a disclosure. */
const disclosure = (path: RegExp) => {
  const found = screen
    .getAllByRole('button', { name: path })
    .find((button) => button.getAttribute('aria-expanded') === 'false');
  if (!found) throw new Error(`no collapsed disclosure for ${path}`);
  return found;
};

afterEach(() => {
  cleanup();
  useUiStore.setState({ graphSelection: null });
});

describe('View all changes, from the sidebar to the graph working-copy panel', () => {
  it('opens the graph working-copy panel of per-file accordions', async () => {
    open();
    await viewFeatureChanges();

    // It went to the graph, on the checkout the row named.
    const summary = await screen.findByRole('button', { name: /^3 uncommitted changes/ });
    expect(summary.getAttribute('aria-expanded')).toBe('true');
    // The file list's header and the accordion's both total the checkout.
    expect(screen.getAllByTestId('change-totals')[0]!.textContent).toContain('3 files');

    // Closed accordions render no diff: the whole performance story of this view.
    expect(diffViews()).toHaveLength(0);

    fireEvent.click(disclosure(/a\.ts/));
    await waitFor(() => expect(diffViews()).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: 'Expand all files' }));
    await waitFor(() => expect(diffViews()).toHaveLength(3));

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all files' }));
    await waitFor(() => expect(diffViews()).toHaveLength(0));
  });

  it('totals the checkout without expanding anything', async () => {
    open();
    await viewFeatureChanges();

    // A real sum over all three files while every one is closed and no `git diff` has run.
    expect(screen.getAllByTestId('change-totals')[0]!.textContent).toContain('3 files');
    await waitFor(() => expect(screen.getAllByTestId('change-totals')[0]!.textContent).toContain('+321'));
    expect(screen.getAllByTestId('change-totals')[0]!.textContent).toContain('\u22123');
    expect(diffViews()).toHaveLength(0);

    // Each closed row carries its own pair, from the view's numstat rather than the diff.
    await waitFor(() => expect(disclosure(/README\.md/).textContent).toContain('+300'));
  });
});
