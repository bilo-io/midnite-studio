// e2e-capability: getBoundingClientRect, real pointer hover
import { expect, test, type Locator, type Page } from '@playwright/test';

import { installMockBridge, type MockFixtures } from '../test-support/mock-bridge';

/**
 * Phase 12 Theme C + F: the ref chip as a control, and the row polish around it.
 *
 * Phase 116 Theme C, wave C4: 10 of this file's 11 tests moved to
 * `src/features/graph/ref-sync.bridge.test.tsx` (hover strip, push scope, disabled pull,
 * context menu, row polish: all DOM, roles and recorded ops). **1 stays**: the strip must not
 * reflow the row, which needs `getBoundingClientRect` after a real layout.
 *
 * The enablement rules themselves are unit-tested in `ref-sync.test.ts`; what
 * needs a browser is everything those rules are useless without — that the
 * hover strip actually appears, that clicking it reaches the right git op with
 * the right scope, that a disabled control still explains itself, and that
 * expanding it does not shove the row's other columns sideways.
 *
 * The reflow assertion is the one worth spelling out: an overlay that reflows
 * looks fine in a screenshot and is intolerable in use, because the subject you
 * were reading jumps as the pointer crosses a chip two columns away.
 */
const sha = (i: number) => `${i}`.padStart(40, 'b');

const commit = (i: number, parents: string[], subject: string) => ({
  sha: sha(i),
  parents,
  authorName: 'Ada Lovelace',
  authorEmail: 'ada@example.com',
  authorDate: 1_787_000_000 - i * 3600,
  committerDate: 1_787_000_000 - i * 3600,
  subject,
  refs: [],
});

const row = (i: number, parents: string[], subject: string) => ({
  row: i,
  commit: commit(i, parents, subject),
  lane: 0,
  through: [],
  laneCount: 1,
  colorIdx: 0,
  edges:
    parents.length > 0
      ? [{ type: 'straight' as const, fromLane: 0, toLane: 0, colorIdx: 0 }]
      : [],
});

/**
 * `main` diverged, `feature/ahead` ahead only, `feature/behind` behind only,
 * and `feature/solo` with no upstream at all — the four states the theme has to
 * tell apart, one per row so no two chips can be confused for each other.
 */
const REFS = [
  {
    name: 'main',
    fullName: 'refs/heads/main',
    kind: 'localBranch',
    sha: sha(0),
    isHead: true,
    worktreePath: '/tmp/repo',
    upstream: { name: 'origin/main', ahead: 2, behind: 5, gone: false },
  },
  {
    name: 'feature/ahead',
    fullName: 'refs/heads/feature/ahead',
    kind: 'localBranch',
    sha: sha(2),
    isHead: false,
    worktreePath: null,
    upstream: { name: 'origin/feature/ahead', ahead: 3, behind: 0, gone: false },
  },
  {
    name: 'feature/behind',
    fullName: 'refs/heads/feature/behind',
    kind: 'localBranch',
    sha: sha(4),
    isHead: false,
    worktreePath: null,
    upstream: { name: 'origin/feature/behind', ahead: 0, behind: 4, gone: false },
  },
  {
    name: 'feature/solo',
    fullName: 'refs/heads/feature/solo',
    kind: 'localBranch',
    sha: sha(6),
    isHead: false,
    worktreePath: null,
    upstream: null,
  },
];

const FIXTURES: MockFixtures = {
  commitDetails: {
    [sha(0)]: {
      sha: sha(0),
      parents: [],
      subject: 'the tip',
      body: '',
      author: { name: 'Bilo Lwabona', email: 'bilo.lwabona@gmail.com', date: 1_787_000_000 },
      committer: { name: 'Bilo Lwabona', email: 'bilo.lwabona@gmail.com', date: 1_787_000_000 },
      stat: '',
      files: [],
    },
  },
  diffs: {},
  graphRows: [
    row(0, [sha(1)], 'the tip'),
    row(1, [sha(2)], 'filler'),
    row(2, [sha(3)], 'ahead only'),
    row(3, [sha(4)], 'filler'),
    row(4, [sha(5)], 'behind only'),
    row(5, [sha(6)], 'filler'),
    row(6, [], 'no upstream'),
  ],
  refs: REFS,
  remotes: [
    {
      name: 'origin',
      fetchUrl: 'https://github.com/bilo-io/midnite-studio.git',
      pushUrl: 'https://github.com/bilo-io/midnite-studio.git',
      forge: {
        host: 'github.com',
        owner: 'bilo-io',
        repo: 'midnite-studio',
        kind: 'github',
      },
    },
  ],
  statusEntries: [],
};

/**
 * An element's x once the layout has stopped moving.
 *
 * Waiting for the chip to appear is not enough. The gutter's width is derived
 * from the widest `laneCount` in the streamed rows and then re-clamped against
 * the persisted column width, so the subject column keeps shifting for a beat
 * after the first paint — by ~13px in this fixture. A baseline taken during
 * that window makes the settling look like the hover's doing, which is exactly
 * the wrong conclusion for a test whose whole subject is reflow.
 */
async function stableX(locator: Locator): Promise<number> {
  let last = Number.NaN;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const box = await locator.boundingBox();
    const x = box?.x ?? Number.NaN;
    if (x === last) return x;
    last = x;
    await locator.page().waitForTimeout(50); // allow-timeout: polling loop: sample the box position every 50ms until it stops moving
  }
  throw new Error('layout never settled');
}

async function openGraph(page: Page, fixtures: MockFixtures = FIXTURES) {
  await installMockBridge(page, fixtures);
  await page.goto('/');
  await expect(page.getByRole('row').first()).toBeVisible();
}

/**
 * The chip carrying a branch name, IN THE GRAPH.
 *
 * Scoped to the grid deliberately: the repositories sidebar lists the same four
 * branches, so an unscoped locator resolves to the sidebar's copy and every
 * hover in this file would act on the wrong element — while still finding
 * something, which is the failure mode that wastes the most time.
 */
const chip = (page: Page, name: string) =>
  page.getByRole('grid').getByRole('button', { name: new RegExp(`^${name}\\b`) }).first();

/**
 * The hover strip for one branch.
 *
 * Located by its group name rather than by position in the tree: the strip is
 * portalled to <body> to escape the BRANCH / TAG cell's `overflow-hidden`, so
 * it is not a descendant of the grid at all.
 *
 * Naming the group is also what makes the negative assertions meaningful. The
 * title bar and the repositories sidebar each carry their own Fetch/Pull/Push
 * cluster, so an unscoped `toHaveCount(0)` for /^Pull/ could never pass however
 * correct the badge was — and a grid-scoped one now passes however BROKEN it
 * is, since the strip lives outside the grid.
 */
const strip = (page: Page, branch: string) =>
  page.getByRole('group', { name: `Sync ${branch}` });

const syncButton = (page: Page, branch: string, name: string | RegExp) =>
  strip(page, branch).getByRole('button', { name });

test.describe('ref badge sync controls', () => {
  test('expanding the strip does not move anything else in the row', async ({ page }) => {
    await openGraph(page);

    const subject = page.getByText('the tip', { exact: true });
    await expect(chip(page, 'main')).toBeVisible();
    const before = await stableX(subject);

    await chip(page, 'main').hover();
    await expect(syncButton(page, 'main', /^Push 2 commits/)).toBeVisible();

    /*
      Exactly equal, now that the baseline is a settled one. The bug this guards
      against moved the subject 4.4px: the strip was an in-flow sibling inside
      the BRANCH / TAG cell, which also meant `overflow-hidden` was clipping it
      out of sight while it still satisfied `toBeVisible()`.
    */
    expect(await stableX(subject)).toBe(before);
  });
});
