import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fixtures as baseFixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { FilesView } from './files-view';
import { useFilesStore } from './files-store';

/**
 * Migrated from `e2e/files-view.spec.ts` (Phase 116 Theme C, wave 2): the lazy
 * tree and its dimmed ignored rows, the read-only code preview, README
 * auto-selection, markdown source toggle, the
 * binary fallback card, the image Compare gate and the status badges. The same
 * fixtures the e2e spec served, through the same `buildMockBridge`. What stays
 * in Playwright: toolbar tooltips (real hover), relative-link navigation and the external-link click that
 * raises the in-app browser pane.
 */

const filesFixtures: MockFixtures = {
  ...baseFixtures,
  fsDirs: {
    'repo:': [
      { name: 'src', kind: 'dir', size: 0, isIgnored: false },
      { name: 'docs', kind: 'dir', size: 0, isIgnored: false },
      { name: 'node_modules', kind: 'dir', size: 0, isIgnored: true },
      { name: 'README.md', kind: 'file', size: 120, isIgnored: false },
      { name: 'logo.bin', kind: 'file', size: 2048, isIgnored: false },
      { name: 'shot.png', kind: 'file', size: 4096, isIgnored: false },
      { name: 'fresh.png', kind: 'file', size: 4096, isIgnored: false },
    ],
    'repo:src': [{ name: 'main.ts', kind: 'file', size: 64, isIgnored: false }],
    'repo:docs': [{ name: 'ARCH.md', kind: 'file', size: 80, isIgnored: false }],
  },
  fsFiles: {
    'repo:README.md': {
      kind: 'text',
      content: '# Midnyte\n\nA **git client**. See [the site](https://example.com) and [Architecture doc](docs/ARCH.md).',
      size: 120,
    },
    'repo:docs/ARCH.md': {
      kind: 'text',
      content: '# Architecture\n\nDetails of the architecture. Back to [README](../README.md).',
      size: 80,
    },
    'repo:src/main.ts': { kind: 'text', content: 'const answer = 42;\n', size: 64 },
    'repo:logo.bin': { kind: 'binary', size: 2048 },
  },
  /*
    `shot.png` is modified against HEAD and `fresh.png` is untracked — the two
    sides of the Compare gate. `src/main.ts` is modified too, so a Theme F spec
    can assert the rollup badge on `src` before it's ever expanded. The preview
    reads status for the first two; the tree badges read all three.
  */
  statusEntries: [
    {
      path: 'shot.png',
      origPath: null,
      staged: 'unmodified',
      unstaged: 'modified',
      conflicted: false,
      similarity: null,
    },
    {
      path: 'fresh.png',
      origPath: null,
      staged: 'untracked',
      unstaged: 'untracked',
      conflicted: false,
      similarity: null,
    },
    {
      path: 'src/main.ts',
      origPath: null,
      staged: 'unmodified',
      unstaged: 'modified',
      conflicted: false,
      similarity: null,
    },
  ],
};


async function openFiles(): Promise<void> {
  renderView(<FilesView />, { fixtures: filesFixtures, uiState: { selectedRepoId: 'repo-1', selectedWorktreePath: null } });
  await screen.findByRole('tree', { name: 'Files' });
}

const item = (name: RegExp) => screen.findByRole('treeitem', { name });

beforeEach(() => {
  useFilesStore.setState({ scopeKey: null, expanded: {}, selectedPath: null, editing: null });
});

afterEach(cleanup);

describe('FilesView over the mock bridge', () => {
  it('lazy tree: children appear on expand, ignored entries render dimmed', async () => {
    await openFiles();
    fireEvent.click(await item(/^src$/));
    expect(await item(/main\.ts/)).toBeTruthy();
    expect((await item(/node_modules/)).className).toMatch(/opacity-45/);
  });

  it('lazy tree: a collapsed directory has no children rendered yet', async () => {
    await openFiles();
    await item(/^src$/);
    expect(screen.queryByRole('treeitem', { name: /main\.ts/ })).toBeNull();
  });

  it('selecting a code file shows the read-only preview with an Edit toggle', async () => {
    await openFiles();
    fireEvent.click(await item(/^src$/));
    fireEvent.click(await item(/main\.ts/));
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
    await waitFor(() => expect(document.body.textContent).toContain('const answer = 42;'));
  });

  it('automatically renders README.md on root browse', async () => {
    await openFiles();
    await waitFor(async () => expect((await item(/^README\.md$/)).getAttribute('aria-selected')).toBe('true'));
    expect(await screen.findByText('git client', { exact: true })).toBeTruthy();
  });

  it('markdown renders and toggles to source', async () => {
    await openFiles();
    expect(await screen.findByText('git client', { exact: true })).toBeTruthy();
    expect(screen.queryByText('**git client**')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Source' }));
    expect(await screen.findByText(/\*\*git client\*\*/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rendered' })).toBeTruthy();
  });

  it('the toolbar offers Edit, Source and Blame, and Blame toggles', async () => {
    await openFiles();
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Source' })).toBeTruthy();
    const blame = screen.getByRole('button', { name: 'Blame' });
    fireEvent.click(blame);
    expect(blame.getAttribute('aria-pressed')).toBe('true');
  });

  it('a binary file gets the fallback card, not a preview', async () => {
    await openFiles();
    fireEvent.click(await item(/logo\.bin/));
    expect(await screen.findByText(/Binary file · 2\.0 KB/)).toBeTruthy();
  });

  it('a changed image offers the before/after comparison the diff pane gives', async () => {
    await openFiles();
    fireEvent.click(await item(/shot\.png/));
    expect(screen.queryByTestId('image-diff')).toBeNull();

    fireEvent.click(await screen.findByRole('button', { name: 'Compare' }));
    const viewer = await screen.findByTestId('image-diff');
    expect(within(viewer).getByTestId('image-before')).toBeTruthy();
    expect(within(viewer).getByTestId('image-after')).toBeTruthy();
    fireEvent.click(within(viewer).getByRole('button', { name: 'Onion' }));
    expect(within(viewer).getByRole('slider', { name: 'New revision opacity' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Current' }));
    expect(screen.queryByTestId('image-diff')).toBeNull();
  });

  it('an untracked image offers no comparison — HEAD holds no pre-image', async () => {
    await openFiles();
    fireEvent.click(await item(/fresh\.png/));
    expect(await screen.findByRole('img', { name: 'fresh.png' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Compare' })).toBeNull();
  });

  it('status badges mark changed rows, including a rollup on the collapsed directory (Phase 24 F)', async () => {
    await openFiles();
    const badge = (row: HTMLElement) => within(row).queryByText('M', { exact: true });

    expect(await within(await item(/^shot\.png$/)).findByText('M', { exact: true })).toBeTruthy();
    expect(await within(await item(/^fresh\.png$/)).findByText('U', { exact: true })).toBeTruthy();

    // `src` is collapsed: this M is the rollup off `src/main.ts`.
    const src = await item(/^src$/);
    expect(await within(src).findByText('M', { exact: true })).toBeTruthy();
    fireEvent.click(src);
    expect(await within(await item(/^main\.ts$/)).findByText('M', { exact: true })).toBeTruthy();

    // README.md has no status entry — no badge, not a false "clean" one.
    expect(badge(await item(/^README\.md$/))).toBeNull();
  });
});
