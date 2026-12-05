import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { COMMIT_SHA, fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { reloadUiStore } from '../../../test-support/reload-ui-store';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';
import { CommitDetail } from '../commit/commit-detail';

/**
 * Migrated from `e2e/diff-split.spec.ts` (all three tests) and two tests of `e2e/diff-view.spec.ts`
 * (Phase 116 Theme C, wave C7b): the split layout's gutter numbers on an unbalanced hunk, a blank
 * opposite on a one-sided row, the split preference surviving a reload, the side-by-side toggle
 * switching layout, and the original-line-number preference surviving a reload.
 *
 * Two stand-ins for what the e2e page gave for free. `useTooNarrowForSplit` reads
 * `el.clientWidth`, which is `0` under jsdom, so `clientWidth` is stubbed to the 1920px the e2e
 * specs set their viewport to (every assertion there needed a pane wide enough for the toggle to
 * work, and none measured the fallback itself). And a reload is `reloadUiStore`: persist the
 * blob, wipe the in-memory preference, rehydrate from `localStorage`, reselect the commit
 * (`graphSelection` does not persist). "Syntax highlighting colours a line" stays in Playwright.
 */

const UNBALANCED_PATH = 'packages/desktop/src/main/unbalanced-diff.ts';

/** 5 adds against 2 dels; the alignment pairs the LAST two adds with the dels (see the e2e original). */
const unbalancedDiff = {
  path: UNBALANCED_PATH,
  oldPath: UNBALANCED_PATH,
  change: 'modified',
  binary: false,
  oldMode: null,
  newMode: null,
  insertions: 5,
  deletions: 2,
  contextLines: 3,
  combined: false,
  truncated: false,
  droppedLines: 0,
  hunks: [
    {
      oldStart: 50,
      oldLines: 2,
      newStart: 100,
      newLines: 5,
      heading: 'function unbalanced() {',
      lines: [
        { kind: 'del', oldNo: 50, newNo: null, text: 'kkkkkkkkkk', ranges: [], noNewline: false },
        { kind: 'del', oldNo: 51, newNo: null, text: 'qqqqqqqqqq', ranges: [], noNewline: false },
        { kind: 'add', oldNo: null, newNo: 100, text: 'aaaaaaaaaa', ranges: [], noNewline: false },
        { kind: 'add', oldNo: null, newNo: 101, text: 'bbbbbbbbbb', ranges: [], noNewline: false },
        { kind: 'add', oldNo: null, newNo: 102, text: 'cccccccccc', ranges: [], noNewline: false },
        { kind: 'add', oldNo: null, newNo: 103, text: 'dddddddddd', ranges: [], noNewline: false },
        { kind: 'add', oldNo: null, newNo: 104, text: 'eeeeeeeeee', ranges: [], noNewline: false },
      ],
    },
  ],
};

function withUnbalancedFile(): MockFixtures {
  const commit = fixtures.commitDetails[COMMIT_SHA] as {
    files: Array<{ path: string; oldPath: string | null; insertions: number; deletions: number }>;
  };
  return {
    ...fixtures,
    commitDetails: {
      ...fixtures.commitDetails,
      [COMMIT_SHA]: {
        ...commit,
        files: [...commit.files, { path: UNBALANCED_PATH, oldPath: null, insertions: 5, deletions: 2 }],
      },
    },
    diffs: { ...fixtures.diffs, [`${COMMIT_SHA}:${UNBALANCED_PATH}`]: unbalancedDiff },
  };
}

function Harness({ repoId }: { repoId: string }) {
  const selection = useUiStore((s) => s.graphSelection);
  const selectCommit = useUiStore((s) => s.selectCommit);
  if (!selection || selection.kind !== 'commit') return null;
  return <CommitDetail repoId={repoId} sha={selection.sha} onClose={() => selectCommit(null)} />;
}

const SELECT = { graphSelection: { kind: 'commit' as const, sha: COMMIT_SHA } };

const open = () => renderView(<Harness repoId="repo-1" />, { fixtures: withUnbalancedFile(), uiState: SELECT });

const diff = () => screen.getByTestId('diff-view');
const lines = (kind: 'add' | 'del' | 'ctx') => diff().querySelectorAll(`[data-line-kind="${kind}"]`);
const texts = (selector: string) =>
  Array.from(diff().querySelectorAll(selector)).map((el) => el.textContent);

const chooseFile = async (name: RegExp) => {
  fireEvent.click(await screen.findByRole('button', { name }));
  await screen.findByTestId('diff-view');
};

/** What a reload does: the persisted preferences come back, the commit selection does not. */
const reload = async () => {
  cleanup();
  await reloadUiStore({ diffLayout: 'unified', diffShowOldGutter: false, graphSelection: null });
  useUiStore.setState(SELECT);
  open();
};

const widthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

beforeAll(async () => {
  await import('../commit/commit-message');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1920 });
});

afterAll(() => {
  if (widthDescriptor) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDescriptor);
  else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
});

beforeEach(() => {
  useUiStore.setState({
    graphSelection: null,
    commitFileView: 'tree',
    diffLayout: 'unified',
    diffShowOldGutter: false,
  });
});

afterEach(cleanup);

describe('the diff layout, assembled through the real bridge', () => {
  it('an unbalanced hunk reads its own oldNo/newNo sequence on each side', async () => {
    open();
    await chooseFile(/unbalanced-diff\.ts/);

    // The left gutter reads `diffShowOldGutter` even in split, so it goes on before entering split
    // (the control is hidden once split is on).
    fireEvent.click(screen.getByRole('button', { name: 'Show original line numbers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Switch to side-by-side diff' }));

    await waitFor(() =>
      expect(texts('[data-side="right"][data-line-kind] span.tabular-nums')).toEqual([
        '100',
        '101',
        '102',
        '103',
        '104',
      ]),
    );
    // Only the two paired rows have a real LEFT cell.
    expect(texts('[data-side="left"][data-line-kind] span.tabular-nums')).toEqual(['50', '51']);
  });

  it('a one-sided row renders an empty cell opposite the real one', async () => {
    open();
    await chooseFile(/unbalanced-diff\.ts/);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to side-by-side diff' }));

    await waitFor(() => expect(lines('add')).toHaveLength(5));
    expect(lines('del')).toHaveLength(2);
    expect(screen.getAllByTestId('diff-cell-left-empty')).toHaveLength(3);
    expect(screen.queryAllByTestId('diff-cell-right-empty')).toHaveLength(0);
  });

  it('the split preference survives a reload', async () => {
    open();
    await chooseFile(/unbalanced-diff\.ts/);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to side-by-side diff' }));
    expect(screen.getByRole('button', { name: 'Switch to unified diff' })).toBeTruthy();

    await reload();
    await chooseFile(/unbalanced-diff\.ts/);

    expect(screen.getByRole('button', { name: 'Switch to unified diff' })).toBeTruthy();
  });

  it('toggling side-by-side diff switches rendering layout', async () => {
    open();
    await chooseFile(/window\.ts/);

    fireEvent.click(await screen.findByRole('button', { name: 'Switch to side-by-side diff' }));
    expect(screen.getByRole('button', { name: 'Switch to unified diff' })).toBeTruthy();

    // One deletion against four additions is an uneven run: the deletion pairs with its closest
    // addition and the other three get an empty left cell each.
    await waitFor(() => expect(lines('add')).toHaveLength(4));
    expect(screen.getAllByTestId('diff-cell-left-empty')).toHaveLength(3);
  });

  it('the old line-number column is off by default, toggles on, and survives a reload', async () => {
    open();
    await chooseFile(/window\.ts/);

    const firstCtx = () => lines('ctx')[0]!;
    await waitFor(() => expect(lines('ctx').length).toBeGreaterThan(0));
    expect(firstCtx().querySelectorAll('span.tabular-nums')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Show original line numbers' }));
    expect(firstCtx().querySelectorAll('span.tabular-nums')).toHaveLength(2);

    await reload();
    await chooseFile(/window\.ts/);
    expect(screen.getByRole('button', { name: 'Hide original line numbers' })).toBeTruthy();
  });
});
