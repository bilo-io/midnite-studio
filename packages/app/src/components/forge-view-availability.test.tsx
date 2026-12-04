import { cleanup, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../test-support/fixtures';
import type { MockFixtures } from '../../test-support/mock-bridge';
import { renderHookWithProviders } from '../../test-support/render';

import { useRemotes } from '../services/queries';
import { useForgeViewAvailability } from './forge-view-availability';

/**
 * Twin of the rail half of the deleted e2e `reviews-view.spec.ts` (Phase 82 Theme C wave 7): the
 * Reviews, Actions and Tasks rail rows hang off this hook, which `app.tsx` reads for both the rail
 * filter and the redirect to Graph.
 */

const GITHUB_REMOTES = [
  {
    name: 'origin',
    fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
    pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
    forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
  },
];

const GITLAB_REMOTES = [
  {
    name: 'origin',
    fetchUrl: 'git@gitlab.com:bilo-io/midnite-studio.git',
    pushUrl: 'git@gitlab.com:bilo-io/midnite-studio.git',
    forge: { host: 'gitlab.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'gitlab' },
  },
];

afterEach(cleanup);

describe('useForgeViewAvailability', () => {
  it('hides Reviews, Actions and Tasks for a repository with no forge remote', async () => {
    const data: MockFixtures = { ...fixtures, remotes: [] };
    const { result } = renderHookWithProviders(
      () => ({ available: useForgeViewAvailability('repo-1'), remotes: useRemotes('repo-1') }),
      { fixtures: data },
    );
    // Settle the remotes query first: "still loading" holds the last answer, which starts as "no".
    await waitFor(() => expect(result.current.remotes.isSuccess).toBe(true));
    const available = result.current.available;
    expect(available('reviews')).toBe(false);
    expect(available('actions')).toBe(false);
    expect(available('tasks')).toBe(false);
    // A view outside the forge gate is always available.
    expect(available('graph')).toBe(true);
  });

  it('shows the three views once the repository has a GitHub remote', async () => {
    const data: MockFixtures = { ...fixtures, remotes: GITHUB_REMOTES };
    const { result } = renderHookWithProviders(() => useForgeViewAvailability('repo-1'), { fixtures: data });
    await waitFor(() => expect(result.current('reviews')).toBe(true));
    expect(result.current('actions')).toBe(true);
    expect(result.current('tasks')).toBe(true);
  });

  // Twin of the deleted e2e `nav-shell` "Actions and Reviews are absent for a repository gh could never answer for" (Phase 116 C4).
  it('hides Actions and Reviews for a repository whose remote gh cannot speak for, and nothing else', async () => {
    const data: MockFixtures = { ...fixtures, remotes: GITLAB_REMOTES };
    const { result } = renderHookWithProviders(
      () => ({ available: useForgeViewAvailability('repo-1'), remotes: useRemotes('repo-1') }),
      { fixtures: data },
    );
    await waitFor(() => expect(result.current.remotes.isSuccess).toBe(true));
    const available = result.current.available;
    expect(available('actions')).toBe(false);
    expect(available('reviews')).toBe(false);
    expect(available('tests')).toBe(true);
    expect(available('dashboard')).toBe(true);
  });

  it('answers no with no repository selected', () => {
    const { result } = renderHookWithProviders(() => useForgeViewAvailability(null), { fixtures });
    expect(result.current('reviews')).toBe(false);
  });
});
