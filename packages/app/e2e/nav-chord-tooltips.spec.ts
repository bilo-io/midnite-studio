// e2e-capability: getBoundingClientRect, pointer drag, real pointer hover
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge } from '../test-support/mock-bridge';

/**
 * The rail teaches its own chords.
 *
 * The unit tests own the map (`nav-chords.test.ts`); what only the assembled
 * app can show is that the bubble reaches the DOM on hover, carries the chord
 * and NOT a second copy of the label the expanded row is already showing, and
 * stays away entirely from the rows that have no chord.
 *
 * Phase 116 Theme C, wave C4: three of the four tests (Explorer/Search chords, the chord-free row,
 * the lock button) moved to `src/components/nav-chords.test.ts`, which reads the same text off
 * `navChord`/`commandChord`. **1 stays**: the bubble itself reaching the DOM on a real pointer hover,
 * carrying the chord and not the label.
 *
 * Chords are asserted as `⌘⇧G|Ctrl+Shift+G` because `displayChord` renders the
 * modifier the running platform actually has — the suite runs on macOS locally
 * and Linux in CI, and a bare `⌘⇧G` would pass in exactly one of them.
 *
 * `⌘⇧`, not macOS's own `⇧⌘`: `displayChord` substitutes `Mod+` before `Shift+`,
 * so that is what every chord hint in the app has always read. Fixing the order
 * is a change to that helper and to every surface at once, not to this suite.
 */

async function open(page: Page): Promise<void> {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await expect(page.getByTestId('status-bar')).toBeVisible();
}

/**
 * Hover a rail row and wait out its reflow before reading the tooltip.
 *
 * The rail is a strip of icons until hovered, so the first `hover()` lands on
 * the collapsed icon and immediately starts the expand — which moves the row
 * out from under the pointer, and a pointer that has left cancels the bubble
 * before its 400ms open delay elapses. Waiting for the row's own label (the
 * expansion's observable end state) and hovering again is the same fix
 * `clickRailLink` makes for clicks.
 */
async function hoverRailRow(page: Page, name: string) {
  const link = page.getByRole('link', { name, exact: true });
  await link.hover();
  await expect(link.getByText(name, { exact: true })).toBeVisible();
  await link.hover();
  return link;
}

test.describe('nav rail chord tooltips', () => {
  test('shows the chord — and only the chord — for a row that has one', async ({ page }) => {
    await open(page);

    await hoverRailRow(page, 'Timeline');
    const tip = page.getByRole('tooltip');
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(/^(⌘⇧G|Ctrl\+Shift\+G)$/);
    // The expanded row says "Graph" perfectly well; a bubble repeating it is
    // the thing this deliberately does not do.
    await expect(tip).not.toContainText('Timeline');
  });

});
