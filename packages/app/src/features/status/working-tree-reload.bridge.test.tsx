import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { reloadUiStore } from '../../../test-support/reload-ui-store';
import { renderView } from '../../../test-support/render';
import { useCommitBoxStore } from '../../store/commit-box-store';
import { WorkingTreeInlinePanel } from '../graph/graph-inline-panels';

/**
 * Migrated from `e2e/changes-panel.spec.ts` (Phase 116 Theme C, wave C7b): "the tree ⇄ list choice
 * survives a reload". `reloadUiStore` is what a reload does to the store (persist the blob, wipe
 * the in-memory field, rehydrate from `localStorage`), then the panel is mounted again. The
 * remaining two tests in that spec read `getBoundingClientRect`/`toBeInViewport` and stay.
 */

const entry = (path: string, unstaged = 'modified') => ({
  path,
  origPath: null,
  staged: 'unmodified',
  unstaged,
  conflicted: false,
  similarity: null,
});

const DATA: MockFixtures = {
  ...fixtures,
  statusEntries: [entry('src/a.ts'), entry('src/nested/b.ts'), entry('README.md', 'untracked')],
};

const UI = {
  selectedRepoId: 'repo-1',
  selectedWorktreePath: '/tmp/midnite-studio',
  activeView: 'graph' as const,
};

const open = () =>
  renderView(<WorkingTreeInlinePanel active onClose={() => {}} />, { fixtures: DATA, uiState: UI });

const folder = () =>
  within(screen.getByTestId('changes-unstaged')).queryByRole('button', { name: 'src' });

afterEach(() => {
  cleanup();
  useCommitBoxStore.setState({ drafts: {} });
});

describe('the changes panel tree ⇄ list choice', () => {
  it('survives a reload', async () => {
    open();
    await screen.findByTestId('changes-unstaged');
    fireEvent.click(screen.getByRole('button', { name: 'Group the changed files by folder' }));
    expect(folder()).toBeTruthy();

    cleanup();
    await reloadUiStore({ changesFileView: 'list' });
    open();
    await screen.findByTestId('changes-unstaged');

    expect(folder()).toBeTruthy();
  });
});
