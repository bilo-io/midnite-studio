// e2e-capability: real pointer hover
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge } from '../test-support/mock-bridge';

/**
 * The diff renderer, driven through the real app against a mocked bridge.
 *
 * **9 of this spec's original 12 tests moved to `diff-view.bridge.test.tsx`
 * under jsdom** (Phase 82 Theme C, wave 2): the add/delete hunk rendering,
 * the intraline mark, the gap expander, the binary and image states and the
 * capped-diff message — proven, not merely hoped for, against the
 * `FiringResizeObserver` fix PR #328 landed ahead of this wave. See that
 * file's own header comment for the removed-test → replacement-test mapping.
 *
 * **Phase 116 Theme C, wave C7b: 2 more moved** to `diff-layout-reload.bridge.test.tsx` (the side-by-side
 * toggle with `clientWidth` stubbed, and the line-number toggle with a store rehydrate for the reload
 * half). **1 remains here**, the highlight test below (real `requestIdleCallback` paint and wheel scroll).
 * The text that follows is the wave-2 history of the original 3. "Toggling side-by-side diff switches rendering layout"
 * needs `useTooNarrowForSplit`'s real `el.clientWidth` (permanently `0` under
 * jsdom, per that hook's own doc comment — a dedicated `e2e/diff-split.spec.ts`
 * already exists for the width-fallback measurement itself). "The old
 * line-number column is off by default and toggles on" keeps its own toggle
 * behaviour duplicated in the jsdom test — the reload half is what makes this
 * one stay, the same `zustand/persist` rehydration reasoning
 * `commit-detail.bridge.test.tsx`'s header comment gives for its own reload
 * stragglers. And "syntax highlighting colours a line" is Theme D's pixel-diff
 * territory.
 */

/** Open the app, wait for the graph, and select the fixture commit. */
async function openCommit(page: Page): Promise<void> {
  await installMockBridge(page, fixtures);
  await page.goto('/');

  const row = page.getByText('feat(phase-11): package, install and run from /Applications');
  await expect(row).toBeVisible();
  await row.click();

  await expect(windowFile(page)).toBeVisible();
}

/*
  The file LIST's row, not any button naming the file: the graph's inline
  commit panel (the inspector's split layout) also lists every file in its
  all-changes accordion — so the visible file list is the target.
*/
const windowFile = (page: Page) =>
  page.getByTestId('commit-files').filter({ visible: true }).getByRole('button', { name: /window\.ts/ });

const diff = (page: Page) => page.getByTestId('diff-view');
const lines = (page: Page, kind: 'add' | 'del' | 'ctx') =>
  diff(page).locator(`[data-line-kind="${kind}"]`);

test('syntax highlighting colours a line without disturbing the intraline diff mark', async ({
  page,
}) => {
  await openCommit(page);
  await windowFile(page).click();
  await expect(diff(page)).toBeVisible();

  // Highlighting is scheduled through requestIdleCallback and lands
  // asynchronously — Playwright's own auto-retrying `expect` is the wait.
  const coloured = diff(page).locator('span[style*="color"]');
  await expect(coloured.first()).toBeVisible();

  // The existing intraline mark still renders, and still covers the same
  // text — colour is an inner layer over it, not a replacement for it.
  const added = lines(page, 'add').first();
  const marked = added.locator('span[data-diff-mark]');
  await expect(marked).toHaveCount(1);
  await expect(marked).toHaveText('880');

  // The diff itself is unchanged: same row counts as the un-highlighted
  // assertion above, and the virtualized pane keeps scrolling without
  // erroring now that every row also schedules a highlight.
  await expect(lines(page, 'add')).toHaveCount(4);
  await diff(page).hover();
  await page.mouse.wheel(0, 200);
  await expect(diff(page)).toBeVisible();
});
