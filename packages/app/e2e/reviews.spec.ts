// e2e-capability: getBoundingClientRect, paint/z-order
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge, type MockFixtures } from '../test-support/mock-bridge';

/**
 * The pull-request detail: Files, Conversation and Checks.
 *
 * The parsers underneath are covered under bare vitest against captured `gh`
 * output. What only a browser can show is the part that motivated the theme —
 * that opening a pull request in the app puts its diff, its discussion and its
 * CI verdict one click apart, and that each tab pays for its own fetch rather
 * than all three loading on arrival.
 *
 * Phase 116 C2: the tab-content tests moved to
 * `src/compose/forge/reviews/pr-detail-tabs.bridge.test.tsx`; the terminal-header
 * hit-test below needs real layout and paint order.
 */

const MAIN = '/tmp/midnite-studio';

const REMOTES = [
  {
    name: 'origin',
    fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
    pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
    forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
  },
];

const HEAD_SHA = 'a'.repeat(40);

const pull = {
  number: 42,
  title: 'Reviews page',
  state: 'open',
  isDraft: false,
  reviewDecision: 'APPROVED',
  checks: 'passing',
  headBranch: 'feature/reviews',
  author: 'bilo',
  url: 'https://github.com/bilo-io/midnite-studio/pull/42',
};

const pullDetail = {
  body: 'Why this exists: reading a PR should not need a browser.',
  headSha: HEAD_SHA,
  baseBranch: 'main',
  additions: 120,
  deletions: 8,
  changedFiles: 2,
  mergeable: 'MERGEABLE',
};

const run = {
  id: '1',
  name: 'CI',
  status: 'completed',
  conclusion: 'failure',
  headBranch: 'feature/reviews',
  headSha: HEAD_SHA,
  createdAt: '2026-08-26T10:00:00Z',
  url: 'https://github.com/bilo-io/midnite-studio/actions/runs/1',
  event: 'pull_request',
  workflowId: '900',
  workflowName: 'CI',
  number: 128,
};

const base: MockFixtures = {
  ...fixtures,
  remotes: REMOTES,
  statusEntries: [],
  statusByWorktree: { [MAIN]: [] },
};

const withPull = (over: Partial<NonNullable<MockFixtures['forge']>> = {}): MockFixtures => ({
  ...base,
  forge: {
    cli: { reason: 'ready' },
    pulls: [pull],
    pullDetail: { '42': pullDetail },
    ...over,
  },
});

/**
 * Click the PR row, from the middle of the viewport.
 *
 * Playwright's auto-scroll brings a row to the *top* of its scroll container,
 * which is exactly where the sticky "All Pull Requests" section header sits —
 * so the click is intercepted by the header, retried, re-scrolled to the same
 * place, and intercepted again until the test times out. It is a scroll-position
 * artifact rather than a product fault (a real user scrolls the row clear before
 * reaching for it), but it made this file fail roughly one run in three, which
 * is intolerable now that CI blocks on it. Centring the row first puts it well
 * clear of the header.
 */
async function openPullRow(page: Page): Promise<void> {
  const row = page.getByText('Reviews page', { exact: true });
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await row.click();
}

/** Open the app, expand Reviews, and click into PR #42. */
async function openPull(page: Page, data: MockFixtures): Promise<void> {
  await installMockBridge(page, data);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Worktrees' })).toBeVisible();

  await page.getByRole('button', { name: 'Reviews', exact: true }).click();
  // The section is a heading over three lazy scopes now — the rows live under
  // one of them, and nothing is fetched until that one is opened.
  await page.getByRole('button', { name: 'All Pull Requests', exact: true }).click();
  await openPullRow(page);
  await expect(page.getByRole('region', { name: 'Pull request #42' })).toBeVisible();

  /*
    A PR opens on Overview, not on Files — see `PrDetail`'s own note: the first
    question a PR answers is "what is this?", and the description used to sit in
    the header. Every spec below is about a tab's contents, so the helper puts
    the tab it is about on screen. The landing tab itself is asserted once, by
    the test directly under this helper, so a future change to that default
    fails one test that names the decision instead of all of them.
  */
  await page.getByRole('tab', { name: 'Files' }).click();
  await expect(page.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true');
}

/**
 * A tall detail pane must never be drawn over the terminal.
 *
 * The Checks tab is the worst case in the app: a PR header sized by its
 * description, a job tree and a log pane, three of whose four chrome rows
 * refuse to shrink. Squeeze the column — a short window with the terminal
 * open — and the surplus used to spill straight out of the view and across the
 * terminal's own header, because nothing between them clipped and CSS paints an
 * earlier sibling's TEXT after a later sibling's BACKGROUND.
 *
 * Hit-testing across the strip is the honest assertion. `toBeVisible()` would
 * pass on a header buried under another pane's rows, and a bounding-box check
 * would pass on content that is clipped but still laid out where it was.
 */
test('the terminal header is never painted over by a squeezed detail pane', async ({ page }) => {
    // Short enough that the 288px terminal leaves the Checks tab less room than
    // its own chrome needs — the condition, not an incidental viewport.
    await page.setViewportSize({ width: 1280, height: 620 });

    await openPull(
      page,
      withPull({
        pullDetail: {
          '42': {
            ...pullDetail,
            // A description long enough to hit the header's own `max-h-40` cap,
            // which is what leaves the tab panel short.
            body: Array.from(
              { length: 40 },
              (_, at) => `Paragraph ${at + 1} of the description.`,
            ).join('\n\n'),
          },
        },
        runs: [run],
        runDetail: {
          '1': {
            jobs: [
              {
                id: '10',
                name: 'typecheck',
                status: 'completed',
                conclusion: 'failure',
                startedAt: '2026-08-26T10:00:10Z',
                completedAt: '2026-08-26T10:01:00Z',
                url: 'https://github.com/bilo-io/midnite-studio/actions/runs/1/job/10',
                steps: [],
              },
            ],
          },
        },
        runLogs: {
          '1': {
            lines: Array.from(
              { length: 200 },
              (_, at) => `typecheck\tRun tsc\t2026-08-26T10:00:11Z line ${at + 1}`,
            ),
          },
        },
      }),
    );

    await page.getByRole('tab', { name: /Checks/ }).click();
    await expect(page.getByRole('list', { name: 'Jobs' }).getByText('typecheck')).toBeVisible();

    await page.keyboard.press('Control+`');
    const header = page.locator('[data-terminal-header]');
    await expect(header).toBeVisible();
    /*
    The frame opens on a 200ms height transition, and the header is "visible" from
    its first frame — when the panel is a few pixels tall and the header's centre
    still sits under the status bar. Probe only once the frame has stopped growing.
  */
    const frame = page.locator('[data-terminal-frame]');
    await expect
      .poll(() => frame.evaluate((el) => Math.round(el.getBoundingClientRect().height)))
      .toBe(288);

    const box = await header.boundingBox();
    expect(box).not.toBeNull();

    /*
    Sampled across the whole width rather than at one point: the spill lands
    over the detail pane's own columns on the right, and a single probe near
    the label on the left would have passed throughout the bug.
  */
    const probes = Array.from({ length: 24 }, (_, at) => ({
      x: box!.x + ((at + 0.5) * box!.width) / 24,
      y: box!.y + box!.height / 2,
    }));

    const strays = await page.evaluate(
      (points) =>
        points
          .map(({ x, y }) => {
            const hit = document.elementFromPoint(x, y);
            if (hit?.closest('[data-terminal-panel]')) return null;
            return {
              x: Math.round(x),
              tag: hit?.tagName ?? 'none',
              text: hit?.textContent?.slice(0, 40) ?? '',
            };
          })
          .filter((entry) => entry !== null),
      probes,
    );

    expect(strays).toEqual([]);
  },
);
