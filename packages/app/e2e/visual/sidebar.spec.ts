import { expect, test, type Page } from '@playwright/test';

import { fixtures, freezeClock, installMockBridge, type MockFixtures, prepareForVisualCapture, REPRODUCIBLE_REMOTE, setTheme } from '../shots-helper';

/**
 * The repositories sidebar: a repo row's marks, and the pull request list (Phase 82 Theme D, second slice).
 *
 * Browser capability: appearance. The repo row rests its midnite and git marks at half strength, with git
 * in its own brand orange whatever the accent. A pull request says draft, checks and review decision by
 * colour and glyph alone. The unit suites prove which class or label each gets.
 */
const pull = (number: number, title: string, over: Record<string, unknown>) => ({
  number,
  title,
  state: 'open',
  isDraft: false,
  reviewDecision: null,
  checks: null,
  headBranch: `feature/${number}`,
  author: 'ada',
  url: `https://github.com/bilo-io/midnite-studio/pull/${number}`,
  ...over,
});

const data: MockFixtures = {
  ...fixtures,
  remotes: [REPRODUCIBLE_REMOTE],
  forge: {
    cli: { reason: 'ready' },
    pulls: [
      pull(45, 'Approved and green', { reviewDecision: 'APPROVED', checks: 'passing' }),
      pull(44, 'Changes requested', { reviewDecision: 'CHANGES_REQUESTED', checks: 'failing' }),
      pull(43, 'Checks still running', { reviewDecision: 'REVIEW_REQUIRED', checks: 'pending' }),
      pull(42, 'A draft', { isDraft: true }),
    ],
  },
};

async function open(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await freezeClock(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await installMockBridge(page, data);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Worktrees' })).toBeVisible();
  if (theme === 'dark') await setTheme(page, 'dark');
}

for (const theme of ['light', 'dark'] as const) {
  test(`the sidebar with every pull request state (${theme})`, async ({ page }) => {
    await open(page, theme);
    await page.getByRole('button', { name: 'Reviews', exact: true }).click();
    await page.getByRole('button', { name: 'All Pull Requests', exact: true }).click();
    await expect(page.getByText('A draft', { exact: true })).toBeVisible();
    await prepareForVisualCapture(page);
    await page.mouse.move(900, 400);
    await expect(page.getByRole('complementary', { name: 'Repositories' })).toHaveScreenshot(`sidebar-reviews-${theme}.png`);
  });
}
