import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../../test-support/fixtures';
import type { MockFixtures } from '../../../../test-support/mock-bridge';
import { renderView } from '../../../../test-support/render';
import { ReviewsList, ReviewsView } from '@midnite/studio-feature-forge/renderer/testing';
import { ReviewsSection } from '../../../features/repos/forge-sections';
import { useReviewsStore } from '../../../store/reviews-store';
import { useUiStore } from '../../../store/ui-store';

/**
 * Migrated from `e2e/reviews-view.spec.ts` (Phase 82 Theme C, wave 5) — the
 * three lazily-loaded scope groups (each opening independently and each
 * fetching its own listing), the default Open-tab filter, the status tabs,
 * the author-filter + search combination, and the "gh signed out" hint. 6 of
 * the original 9 tests moved here; 3 stay in Playwright, below.
 *
 * Driven through `ReviewsList` directly (`repoId` prop) rather than
 * `ReviewsView` (which only adds a `useActiveWorktree()` repo-resolution
 * wrapper around it) — the same reasoning `pr-detail.bridge.test.tsx` gives
 * for mounting `PrDetail` directly rather than through `ReviewsView`/
 * `ReviewsList`'s own selection plumbing: every one of these tests is about
 * the group/tab/filter behaviour once a repository is already known, not
 * about resolving which repository that is.
 *
 * The other 3 moved in wave 7: the rail row's gate is `forge-view-availability.test.tsx`, the sidebar's
 * narrowing is a case in `repos-panel-workbench.bridge.test.tsx`, and the sidebar row landing on the view is
 * the last describe in this file.
 */

const REMOTES = [
  {
    name: 'origin',
    fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
    pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
    forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
  },
];

const pull = (over: Record<string, unknown>) => ({
  title: 'Untitled',
  state: 'open',
  isDraft: false,
  reviewDecision: null,
  checks: null,
  headBranch: 'feature/x',
  author: 'bilo',
  mergedAt: null,
  closedAt: null,
  commentCount: 0,
  ...over,
  url: `https://github.com/bilo-io/midnite-studio/pull/${String(over['number'])}`,
});

/** One PR of each status tab, from two different authors. */
const base: MockFixtures = {
  ...fixtures,
  remotes: REMOTES,
  statusEntries: [],
  forge: {
    cli: { reason: 'ready' },
    pulls: [
      pull({
        number: 101,
        title: 'Add reviews list',
        headBranch: 'feature/reviews',
        author: 'bilo',
        reviewDecision: 'APPROVED',
        checks: 'passing',
        commentCount: 3,
      }),
      pull({
        number: 102,
        title: 'WIP: highlight diffs',
        isDraft: true,
        headBranch: 'wip/highlight',
        author: 'ana',
      }),
      pull({
        number: 103,
        title: 'Fix flaky test',
        state: 'merged',
        headBranch: 'fix/flaky',
        author: 'bilo',
        mergedAt: '2026-08-20T10:00:00Z',
        closedAt: '2026-08-20T10:00:00Z',
      }),
      pull({
        number: 104,
        title: 'Drop dead code',
        state: 'closed',
        headBranch: 'chore/cleanup',
        author: 'ana',
        closedAt: '2026-08-21T10:00:00Z',
      }),
    ],
  },
};

/** The list pane, and only the list pane — the same scoping the e2e original used. */
const groups = () => screen.getByTestId('reviews-groups');

/** The rows of one scope group, once it is open. */
const pulls = (group = 'All Pull Requests') => within(groups()).getByRole('list', { name: group });

/** Open one scope group — which is also what makes it fetch. */
function expandGroup(title = 'All Pull Requests'): void {
  fireEvent.click(within(groups()).getByRole('button', { name: title }));
}

function openReviews(data: MockFixtures = base): void {
  renderView(<ReviewsList repoId="repo-1" />, { fixtures: data });
}

afterEach(cleanup);

describe('ReviewsList, assembled through the real bridge', () => {
  it('shows a comment count on a row with comments and nothing on one without', async () => {
    openReviews();
    expandGroup();
    const list = await within(groups()).findByRole('list', { name: 'All Pull Requests' });
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    const rows = within(list).getAllByRole('listitem');
    const withComments = rows.find((r) => r.textContent?.includes('Add reviews list'));
    const without = rows.find((r) => !r.textContent?.includes('Add reviews list'));
    const badge = within(withComments as HTMLElement).getByTestId('pull-comment-count');
    expect(badge.textContent).toBe('3');
    expect(badge.getAttribute('aria-label')).toBe('3 comments');
    expect(within(without as HTMLElement).queryByTestId('pull-comment-count')).toBeNull();
  });

  it('every group starts collapsed, and expanding one is what loads it', async () => {
    openReviews();

    // All three headings are there; none of them has a listing under it yet.
    for (const title of ['My Requests', 'Awaiting My Review', 'All Pull Requests']) {
      expect(within(groups()).getByRole('button', { name: title })).toBeTruthy();
    }
    expect(within(groups()).queryAllByRole('list')).toHaveLength(0);
    expect(screen.getByText('Open one of the groups on the left to see its pull requests.')).toBeTruthy();

    expandGroup();
    expect(await within(groups()).findByRole('list', { name: 'All Pull Requests' })).toBeTruthy();
  });

  it('each group is its own listing, and shows only its own scope', async () => {
    openReviews({
      ...base,
      forge: {
        ...base.forge,
        // Deliberately disjoint from `pulls`: if the groups shared one query
        // — or one cache key — whichever expanded first would serve its rows
        // to the others, and only fixtures that disagree can show they do not.
        pullsByScope: {
          mine: [pull({ number: 201, title: 'Mine to land', author: 'bilo' })],
          'review-requested': [pull({ number: 202, title: 'Yours to read', author: 'ana' })],
        },
      },
    });

    expandGroup('My Requests');
    const mine = await within(groups()).findByRole('list', { name: 'My Requests' });
    expect(within(mine).getByText('Mine to land')).toBeTruthy();
    expect(within(mine).queryByText('Yours to read')).toBeNull();

    expandGroup('Awaiting My Review');
    const reviewRequested = await within(groups()).findByRole('list', {
      name: 'Awaiting My Review',
    });
    expect(within(reviewRequested).getByText('Yours to read')).toBeTruthy();
    expect(within(reviewRequested).queryByText('Mine to land')).toBeNull();

    // And the first group is still showing its own answer, not the second's.
    expect(within(mine).getByText('Mine to land')).toBeTruthy();
  });

  it('the default Open tab excludes drafts, merged and closed PRs', async () => {
    openReviews();
    expandGroup();
    await within(groups()).findByRole('list', { name: 'All Pull Requests' });

    expect(within(pulls()).getByText('Add reviews list')).toBeTruthy();
    expect(within(pulls()).queryByText('WIP: highlight diffs')).toBeNull();
    expect(within(pulls()).queryByText('Fix flaky test')).toBeNull();
    expect(within(pulls()).queryByText('Drop dead code')).toBeNull();
  });

  it('status tabs narrow the list to each state', async () => {
    openReviews();
    expandGroup();
    await within(groups()).findByRole('list', { name: 'All Pull Requests' });

    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    for (const title of [
      'Add reviews list',
      'WIP: highlight diffs',
      'Fix flaky test',
      'Drop dead code',
    ]) {
      expect(within(pulls()).getByText(title)).toBeTruthy();
    }

    fireEvent.click(screen.getByRole('tab', { name: 'Draft' }));
    expect(within(pulls()).getByText('WIP: highlight diffs')).toBeTruthy();
    expect(within(pulls()).queryByText('Add reviews list')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Merged' }));
    expect(within(pulls()).getByText('Fix flaky test')).toBeTruthy();
    expect(within(pulls()).queryByText('WIP: highlight diffs')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Closed' }));
    expect(within(pulls()).getByText('Drop dead code')).toBeTruthy();
    expect(within(pulls()).queryByText('Fix flaky test')).toBeNull();
  });

  it('the author filter and the search box narrow the list together', async () => {
    openReviews();
    expandGroup();
    await within(groups()).findByRole('list', { name: 'All Pull Requests' });
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));

    fireEvent.click(screen.getByRole('button', { name: 'All authors' }));
    // A regex, not the exact string: the option's accessible name is the
    // label PLUS its adjoining count pill ("ana2"), so a whole-string match
    // for "ana" alone — correct under Playwright's own substring default —
    // never matches under Testing Library's whole-string one.
    fireEvent.click(await screen.findByRole('option', { name: /^ana/ }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    expect(within(pulls()).getByText('WIP: highlight diffs')).toBeTruthy();
    expect(within(pulls()).getByText('Drop dead code')).toBeTruthy();
    expect(within(pulls()).queryByText('Add reviews list')).toBeNull();
    expect(within(pulls()).queryByText('Fix flaky test')).toBeNull();

    // Search narrows further, on top of the author filter already applied.
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search pull requests' }), {
      target: { value: 'highlight' },
    });
    expect(within(pulls()).getByText('WIP: highlight diffs')).toBeTruthy();
    expect(within(pulls()).queryByText('Drop dead code')).toBeNull();
  });

  it('a repository with gh signed out shows the hint, not an empty list', async () => {
    openReviews({
      ...base,
      forge: { ...base.forge, cli: { reason: 'not-authenticated', hint: 'Run `gh auth login`…' } },
    });
    expandGroup();

    await waitFor(() => expect(screen.getByText('Run `gh auth login`…')).toBeTruthy());
    expect(within(groups()).queryAllByRole('list')).toHaveLength(0);
  });
});

// Twin of the e2e "the sidebar Reviews row opens the Reviews view rather than a workbench tab" (Phase 82 Theme C wave 7).
describe('the sidebar Reviews row opens the Reviews view', () => {
  function SidebarAndView() {
    const activeView = useUiStore((s) => s.activeView);
    return (
      <>
        <ReviewsSection repoId="repo-1" index={0} depth={1} />
        {activeView === 'reviews' ? <ReviewsView /> : null}
      </>
    );
  }

  it('lands on the view with the pull request the row names open, not a workbench tab', async () => {
    useReviewsStore.setState({ selectedPull: {}, openGroups: {} });
    renderView(<SidebarAndView />, {
      fixtures: base,
      uiState: { selectedRepoId: 'repo-1', activeView: 'graph' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reviews' }));
    fireEvent.click(await screen.findByRole('button', { name: 'All Pull Requests' }));
    fireEvent.click(await screen.findByText('Add reviews list'));

    // The view's own groups are all still collapsed: the row carried a SELECTION, not a listing.
    expect(await screen.findByTestId('reviews-groups')).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Pull request #101' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Add reviews list/ })).toBeNull();
  });
});
