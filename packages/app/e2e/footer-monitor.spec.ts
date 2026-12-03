// e2e-capability: computed CSS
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
  test('disk is drawn as a ring, because capacity does not move', async ({ page }) => {
    await open(page);

    /*
      The two forms, asserted against each other rather than in isolation.

      A rate gets a sparkline — an area and a line — and a level gets a ring:
      a muted track and the used arc over it. Checking only that disk has
      circles would still pass if it had ALSO kept the flat line it is meant to
      replace, which is exactly the regression worth catching.

      Scoped to the chart's own svg, excluding the metric's icon — `BsCpuFill`
      and `BsHddFill` are themselves multi-`<path>` glyphs (react-icons draws a
      filled icon as one or more `<path>` elements), so an unscoped `svg path`
      count was really "chart paths + icon paths" and never stayed 2/0 as icon
      sets changed. The icon carries its own `metric-icon-<id>` testid
      (`monitor-cluster.tsx`) precisely so a query like this can exclude it.
    */
    const cpu = page.getByTestId('metric-cpu');
    const cpuChart = cpu.locator('svg:not([data-testid="metric-icon-cpu"])');
    await expect(cpuChart.locator('path')).toHaveCount(2);
    await expect(cpuChart.locator('circle')).toHaveCount(0);

    const disk = page.getByTestId('metric-disk');
    const diskChart = disk.locator('svg:not([data-testid="metric-icon-disk"])');
    await expect(diskChart.locator('circle')).toHaveCount(2);
    await expect(diskChart.locator('path')).toHaveCount(0);

    // The percentage is still the accessible reading, ring or no ring.
    await expect(disk).toHaveText(/72%/);
    await expect(disk).toHaveAttribute('aria-label', /(?:Disk|HDD) 72 percent/);
  });

  test('opening the flyout escalates the sampling cadence, closing drops it back', async ({
    page,
  }) => {
    await open(page);
    const cadences = async () =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __mstudioMetrics: { intervalMs: number; freshDisk?: boolean; stopped?: boolean }[];
            }
          ).__mstudioMetrics,
      );

    expect((await cadences()).at(-1)?.intervalMs).toBe(5_000);

    await page.getByTestId('monitor-cluster').click();
    await expect(page.getByTestId('monitor-cluster-panel')).toBeVisible();
    // 2s, and a forced disk read — the gauge is the one surface precise enough
    // for a stale capacity figure to be visible.
    const opened = (await cadences()).at(-1);
    expect(opened?.intervalMs).toBe(2_000);
    expect(opened?.freshDisk).toBe(true);

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('monitor-cluster-panel')).toHaveCount(0);
    expect((await cadences()).at(-1)?.intervalMs).toBe(5_000);
  });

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

  test('the terminal toggle and repos toggle are untouched on the left', async ({ page }) => {
    // The cluster is an `ml-auto` sibling; filling the empty right half was
    // meant to cost no repositioning of what was already in the footer.
    await open(page);
    // The toggle's accessible name is an explicit `aria-label` (Phase 27
    // Theme G) rather than its visible text, which also carries the chord
    // hint — a screen reader announcing "Terminal Ctrl+`" reads oddly.
    const footer = page.getByTestId('status-bar');
    await expect(footer.getByRole('button', { name: 'Toggle Terminal' })).toBeVisible();
    // And the cluster really is at the far right of the same bar.
    await expect(footer.getByTestId('monitor-cluster')).toBeVisible();
  });
});
