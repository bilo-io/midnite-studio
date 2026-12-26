import { expect, test, type Page } from '@playwright/test';

import { fixtures, installMockBridge, prepareForVisualCapture, setTheme } from '../shots-helper';

/**
 * The diff, unified and side by side (Phase 82 Theme D, second slice).
 *
 * Browser capability: appearance. The add/delete washes, the intraline mark over them, the syntax colours
 * inside both and the gutter's alignment are one stack of layers. `diff-view.spec.ts` proves a coloured
 * span exists; its header names what the colours look like as this layer's job.
 */
const windowFile = (page: Page) =>
  page.getByTestId('commit-files').filter({ visible: true }).getByRole('button', { name: /window\.ts/ });

async function openDiff(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 620 });
  await installMockBridge(page, fixtures);
  await page.goto('/');
  await page.getByText('feat(phase-11): package, install and run from /Applications').click();
  await windowFile(page).click();
  await expect(page.getByTestId('diff-view')).toBeVisible();
}

for (const theme of ['light', 'dark'] as const) {
  for (const layout of ['unified', 'split'] as const) {
    test(`a changed file, ${layout} (${theme})`, async ({ page }) => {
      await openDiff(page);
      if (theme === 'dark') await setTheme(page, 'dark');
      if (layout === 'split') await page.getByRole('button', { name: 'Switch to side-by-side diff' }).click();
      const diff = page.getByTestId('diff-view');
      // Highlighting lands from requestIdleCallback; the last added line is the last to be coloured.
      await expect(
        diff.locator('[data-line-kind="add"]').filter({ hasText: 'titleBarStyle' }).locator('span[style*="color"]').first(),
      ).toBeVisible();
      await prepareForVisualCapture(page);
      await page.mouse.move(0, 0);
      await expect(diff).toHaveScreenshot(`diff-${layout}-${theme}.png`);
    });
  }
}
