// e2e-capability: computed CSS
// vitest-moved (Phase 116 C): the three tests that read no browser capability live in src/features/monitor/monitor-cluster.bridge.test.tsx.
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge, type MockFixtures } from '../test-support/mock-bridge';

/**
 * The footer's system monitor, driven through a live sample stream.
 *
 * The unit tests already cover the arithmetic underneath — the ring buffer's
 * eviction, the path geometry, the palette, the `vm_stat` formula. What none of
 * them can show is the part that only exists once the app is assembled: that
 * omitting a metric really does render one fewer readout rather than a zero,
 * that the flyout is reachable and dismissable by keyboard, and that opening it
 * actually escalates the cadence the sampler runs at.
 */

const START = 1_700_000_000_000;

/** A full sample: all four metrics readable. */
const full = (index: number, over: Record<string, number> = {}) => ({
  at: START + index * 2_000,
  cpu: 20 + index * 5,
  memory: 55,
  gpu: 30,
  disk: 72,
  memoryBytes: { used: 17_600_000_000, total: 32_000_000_000 },
  diskBytes: { used: 720_000_000_000, total: 1_000_000_000_000 },
  cpuInfo: { cores: 10, load1: 2.4 },
  ...over,
});

/** Six evenly-spaced samples — enough for a sparkline and a chart. */
const EVEN = [0, 1, 2, 3, 4, 5].map((index) => full(index));

async function open(page: Page, over: Partial<MockFixtures> = {}): Promise<void> {
  await installMockBridge(page, { ...fixtures, metricsSamples: EVEN, ...over });
  await page.goto('/');
  await expect(page.getByTestId('monitor-cluster')).toBeVisible();
}

test.describe('footer monitor', () => {

  /**
   * Every readout already tints its icon and its percentage by metric; the
   * flyout's legend and disk row are the two other places a metric's name and
   * value appear as text, so they take the same treatment — a glance at "RAM"
   * should read violet everywhere it's written, not just at the footer icon.
   *
   * Asserted against the already-coloured icon in the same row rather than a
   * hand-converted hex/rgb literal — `metricColor` returns an `hsl()` string
   * and the browser is free to round it on the way to computed `rgb()`, so
   * the icon (unchanged by this PR) is the source of truth for what that
   * rounding actually produces.
   */
  test("the flyout colours each metric's legend text and the disk row by its own hue", async ({
    page,
  }) => {
    await open(page);
    await page.getByTestId('monitor-cluster').click();
    const panel = page.getByTestId('monitor-cluster-panel');
    await expect(panel).toBeVisible();

    const cpuEntry = panel.locator('li', { hasText: 'CPU' });
    const cpuIconColor = await cpuEntry.locator('svg').evaluate((el) => getComputedStyle(el).color);
    const cpuLabelColor = await cpuEntry
      .locator('span')
      .filter({ hasText: 'CPU' })
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    expect(cpuLabelColor).toBe(cpuIconColor);

    const diskLabel = panel.locator('div.mb-1 span', { hasText: 'HDD' }).first();
    const diskIconColor = await diskLabel
      .locator('svg')
      .evaluate((el) => getComputedStyle(el).color);
    const diskLabelColor = await diskLabel.evaluate((el) => getComputedStyle(el).color);
    expect(diskLabelColor).toBe(diskIconColor);
  });
});
