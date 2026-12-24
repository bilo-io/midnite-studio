import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { ToastHost } from '../../components/toast-host';
import { discardPendingWrites } from '../../store/debounced-storage';
import { readSessionActiveView, SESSION_ACTIVE_VIEW_KEY, useUiStore } from '../../store/ui-store';
import { ReposPanel } from './repos-panel';

/**
 * Migrated from `e2e/nav-shell.spec.ts` (Phase 116 Theme C, wave C7a): "the shape the user arranged
 * the sidebar into survives a reload". A reload is the persisted copy read back by a fresh store,
 * so the debounced writer is flushed the way `pagehide` flushes it, the in-memory store is wiped,
 * and the store rehydrates from the same storage; the view you were on comes back from
 * `sessionStorage`, as at boot.
 *
 * Stays e2e in that spec: the redirect out of a vanished Actions view (app.tsx's effect over the
 * assembled shell) and the overflowing rail's row heights (`getBoundingClientRect`).
 */

const REMOTES = [
  {
    name: 'origin',
    fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
    pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
    forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
  },
];

const ref = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  fullName: `refs/heads/${name}`,
  kind: 'localBranch',
  sha: 'a'.repeat(40),
  upstream: null,
  isHead: false,
  worktreePath: null,
  ...over,
});

const MAIN = '/tmp/midnite-studio';
const FEATURE = '/tmp/midnite-studio-feature';

const base: MockFixtures = {
  ...fixtures,
  refs: [
    ref('main', { isHead: true, worktreePath: MAIN }),
    ref('feature/x', { worktreePath: FEATURE }),
    ref('shelved'),
    // A tag, so "Show all sections" is told from a Tags section that is simply empty.
    { ...ref('v0.1.0'), fullName: 'refs/tags/v0.1.0', kind: 'tag' },
  ],
  remotes: REMOTES,
  worktrees: [{ path: FEATURE, branch: 'feature/x' }],
  statusEntries: [],
  statusByWorktree: { [MAIN]: [], [FEATURE]: [] },
  forge: { cli: { reason: 'ready' }, runs: [], pulls: [] },
} as MockFixtures;

const heading = (name: string) => screen.queryByRole('heading', { name });

afterEach(cleanup);

describe('the repositories sidebar, across a reload', () => {
  it('the shape the user arranged the sidebar into survives a reload', async () => {
    renderView(
      <ToastHost>
        <ReposPanel />
      </ToastHost>,
      { fixtures: base, uiState: { selectedRepoId: 'repo-1', activeView: 'actions' } },
    );
    expect(await screen.findByRole('heading', { name: 'Worktrees' })).toBeTruthy();
    expect(heading('Local')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show all sections' }));
    expect(heading('Local')).toBeTruthy();

    // The reload: the view tree and the in-memory store are gone, the persisted copy is not.
    window.dispatchEvent(new Event('pagehide')); // the debounced writer flushes on unload
    cleanup();
    const sessionView = sessionStorage.getItem(SESSION_ACTIVE_VIEW_KEY);
    useUiStore.setState(useUiStore.getInitialState(), true);
    discardPendingWrites(); // wiping memory is not a user write
    if (sessionView) sessionStorage.setItem(SESSION_ACTIVE_VIEW_KEY, sessionView);
    await useUiStore.persist.rehydrate();
    useUiStore.setState({ activeView: readSessionActiveView(), selectedRepoId: 'repo-1' });

    renderView(
      <ToastHost>
        <ReposPanel />
      </ToastHost>,
      { fixtures: base },
    );

    expect(await screen.findByRole('heading', { name: 'Worktrees' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Local' })).toBeTruthy();
  });
});
