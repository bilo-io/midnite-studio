// e2e-capability: getBoundingClientRect, pointer drag
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge } from '../test-support/mock-bridge';

/**
 * Notes (Phase 58 Themes A–D) end to end, and the two contracts the phase
 * doc calls out as easy to get quietly wrong: the handoff types at the
 * prompt and never sends it, and a note survives longer than its repository
 * staying open — the opposite of the store this feature copies its shape
 * from having ever done that on purpose (`dashboard-store.ts`).
 *
 * Phase 116 C2: the lifecycle, handoff, scoping and persistence tests moved to
 * Vitest (`note-row.test.tsx`, `notes-modal.test.tsx`); what stays needs real
 * layout, pointer drag or the browser occluder.
 */

async function open(page: Page): Promise<void> {
  await installMockBridge(page, fixtures);
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();
}

/**
 * Keyboard rather than a click on the FAB: the browser pane (full layout)
 * overlays the whole content row, including the FAB button, and a keydown
 * listener does not care what pointer-events a CSS overlay claims. This is
 * also literally the "Meta+L then N" path `quick-access-menu.spec.ts` covers
 * for its own entry points.
 */
async function openNotes(page: Page): Promise<void> {
  await page.keyboard.press('Meta+l');
  await page.keyboard.press('n');
  await expect(notesModal(page)).toBeVisible();
}

const notesModal = (page: Page) => page.getByTestId('notes-modal');
const composer = (page: Page) => page.getByTestId('notes-composer');
const noteBody = (page: Page) => page.getByTestId('note-body');

test.beforeEach(async ({ page }) => {
  // A clean notes store per test — it persists to localStorage (pre-Theme F)
  // and to the mock bridge's sessionStorage (post-Theme F), and a leftover
  // note from a previous test would make "exactly one note" flaky.
  //
  // Once per context, not once per load: `addInitScript` runs again on
  // `page.reload()` (`browser-pane.spec.ts` hit the same trap first), and
  // wiping the store there would erase the very note a reload spec is about
  // to assert on. `sessionStorage` is the flag because it survives a reload
  // and dies with the (per-test) context.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('mstudio-e2e-notes-cleared')) return;
    sessionStorage.setItem('mstudio-e2e-notes-cleared', '1');
    localStorage.removeItem('midnite-studio.notes');
    // Also clear the mock bridge's own notes cache so each test starts fresh.
    sessionStorage.removeItem('mstudio-mock-notes');
  });
});

test.describe('the full note lifecycle', () => {
  test('shows a long note in full, and reorders the list by dragging a handle', async ({
    page,
  }) => {
    await open(page);
    await openNotes(page);

    // Long enough to have been clipped by the old three-line clamp at this
    // modal width — the assertion below is that every word of it is rendered.
    const long =
      'the write queue serialises on index.lock per repository, which is right for ' +
      'a single checkout but says nothing about two worktrees of the same repo — ' +
      'they share one .git/index only when one of them is the main one, so the key ' +
      'has to be the gitdir and not the worktree path, and the fetch path is the ' +
      'one that gets this wrong today';

    await composer(page).fill(long);
    await composer(page).press('Enter');
    await composer(page).fill('second');
    await composer(page).press('Enter');
    await composer(page).fill('third');
    await composer(page).press('Enter');

    // Newest first, the order `addNote` prepends in.
    await expect(noteBody(page)).toHaveText(['third', 'second', long]);

    // In full: no clamp, and the rendered box is taller than the three lines
    // the clamp used to allow. `line-clamp-3` also sets an ellipsis, so the
    // text assertion above alone would still pass with it in place.
    const longRow = noteBody(page).filter({ hasText: 'the write queue serialises' });
    await expect(longRow).not.toHaveClass(/line-clamp/);
    expect((await longRow.boundingBox())?.height ?? 0).toBeGreaterThan(60);

    // Drag the top note down past the second. The handle only appears on
    // hover, so the pointer has to arrive before the press — and dnd-kit's
    // 6px activation constraint means one move to start the drag and another
    // to travel, not a single jump.
    const handles = page.getByTestId('note-drag-handle');
    const from = await handles.nth(0).boundingBox();
    const to = await handles.nth(1).boundingBox();
    if (!from || !to) throw new Error('drag handles are not laid out');

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, { steps: 5 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2 + 4, { steps: 10 });
    await page.mouse.up();

    await expect(noteBody(page)).toHaveText(['second', 'third', long]);

    // And it survives a reload — the order is persisted, not view state.
    await page.reload();
    await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();
    await openNotes(page);
    await expect(noteBody(page)).toHaveText(['second', 'third', long]);
  });

});

test.describe('the browser occluder contract', () => {
  async function openBrowser(page: Page): Promise<void> {
    await page.locator('[data-testid="browser-toggle"]').click();
    await expect(page.getByTestId('browser-launcher')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('browser-launcher')).toHaveCount(0);

    // The pointer has been resting on `browser-toggle` since the click that
    // raised the launcher, and every step of this test from here on out is
    // keyboard-only. When the launcher's full-screen modal backdrop unmounts,
    // Chrome re-runs hit-testing under the still-stationary cursor and
    // synthesizes a fresh `mouseenter` on whatever is newly exposed there —
    // `browser-toggle` itself — which arms `Tooltip`'s normal 400ms open-delay
    // timer (`tooltip.tsx`'s `OPEN_DELAY_MS`). Nothing subsequently moves the
    // mouse to clear it (`openNotes` is `Meta+l`/`n`, never a click), so that
    // phantom tooltip opens on its own clock and registers as an occluder
    // (`layer: 'tooltip'` occludes by design, Phase 32 Theme E) that nothing
    // ever decrements — permanently masking the real `setVisible(true)` this
    // pane owes once the tab becomes a `page`, below. This is what made the
    // whole test race-y under load: the slower the machine, the more likely
    // that 400ms timer fires before the assertions below observe the correct
    // transition. Parking the pointer somewhere inert is what a real user's
    // mouse does on its own and this scripted one otherwise never does.
    await page.mouse.move(700, 400);

    // A blank new-tab page is pure DOM, never a native `WebContentsView` —
    // `nativeVisible` in `browser-pane.tsx` requires `kind === 'page'`, so
    // there is nothing to occlude until a real page is navigated to.
    await page.getByRole('textbox', { name: 'Address' }).fill('example.com');
    await page.getByRole('textbox', { name: 'Address' }).press('Enter');
  }

  const visibleCalls = (page: Page) =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            __mstudioBrowserVisibleCalls: () => { tabId: string; visible: boolean }[];
          }
        ).__mstudioBrowserVisibleCalls(),
    );

  test('opening Notes hides the WebContentsView, closing it restores it', async ({ page }) => {
    await open(page);
    await openBrowser(page);

    // Sync fires once the pane is up with a real tab — wait for the first
    // `visible: true` rather than assuming it already landed.
    await expect.poll(async () => (await visibleCalls(page)).some((c) => c.visible)).toBe(true);

    // Marked rather than read off `.at(-1)`: `visibleCalls` is an
    // append-only log of every sync, not just the one this assertion cares
    // about, and a later call (a resize-driven re-sync, `ResizeObserver`'s
    // own initial-observe notification, a second activation pass) can land
    // after the one under test and move the tail off it — `browser-pane.spec
    // .ts`'s own `side by side does not mark the page visible…` spec already
    // uses this same "mark, then look only from there" shape for the same
    // reason. Marking the length before the action and asserting against
    // everything from that index on tolerates any such extra or reordered
    // call while still asserting the real thing: SOME sync after Notes
    // opened turned this tab's view off.
    const markOpen = (await visibleCalls(page)).length;
    await openNotes(page);
    await expect
      .poll(async () => (await visibleCalls(page)).slice(markOpen).some((c) => !c.visible))
      .toBe(true);

    const markClose = (await visibleCalls(page)).length;
    await page.getByTestId('notes-modal').getByRole('button', { name: 'Close notes' }).click();
    await expect(notesModal(page)).toHaveCount(0);
    await expect
      .poll(async () => (await visibleCalls(page)).slice(markClose).some((c) => c.visible))
      .toBe(true);
  });
});
