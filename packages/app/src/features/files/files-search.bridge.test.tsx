import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeFixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';
import { useFilesStore } from './files-store';
import { FilesView } from './files-view';

/**
 * Migrated from `e2e/files-search.spec.ts` (Phase 82 Theme C, wave 8) — Find
 * in files (Phase 24 Theme E): the panel that replaces the tree while a query
 * is active, grouped results, open-at-line, and the three non-happy states.
 * All four original tests are ported; the spec is deleted. Pure DOM: the
 * mock's `fsSearchResult` stands in for `git grep`, and the debounce is
 * awaited with `findBy*`.
 */
function fx(fsSearchResult: MockFixtures['fsSearchResult']): MockFixtures {
  return makeFixtures({
    fsSearchResult,
    fsDirs: {
      'repo:': [
        { name: 'src', kind: 'dir', size: 0, isIgnored: false },
        { name: 'README.md', kind: 'file', size: 40, isIgnored: false },
      ],
      'repo:src': [
        { name: 'main.ts', kind: 'file', size: 64, isIgnored: false },
        { name: 'palette.tsx', kind: 'file', size: 48, isIgnored: false },
      ],
    },
    fsFiles: {
      'repo:src/main.ts': {
        kind: 'text',
        content: 'const a = 1;\nfunction foo() {\n  return a;\n}\n',
        size: 64,
      },
      'repo:src/palette.tsx': {
        kind: 'text',
        content: 'export function foo() {\n  return null;\n}\n',
        size: 48,
      },
    },
  });
}

async function open(fsSearchResult: MockFixtures['fsSearchResult']) {
  renderView(<FilesView />, { fixtures: fx(fsSearchResult) });
  await screen.findByRole('tree', { name: 'Files' });
}

const type = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'Find in files' }), {
    target: { value },
  });

beforeEach(() => {
  // jsdom has no layout: the preview's scroll-to-hit-line call needs a stub.
  Element.prototype.scrollIntoView = vi.fn();
  useUiStore.setState({ selectedRepoId: 'repo-1', selectedWorktreePath: null });
  useFilesStore.setState({ expanded: {}, selectedPath: null });
});
afterEach(cleanup);

describe('Find in files', () => {
  it('replaces the tree with grouped results; clicking one opens the file at its line; clearing restores the tree', async () => {
    await open({
      ok: true,
      matches: [
        { path: 'src/main.ts', line: 2, text: 'function foo() {' },
        { path: 'src/palette.tsx', line: 1, text: 'const fooBarBaz = 1;' },
      ],
      truncated: false,
    });
    expect(screen.getByRole('treeitem', { name: /^src$/ })).toBeTruthy();

    type('foo');

    await screen.findByText('src/main.ts');
    expect(screen.queryByRole('treeitem', { name: /^src$/ })).toBeNull();
    expect(screen.getByText('src/palette.tsx')).toBeTruthy();
    // The query is wrapped in its own highlight element, so match the row by
    // its text content (README trap 5) rather than by `getByText`.
    const row = screen
      .getAllByRole('button')
      .find((b) => b.textContent === '2function foo() {');
    expect(row).toBeTruthy();
    fireEvent.click(row as HTMLElement);

    // Read mode (Edit toggle), and the matched line carries the hit marker.
    await screen.findByRole('button', { name: 'Edit' });
    const hit = await screen.findByText(/function foo\(\)/, {
      selector: '.code-preview-hit, .code-preview-hit *',
    });
    expect(hit).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByRole('treeitem', { name: /^src$/ })).toBeTruthy();
  });

  it('an empty match set reads as "tracked content only", not an ordinary no-match', async () => {
    await open({ ok: true, matches: [], truncated: false });
    type('zzz-nowhere');
    await screen.findByText('No tracked file matches');
    expect(screen.getByText(/tracked content only/)).toBeTruthy();
  });

  it('a malformed regex surfaces as a search error, not a silent empty list', async () => {
    await open({ ok: false, message: 'fatal: bad pattern' });
    fireEvent.click(screen.getByRole('button', { name: 'Use regular expression' }));
    type('(unterminated');
    await screen.findByText('Search failed');
    expect(screen.getByText('fatal: bad pattern')).toBeTruthy();
  });

  it('a truncated result set says so', async () => {
    await open({
      ok: true,
      matches: [{ path: 'src/main.ts', line: 2, text: 'function foo() {' }],
      truncated: true,
    });
    type('foo');
    expect(await screen.findByText(/narrow the query/)).toBeTruthy();
  });
});
