// e2e-capability: focus order
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge, type MockFixtures } from '../test-support/mock-bridge';

/**
 * Where focus goes when the overlay closes (Phase 68).
 *
 * Eleven overlays trapped focus; three restored it, each by a different
 * mechanism, and eight dropped it on the floor — where "the floor" is `<body>`,
 * so the next Tab restarts at the top of the document and a screen-reader user
 * loses their place completely. Theme A moved restoration inside
 * `useFocusTrap`, which is why the eight needed no edit of their own; this
 * spec is the assertion that they actually got it.
 *
 * Each case is deliberately shaped the same way: focus a KNOWN trigger, open
 * the overlay from it, dismiss, and assert the trigger has focus again. Not
 * "focus is somewhere sensible" — `toBeFocused()` on the exact element the user
 * left, because every bug this phase fixed still leaves focus *somewhere*.
 *
 * **Phase 116 Theme C, wave C7b: stash dialog, context menu and author filter moved** to
 * `graph/focus-return.bridge.test.tsx`. The browser launcher stays: its toggle is the status bar's and
 * `App` mounts the launcher, which no jsdom harness does.
 *
 * `toBeFocused()`, not `toHaveFocus()`: the former is Playwright's and the
 * latter is jest-dom's, and this is a Playwright suite.
 */

const base: MockFixtures = { ...fixtures };

async function openApp(page: Page): Promise<void> {
  await installMockBridge(page, base);
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();
}

/**
 * One of the eight, and the one whose trigger is a plain toolbar button — the
 * simplest possible statement of the rule.
 *
 * The launcher is `browser-launcher.tsx`, which has never had a line of
 * restoration code and still does not: everything asserted here arrives from
 * the `useFocusTrap(containerRef, true)` it already called.
 */
test('the browser launcher hands focus back to the toggle that raised it', async ({ page }) => {
  await openApp(page);

  const toggle = page.locator('[data-testid="browser-toggle"]');
  await toggle.click();
  await expect(page.getByTestId('browser-launcher')).toBeVisible();

  await page.keyboard.press('Escape');

  await expect(page.getByTestId('browser-launcher')).toHaveCount(0);
  await expect(toggle).toBeFocused();
});

