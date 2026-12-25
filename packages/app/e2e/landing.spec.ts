// e2e-capability: getBoundingClientRect, real pointer hover
// vitest-moved (Phase 116 C): the carousel frame, dot and arrow tests live in src/features/landing/ (landing-view and landing-carousel tests).
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge, type MockFixtures } from '../test-support/mock-bridge';

/**
 * The landing page, in the running app.
 *
 * The unit tests own the carousel's machinery (phases, wraparound, autoplay)
 * and the cheat sheet's fidelity to `COMMANDS`. What only the app can show is
 * the part that made this a feature rather than a component: that the brand
 * mark actually goes there from wherever you are, that the page renders in
 * the content box with the app's chrome intact, and that the FAB console's
 * rotating gradient is on it.
 */

async function open(page: Page): Promise<void> {
  await installMockBridge(page, fixtures as MockFixtures);
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();
}

/**
 * The rail's brand mark — the only one, since the title bar dropped its
 * wordmark.
 *
 * Clicked through {@link goHome} rather than directly: the rail expands on
 * hover, so the brand row is still moving when a synthetic click arrives at
 * the coordinates it measured a moment earlier. A human never notices (the
 * rail has finished expanding long before their finger comes down); a
 * `locator.click()` lands on empty rail and the view never changes.
 */
function homeLink(page: Page) {
  return page.getByRole('button', { name: 'Go to the landing page' }).first();
}

/** Hover, let the rail finish expanding, then click what is now standing still. */
async function goHome(page: Page): Promise<void> {
  const link = homeLink(page);
  await link.hover();
  let box = await link.boundingBox();
  await expect
    .poll(async () => {
      const next = await link.boundingBox();
      const settled = !!next && !!box && next.x === box.x && next.width === box.width;
      box = next;
      return settled;
    })
    .toBe(true);
  await link.click();
}

test('the brand mark navigates to the landing page', { tag: '@smoke' }, async ({ page }) => {
  await open(page);
  await goHome(page);

  const view = page.getByTestId('landing-view');
  await expect(view).toBeVisible();
  // The FAB console's own rotating rainbow, shared rather than reimplemented.
  await expect(view).toHaveClass(/landing-panel-gradient/);
});

test('it is a view, not an overlay — the rail navigates away from it', async ({ page }) => {
  await open(page);
  await goHome(page);
  await expect(page.getByTestId('landing-view')).toBeVisible();

  /*
    Hover before clicking: the rail is collapsed by default and hover-expands
    as an overlay, so a cold click can land on the icon strip rather than the
    link. The same two-step is already how `review-threads-shots.spec.ts`
    reaches a rail item.
  */
  const graph = page.getByRole('link', { name: 'Timeline' });
  await graph.hover();
  await graph.click();
  await expect(page.getByTestId('landing-view')).toBeHidden();
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();
});
