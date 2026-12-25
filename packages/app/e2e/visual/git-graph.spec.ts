import { expect, test, type Locator, type Page } from '@playwright/test';

import { nextFrames } from '../conditions';
import { openCiGraph } from '../graph-ci-fixture';
import {
  fixtures,
  freezeClock,
  installMockBridge,
  type MockFixtures,
  prepareForVisualCapture,
  REPRODUCIBLE_NOW_S,
  seedUiState,
  setTheme,
} from '../shots-helper';

/**
 * The commit graph's rows (Phase 82 Theme D, second slice).
 *
 * Browser capability: appearance. The lanes, edges and nodes are SVG geometry, and every tint resolves
 * `--lane-h/s/l` at computed-style time. `graph-recency`, `graph-selection` and `graph-themes` read one
 * property of one element each; a crop also sees the edge shapes, the node, the chip and their spacing.
 *
 * Avatars fall back to initials (the network is stubbed), and the clock is frozen BEFORE first render:
 * the date column and the recency tiers both read `Date.now()`.
 */
const sha = (i: number) => `${i}`.padStart(40, 'a');

const AUTHORS = [
  { name: 'Ada Lovelace', email: 'ada@example.com' },
  { name: 'Grace Hopper', email: 'grace@example.com' },
  { name: 'Alan Turing', email: 'alan@example.com' },
];

const commit = (i: number, parents: number[], subject: string, secondsAgo: number) => {
  const author = AUTHORS[i % AUTHORS.length]!;
  return {
    sha: sha(i),
    parents: parents.map(sha),
    authorName: author.name,
    authorEmail: author.email,
    authorDate: REPRODUCIBLE_NOW_S - secondsAgo,
    committerDate: REPRODUCIBLE_NOW_S - secondsAgo,
    subject,
    refs: [],
  };
};

const edge = (fromLane: number, toLane: number, type: string, colorIdx: number) => ({ fromLane, toLane, type, colorIdx });

/** A branch opening, a lane alongside, then the merge that closes it. */
const DAY = 86_400;
const HISTORY = [
  {
    row: 0, lane: 0, colorIdx: 0, through: [], laneCount: 2,
    edges: [edge(0, 0, 'branch', 0), edge(0, 0, 'merge', 0), edge(0, 1, 'merge', 1)],
    commit: commit(0, [2, 1], 'feat(graph): merge the feature branch', 2 * DAY),
  },
  {
    row: 1, lane: 1, colorIdx: 1, through: [], laneCount: 2,
    edges: [edge(0, 0, 'straight', 0), edge(1, 1, 'branch', 1), edge(1, 1, 'merge', 1)],
    commit: commit(1, [3], 'feat(graph): resizable columns', 3 * DAY),
  },
  {
    row: 2, lane: 0, colorIdx: 0, through: [], laneCount: 2,
    edges: [edge(0, 0, 'branch', 0), edge(0, 0, 'merge', 0), edge(1, 1, 'straight', 1)],
    commit: commit(2, [3], 'fix(graph): lane recycling off by one', 4 * DAY),
  },
  {
    row: 3, lane: 0, colorIdx: 0, through: [], laneCount: 2,
    edges: [edge(0, 0, 'branch', 0), edge(1, 0, 'branch', 1), edge(0, 0, 'merge', 0)],
    commit: commit(3, [4], 'chore: the commit both lanes came from', 5 * DAY),
  },
  {
    row: 4, lane: 0, colorIdx: 0, through: [], laneCount: 1,
    edges: [edge(0, 0, 'branch', 0)],
    commit: commit(4, [], 'initial commit', 6 * DAY),
  },
];

const ref = (name: string, fullName: string, kind: string, target: number, isHead = false) => ({
  name,
  fullName,
  kind,
  sha: sha(target),
  upstream: null,
  isHead,
  worktreePath: null,
});

const history: MockFixtures = {
  ...fixtures,
  graphRows: HISTORY,
  refs: [
    ref('main', 'refs/heads/main', 'localBranch', 0, true),
    ref('feat/columns', 'refs/heads/feat/columns', 'localBranch', 1),
    ref('v0.1.0', 'refs/tags/v0.1.0', 'tag', 4),
  ],
};

/** One commit per recency tier, aged mid-band (see `graph-recency.spec.ts`), newest first. */
const TIERS = [
  { secondsAgo: 180, colorIdx: 0, subject: 'fresh: under twelve minutes' },
  { secondsAgo: 960, colorIdx: 1, subject: 'recent: sixteen minutes' },
  { secondsAgo: 1680, colorIdx: 2, subject: 'fading: twenty-eight minutes' },
  { secondsAgo: 2880, colorIdx: 0, subject: 'muted: forty-eight minutes' },
  { secondsAgo: 7200, colorIdx: 3, subject: 'normal: two hours' },
];

const recency: MockFixtures = {
  ...fixtures,
  refs: [],
  graphRows: TIERS.map((tier, i) => ({
    row: i,
    lane: i,
    colorIdx: tier.colorIdx,
    through: [],
    laneCount: TIERS.length,
    edges: [edge(i, i, 'straight', tier.colorIdx)],
    commit: commit(i, i + 1 < TIERS.length ? [i + 1] : [], tier.subject, tier.secondsAgo),
  })),
};

/** Short enough that the grid is rows, not an empty pane under them. */
const VIEWPORT = { width: 1200, height: 390 };

async function openGraph(page: Page, data: MockFixtures, theme: 'light' | 'dark'): Promise<void> {
  await freezeClock(page);
  await page.setViewportSize(VIEWPORT);
  await page.route('**gravatar.com/**', (route) => route.fulfill({ status: 404, body: '' }));
  await installMockBridge(page, data);
  await page.goto('/graph');
  await page
    .locator('aside[aria-label="Repositories"]')
    .getByRole('button', { name: 'midnite-studio', exact: true })
    .click();
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();
  if (theme === 'dark') await setTheme(page, 'dark');
}

/** Pointer parked off the rows, so no hover fill is in the crop; the floating FAB overlaps the grid's corner. */
async function capture(page: Page, name: string, target: Locator = page.locator('[role="grid"]')): Promise<void> {
  await prepareForVisualCapture(page);
  await page
    .getByRole('button', { name: 'Open quick access panel' })
    .evaluate((el) => { (el as HTMLElement).style.visibility = 'hidden'; });
  await page.mouse.move(0, 0);
  await nextFrames(page);
  await expect(target).toHaveScreenshot(name);
}

for (const theme of ['light', 'dark'] as const) {
  test(`lanes, a merge, and the HEAD, branch and tag chips (${theme})`, async ({ page }) => {
    await openGraph(page, history, theme);
    await expect(page.getByText('initial commit')).toBeVisible();
    await capture(page, `graph-lanes-${theme}.png`);
  });

  test(`the five recency tiers, fresh to normal (${theme})`, async ({ page }) => {
    await openGraph(page, recency, theme);
    await expect(page.getByText('normal: two hours')).toBeVisible();
    await capture(page, `graph-recency-${theme}.png`);
  });

  test(`a selected commit tints its row, ink, node and chip (${theme})`, async ({ page }) => {
    await openGraph(page, history, theme);
    // Lane 1: its hue is not the accent's, so a crop where the two were swapped would differ.
    const row = page.locator('[role="row"]').filter({ hasText: 'feat(graph): resizable columns' }).first();
    await row.click();
    await expect(row).toHaveAttribute('aria-selected', 'true');
    // The row alone: selecting a commit also opens its panel inside the grid.
    await capture(page, `graph-selected-${theme}.png`, row);
  });

  test(`the CI column draws every run state (${theme})`, async ({ page }) => {
    await freezeClock(page);
    await page.setViewportSize({ ...VIEWPORT, height: 440 });
    await openCiGraph(page);
    if (theme === 'dark') await setTheme(page, 'dark');
    await capture(page, `graph-ci-column-${theme}.png`);
  });
}

/** The styles other than the default, `git-graph` (`graph-lanes-*` above): each draws its own edges, nodes and row height. */
for (const style of ['classic', 'git-extensions', 'sourcetree', 'gitkraken'] as const) {
  test(`the ${style} graph style`, async ({ page }) => {
    await seedUiState(page, { graphTheme: style });
    await openGraph(page, history, 'dark');
    await capture(page, `graph-style-${style}.png`);
  });
}
