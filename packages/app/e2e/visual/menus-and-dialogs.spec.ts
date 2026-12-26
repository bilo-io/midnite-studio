import { expect, test, type Page } from '@playwright/test';

import { animationsSettled } from '../conditions';
import { fixtures, freezeClock, installMockBridge, prepareForVisualCapture, setTheme, type MockFixtures } from '../shots-helper';

/**
 * Floating surfaces: the midnite menu, a destructive confirm and the monitor flyout
 * (Phase 82 Theme D, second slice).
 *
 * Browser capability: appearance. The menu's gradient edge is a conic gradient painted by the border box,
 * and its two-line rows set a smaller, lighter sub-text under each label. The confirm is the last thing
 * between a user and lost commits, so its danger treatment is worth pinning. The flyout tints every
 * metric's icon, name and line by one hue.
 */
const REPO = 'midnite-studio';

async function open(page: Page, theme: 'light' | 'dark', data: MockFixtures = fixtures): Promise<void> {
  await installMockBridge(page, data);
  await show(page, theme);
}

async function show(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();
  if (theme === 'dark') await setTheme(page, 'dark');
}

/** The mock bridge answers `blastRadius` with nothing, and the count is the part of the dialog that matters. */
async function openWithBlastRadius(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await installMockBridge(page, fixtures);
  await page.addInitScript(() => {
    const host = (window as unknown as { midniteStudio: { ops: object } }).midniteStudio;
    const blastRadius = async () => ({
      count: 2,
      sample: [
        { sha: '4c1a9b2'.padEnd(40, '0'), subject: 'feat(graph): resizable columns' },
        { sha: '7c521fe'.padEnd(40, '0'), subject: 'fix(graph): lane recycling off by one' },
      ],
    });
    // The mock's `ops` is itself a Proxy that answers every key, so assigning to it does nothing.
    host.ops = new Proxy(host.ops, {
      get: (target, key) => (key === 'blastRadius' ? blastRadius : (Reflect.get(target, key) as unknown)),
    });
  });
  await show(page, theme);
}

for (const theme of ['light', 'dark'] as const) {
  test(`the midnite menu's described rows and gradient edge (${theme})`, async ({ page }) => {
    await open(page, theme);
    await page.getByRole('button', { name: `Run a midnite skill on ${REPO}` }).click();
    await page.getByRole('menuitem', { name: 'Tasks', exact: true }).hover();
    await expect(page.getByRole('menu')).toHaveCount(2);
    await prepareForVisualCapture(page);
    await animationsSettled(page);
    await expect(page.getByRole('menu').nth(1)).toHaveScreenshot(`midnite-submenu-${theme}.png`);
  });

  test(`a hard reset's danger confirm, with the commits it would orphan (${theme})`, async ({ page }) => {
    await openWithBlastRadius(page, theme);
    await page
      .getByText('feat(phase-11): package, install and run from /Applications')
      .first()
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Reset .* to here/ }).hover();
    await page.getByRole('menuitem', { name: 'Hard — discard changes' }).click();
    const dialog = page.getByRole('dialog', { name: /^Hard reset/ }).locator('> div');
    await expect(dialog.getByText('2 commits will no longer be reachable from any branch.')).toBeVisible();
    await prepareForVisualCapture(page);
    await page.mouse.move(0, 0);
    await animationsSettled(page);
    await expect(dialog).toHaveScreenshot(`confirm-hard-reset-${theme}.png`);
  });

  test(`the system monitor flyout, each metric in its own hue (${theme})`, async ({ page }) => {
    await freezeClock(page);
    const start = 1_787_745_000_000;
    await open(page, theme, {
      ...fixtures,
      metricsSamples: [22, 35, 31, 48, 44, 61].map((cpu, i) => ({
        at: start + i * 2_000,
        cpu,
        memory: 55 + i,
        gpu: 30 - i * 2,
        disk: 72,
        memoryBytes: { used: 17_600_000_000, total: 32_000_000_000 },
        diskBytes: { used: 720_000_000_000, total: 1_000_000_000_000 },
        cpuInfo: { cores: 10, load1: 2.4 },
      })),
    });
    await page.getByTestId('monitor-cluster').click();
    const panel = page.getByTestId('monitor-cluster-panel');
    await expect(panel.locator('li', { hasText: 'CPU' })).toBeVisible();
    await prepareForVisualCapture(page);
    await page.mouse.move(0, 0);
    await animationsSettled(page);
    await expect(panel).toHaveScreenshot(`monitor-flyout-${theme}.png`);
  });
}
