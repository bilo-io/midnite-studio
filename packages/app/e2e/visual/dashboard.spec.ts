import { expect, test } from '@playwright/test';

import {
  buildReproducibleHistory,
  fixtures,
  freezeClock,
  installMockBridge,
  type MockFixtures,
  prepareForVisualCapture,
  setTheme,
} from '../shots-helper';

/**
 * The dashboard's contribution heatmap (Phase 82 Theme D, second slice).
 *
 * Browser capability: appearance. The heatmap IS a colour ramp: five levels of one data hue, a different
 * ramp per theme. The unit suite proves which level a day gets, not that two levels can be told apart.
 */
/** Twenty weeks is what the tile shows without scrolling, so no column is cut. */
const data: MockFixtures = { ...fixtures, stats: { ...buildReproducibleHistory({ daysBack: 140 }), commitsScanned: 400 } };

for (const theme of ['light', 'dark'] as const) {
  test(`twenty weeks of commits as a heatmap (${theme})`, async ({ page }) => {
    await freezeClock(page);
    await page.setViewportSize({ width: 1600, height: 900 });
    await installMockBridge(page, data);
    await page.goto('/');
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    const tile = page.getByRole('region', { name: 'Commit calendar' });
    await expect(tile).toBeVisible();
    if (theme === 'dark') await setTheme(page, 'dark');
    await prepareForVisualCapture(page);
    await page.mouse.move(0, 0);
    await expect(tile).toHaveScreenshot(`dashboard-heatmap-${theme}.png`);
  });
}
