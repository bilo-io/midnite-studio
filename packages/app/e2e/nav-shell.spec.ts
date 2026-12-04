// e2e-capability: getBoundingClientRect, real pointer hover
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { clickRailLink, installMockBridge, type MockFixtures } from '../test-support/mock-bridge';

/**
 * The rail as the app's table of contents, and the sidebar it reshapes.
 *
 * The unit tests already own the table itself — which sections each view
 * narrows to, what the escape hatch puts back. What only the assembled app can
 * show is that the table actually reaches the DOM: that the Actions rail item
 * is absent for a repository `gh` could never answer for, that entering a view
 * takes the right sections away and leaves Worktrees, and that switching views
 * does not quietly drop the checkout you were looking at.
 *
 * Phase 116 Theme C, wave C4: "the rail carries all twenty-four views", "each view is reachable" and
 * "Actions and Reviews are absent for a repository gh could never answer for" moved to
 * `src/app-nav.test.ts` (the rail table and path round trip) and
 * `src/components/forge-view-availability.test.tsx` (the GitLab gate). **3 stay**: the reload,
 * the disappearing-Actions redirect inside the assembled shell, and the overflow row height.
 *
 * Phase 82 Theme C, wave 4: 5 of this file's 9 tests moved to
 * `repos-panel.bridge.test.tsx` (`useUiStore.getState().setActiveView(...)`
 * standing in for a rail click, the same substitution the rest of that file
 * already uses). **4 stay**, all genuinely rail-shaped: "the rail carries all
 * seventeen views", "each view is reachable", "Actions/Reviews are absent for a
 * repository gh could never answer for" and "standing in Actions when it
 * disappears lands you on the graph" all need the actual nav rail —
 * `AppFrame` from `@bilo-io/shell`, fed the `nav` array `app.tsx` builds —
 * which is a different, much larger surface than `ReposPanel`. "The Changes
 * filter still behaves as Phase 17 shipped it" was dropped outright rather
 * than ported: `repos-panel.bridge.test.tsx` already asserts the identical
 * claim twice over ("the Changes view hides checkouts with nothing in them",
 * "the filter is visible while on, and reversible"). "Show all sections is
 * the escape hatch, and it persists" is trimmed to just its reload half below
 * — the escape-hatch behaviour itself moved, but a jsdom "reload" cannot
 * honestly exercise `useUiStore`'s persisted rehydration (a module singleton,
 * hydrated once at import time), the same reason
 * `settings-view.bridge.test.tsx` left an identical claim in Playwright.
 */

const MAIN = '/tmp/midnite-studio';
const FEATURE = '/tmp/midnite-studio-feature';

const entry = (path: string) => ({
  path,
  origPath: null,
  staged: 'unmodified',
  unstaged: 'modified',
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

const GITHUB_REMOTE = {
  name: 'origin',
  fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
  pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
  forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
};

/**
 * A remote `gh` cannot speak for.
 *
 * GitLab rather than "no remote at all" on purpose: the rule under test is
 * about the FORGE, and a repo with no remotes would also pass a rule that
 * merely checked whether any remote existed.
 */
const GITLAB_REMOTE = {
  name: 'origin',
  fetchUrl: 'git@gitlab.com:bilo-io/midnite-studio.git',
  pushUrl: 'git@gitlab.com:bilo-io/midnite-studio.git',
  forge: { host: 'gitlab.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'gitlab' },
};

/** A GitHub repo with two checkouts, one of them dirty. */
const base: MockFixtures = {
  ...fixtures,
  refs: [
    localRef('main', { isHead: true, worktreePath: MAIN }),
    localRef('feature/x', { worktreePath: FEATURE }),
    localRef('shelved'),
    // A tag, because `TreeSection` hides a section with nothing in it — without
    // one, "Show all sections" could not be told from a Tags section that is
    // simply empty.
    { ...localRef('v0.1.0'), fullName: 'refs/tags/v0.1.0', kind: 'tag' },
  ],
  remotes: [GITHUB_REMOTE],
  worktrees: [{ path: FEATURE, branch: 'feature/x' }],
  statusEntries: [],
  statusByWorktree: { [MAIN]: [], [FEATURE]: [entry('src/a.ts')] },
  forge: { cli: { reason: 'ready' }, runs: [], pulls: [] },
};

async function open(page: Page, data: MockFixtures = base): Promise<void> {
  await installMockBridge(page, data);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Worktrees' })).toBeVisible();
}

const rail = (page: Page, name: string) => page.getByRole('link', { name, exact: true });

/** See `clickRailLink` in `mock-bridge.ts` for why a plain `.click()` races the rail's own hover-expand. */
const clickRail = clickRailLink;

/**
 * Scoped to the repositories sidebar, because the view panes reuse these words.
 *
 * The Actions view's own heading is the literal string "Actions", so an
 * unscoped `heading` locator matches both it and the sidebar section — and the
 * assertion that matters here is always about the sidebar.
 */
const panel = (page: Page) => page.getByRole('complementary', { name: 'Repositories' });
const heading = (page: Page, name: string) =>
  panel(page).getByRole('heading', { name, exact: true });

test('the shape the user arranged the sidebar into survives a reload', async ({ page }) => {
  // The escape-hatch behaviour itself (revealing every section, and staying
  // per-view rather than also unfiltering Changes) moved to
  // `repos-panel.bridge.test.tsx`. What only a real reload can prove is that
  // the override persists — `useUiStore`'s own `persist` middleware
  // rehydrating from `localStorage` on a fresh page load.
  await open(page);
  await clickRail(page, 'Actions');
  await expect(heading(page, 'Local')).toHaveCount(0);

  await page.getByRole('button', { name: 'Show all sections' }).click();
  await expect(heading(page, 'Local')).toBeVisible();

  await page.reload();
  await expect(heading(page, 'Worktrees')).toBeVisible();
  await expect(heading(page, 'Local')).toBeVisible();
});

test('standing in Actions when it disappears lands you on the graph', async ({ page }) => {
  await open(page);
  await clickRail(page, 'Actions');
  await expect(rail(page, 'Actions')).toHaveAttribute('aria-current', 'page');

  // A repo whose remotes gh cannot speak for takes the item away; leaving the
  // pane mounted with no rail entry current reads as the rail having lost its
  // selection rather than as the view having gone.
  await open(page, { ...base, remotes: [GITLAB_REMOTE], forge: undefined });

  await expect(rail(page, 'Actions')).toHaveCount(0);
  await expect(rail(page, 'Timeline')).toHaveAttribute('aria-current', 'page');
});

test('the ungrouped rows keep their height when the rail overflows', async ({ page }) => {
  /*
    A real browser, because the claim is pure layout: flex-shrink against a
    column whose content is taller than the window. jsdom reports every box as
    0x0, so this can only be measured with `getBoundingClientRect` in a real
    engine — the decision rule in `docs/TESTING.md`.

    The bug: AppFrame gives every rail row `h-9`, but a height is not a floor.
    A flex item's automatic minimum size is its min-content size, so once the
    rail overflows, each row the browser *can* shrink drops to a single line
    box. Dashboard, Notes and Knowledge are the ones it can — they are direct
    children of the scrolling `<nav>`, while every sectioned row sits inside
    its section's `<Collapse>` grid, which clips instead. The rail then looked
    like the ungrouped items had lost their padding.
  */
  await open(page);
  // Short enough that eighteen rows plus three section headers cannot fit —
  // the overflow is the precondition, so assert it rather than assume it.
  await page.setViewportSize({ width: 1280, height: 700 });

  const dashboard = rail(page, 'Dashboard');
  await dashboard.hover();
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeVisible();

  const overflows = await dashboard.evaluate((link) => {
    const nav = link.closest('nav');
    return nav !== null && nav.scrollHeight > nav.clientHeight;
  });
  expect(overflows).toBe(true);

  const grouped = await rail(page, 'Explorer').evaluate((el) => el.getBoundingClientRect().height);
  for (const label of ['Dashboard', 'Notes', 'Knowledge']) {
    const height = await rail(page, label).evaluate((el) => el.getBoundingClientRect().height);
    expect(height, `${label} row height`).toBe(grouped);
  }
});
