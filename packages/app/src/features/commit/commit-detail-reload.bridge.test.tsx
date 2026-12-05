import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { COMMIT_SHA, fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { reloadUiStore } from '../../../test-support/reload-ui-store';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';
import { CommitDetail } from './commit-detail';

/**
 * Migrated from `e2e/commit-inspector.spec.ts` (Phase 116 Theme C, wave C7b): "the tree ⇄ list
 * choice survives a reload". The store is persisted, wiped and rehydrated from `localStorage`
 * (`reloadUiStore`), the commit is selected again (`graphSelection` does not persist) and the file
 * pane must come back in list mode. The other two stragglers there (the metadata fold's measured
 * height, the pointer-dragged splitter) stay in Playwright.
 */

const withRemote: MockFixtures = {
  ...fixtures,
  remotes: [
    {
      name: 'origin',
      fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
      pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
      forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
    },
  ],
};

function Harness({ repoId }: { repoId: string }) {
  const selection = useUiStore((s) => s.graphSelection);
  const selectCommit = useUiStore((s) => s.selectCommit);
  if (!selection || selection.kind !== 'commit') return null;
  return <CommitDetail repoId={repoId} sha={selection.sha} onClose={() => selectCommit(null)} />;
}

const open = () =>
  renderView(<Harness repoId="repo-1" />, {
    fixtures: withRemote,
    uiState: { graphSelection: { kind: 'commit', sha: COMMIT_SHA } },
  });

beforeAll(async () => {
  await import('./commit-message');
});

afterEach(() => {
  cleanup();
  useUiStore.setState({ commitFileView: 'tree' });
});

describe('the commit inspector tree ⇄ list choice', () => {
  it('survives a reload', async () => {
    open();
    const toggle = await screen.findByRole('button', { name: 'List the files by how much changed' });
    fireEvent.click(toggle);

    cleanup();
    await reloadUiStore({ commitFileView: 'tree', graphSelection: null });
    useUiStore.setState({ graphSelection: { kind: 'commit', sha: COMMIT_SHA } });
    open();

    const files = await screen.findByTestId('commit-files');
    expect(within(files).getByRole('button', { name: 'pnpm-lock.yaml' })).toBeTruthy();
    expect(within(files).queryByRole('button', { name: 'packages/desktop/src/main' })).toBeNull();
  });
});
