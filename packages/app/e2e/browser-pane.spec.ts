// e2e-capability: getBoundingClientRect, pointer drag, focus order, real pointer hover
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge } from '../test-support/mock-bridge';

/**
 * Phase 32 Themes A–D, G: the browser pane gets an engine, real tabs, and the
 * chrome around them (Back/Forward/Reload/zoom/stop/find, wired to Theme A's
 * channels through the mocked bridge below).
 *
 * No real page ever loads under Playwright's own Chromium (see
 * `mock-bridge.ts`'s `browser` mock) — these specs exercise the tab model,
 * the chrome shell and the pane's container behaviour, which is everything
 * a mocked bridge can prove.
 *
 * Phase 116 Theme C wave C5b: the engine-event cases (crash, `window.open`, blocked download), tab
 * groups, the exit's `pointer-events-none`, the blank-tab open and the
 * launcher's Escape moved to `src/compose/browser/browser-pane.events.test.tsx` and
 * `browser-launcher.test.tsx`. What stays needs real layout, focus order, chord routing, a real
 * tween or a reload.
 *
 * Phase 82 Theme C wave 6: the cases that need no real browser (Enter-to-navigate, closing the last
 * tab, Stop vs Reload, sleeping glyph, Keep awake) moved to `src/compose/browser/browser-pane.test.tsx`
 * and `tab-strip.test.tsx`. What stays needs real focus order, hit-testing, layout or chord routing.
 */

/**
 * The browser's own tabs, scoped to its strip — the workbench keeps its own
 * `role="tab"` elements mounted behind the pane, so an unscoped
 * `getByRole('tab')` counts both.
 */
const browserTabs = (page: Page) =>
  page.getByRole('tablist', { name: 'Browser tabs' }).getByRole('tab');

/**
 * Open the pane the way a user does: the toggle raises the layout launcher,
 * and `Enter` takes whichever layout is pre-selected.
 *
 * Every spec below that only cares about tabs or chrome goes through this, so
 * the launcher is asserted in one place (`the toggle raises the launcher…`)
 * rather than in fifteen.
 */
async function openBrowser(page: Page, layout?: 'full' | 'left' | 'right'): Promise<void> {
  await page.locator('[data-testid="browser-toggle"]').click();
  const launcher = page.getByTestId('browser-launcher');
  await expect(launcher).toBeVisible();
  if (layout) {
    await page.getByTestId(`browser-layout-${layout}`).click();
  } else {
    await page.keyboard.press('Enter');
  }
  await expect(launcher).toHaveCount(0);

  // The pointer is still resting wherever the click above left it —
  // `browser-toggle` in the no-`layout` branch — with nothing left in these
  // specs to move it away. When the launcher's full-screen modal backdrop
  // unmounts, Chrome re-runs hit-testing under that still-stationary cursor
  // and synthesizes a fresh `mouseenter` on whatever is newly exposed there,
  // arming `Tooltip`'s 400ms open-delay timer (`tooltip.tsx`'s
  // `OPEN_DELAY_MS`) for a hover the pointer never actually re-entered. Left
  // alone, that phantom tooltip opens on its own clock and registers as an
  // occluder (`layer: 'tooltip'` occludes by design, Phase 32 Theme E) that
  // nothing decrements — masking whatever `setVisible` call a spec is
  // waiting on next. Diagnosed against `notes.spec.ts`'s "opening Notes
  // hides the WebContentsView…", which shares this exact helper shape.
  await page.mouse.move(700, 400);
}

test.beforeEach(async ({ page }) => {
  // Every spec starts with a clean browser store — it persists to
  // localStorage, and a leftover tab from a previous test would make
  // "opens with exactly one blank tab" flaky.
  //
  // Once per context, not once per load: `addInitScript` runs again on
  // `page.reload()`, and wiping the store there would erase the very tabs a
  // restore spec is about to assert on. `sessionStorage` is the flag because
  // it survives a reload and dies with the (per-test) context.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('mstudio-e2e-browser-cleared')) return;
    sessionStorage.setItem('mstudio-e2e-browser-cleared', '1');
    localStorage.removeItem('midnite-studio.browser');
  });
});

test('the toggle opens the pane over the repositories panel, and the bar stays hit-testable beneath it', async ({
  page,
}) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();

  const reposAside = page.getByRole('complementary', { name: 'Repositories' });
  await expect(reposAside).toBeVisible();

  await openBrowser(page);

  const address = page.getByRole('textbox', { name: 'Address' });
  await expect(address).toBeVisible();
  // Covers the repositories panel — it is still in the DOM (unmounting it
  // would cost a re-fetch of its per-repo status) but painted under the pane.
  await expect(reposAside).toBeVisible();

  const statusBar = page.getByTestId('status-bar');
  await expect(statusBar).toBeVisible();
  const terminalToggle = page.locator('[data-testid="terminal-toggle"]');
  await terminalToggle.click();
  await expect(page.getByRole('button', { name: 'Expand terminal' })).toBeVisible();
});


test('Mod+T opens a new tab, and the strip shows both', async ({ page }) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await openBrowser(page);
  await expect(browserTabs(page)).toHaveCount(1);

  await page.keyboard.press('Meta+t');
  await expect(browserTabs(page)).toHaveCount(2);
});

test('Mod+W closes the active browser tab rather than the repository, while the pane is open', async ({ page }) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();

  await openBrowser(page);
  await page.keyboard.press('Meta+t');
  await expect(browserTabs(page)).toHaveCount(2);

  await page.keyboard.press('Meta+w');
  // Closes the browser tab, not the repository — the graph stays mounted
  // and the pane stays open, which is the whole point of the chord carve-out.
  await expect(browserTabs(page)).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: 'Address' })).toBeVisible();
});

/**
 * Presses Escape until the pane is gone. How many presses that takes depends on
 * whether the address field had taken focus yet (its own handler eats one), and
 * that is a race on a loaded runner: a fixed pair either closes the pane early
 * and clicks the toggle while it animates out, or leaves it open so the toggle
 * click closes it instead of raising the launcher.
 */
async function closeWithEscape(page: Page): Promise<void> {
  const address = page.getByRole('textbox', { name: 'Address' });
  await expect
    .poll(
      async () => {
        if ((await address.count()) === 0) return 0;
        await page.keyboard.press('Escape');
        return address.count();
      },
      { intervals: [100, 250, 500] },
    )
    .toBe(0);
}

test('Escape closes the pane, and it reopens with the same tabs on reload', async ({ page }) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();

  await openBrowser(page);
  const address = page.getByRole('textbox', { name: 'Address' });
  await address.fill('https://example.com');
  await address.press('Enter');

  // The address field still has DOM focus after Enter — its own Escape
  // handler (Theme G) restores/blurs on the first press without closing the
  // pane, exactly so an aborted edit does not also lose the tab; the SECOND
  // press is what the shared dismissal stack sees and acts on.
  await closeWithEscape(page);

  await openBrowser(page);
  await expect(address).toHaveValue('example.com');
  await page.reload();
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();
  /*
    No launcher on the way back. A pane that was open when the window reloaded
    is restored open, in the layout it was in — the launcher asks where to put
    the browser, and a restored session has already answered.
  */
  await expect(page.getByTestId('browser-launcher')).toHaveCount(0);
  await expect(address).toHaveValue('example.com');
});

test('the pane traps Tab, and Escape restores focus to the toggle', async ({ page }) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();

  const toggle = page.locator('[data-testid="browser-toggle"]');
  await openBrowser(page);

  const address = page.getByRole('textbox', { name: 'Address' });
  await expect(address).toBeVisible();

  // A blank tab autofocuses the address bar (Theme C), so the first Escape
  // is the address field's own handler (Theme G) restoring/blurring rather
  // than the pane's — the second is what actually closes it.
  await closeWithEscape(page);
  await expect(toggle).toBeFocused();
});





/**
 * The layout launcher, and what each answer does to the window.
 *
 * The pane used to appear wherever the last session left it with no say in
 * the matter, and "wherever" was a full-screen overlay that respected the nav
 * rail's padding — so the right-hand column's width was permanently clipped
 * by a rail nothing in the browser can use. These specs pin both halves of
 * the fix: the choice happens up front, and each choice reaches its edges.
 */
test('the toggle raises the launcher rather than the pane, and remembers the answer', async ({
  page,
}) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();

  await page.locator('[data-testid="browser-toggle"]').click();
  const launcher = page.getByTestId('browser-launcher');
  await expect(launcher).toBeVisible();
  // Nothing has opened yet — the launcher is a question, not a step.
  await expect(page.getByRole('textbox', { name: 'Address' })).toHaveCount(0);
  // Three options, each drawing its own layout.
  await expect(launcher.getByRole('radio')).toHaveCount(3);
  await expect(page.getByTestId('browser-layout-full')).toHaveAttribute('aria-checked', 'true');

  // Arrows move the selection; Enter is what commits it.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('browser-layout-left')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Enter');
  await expect(launcher).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Address' })).toBeVisible();

  // Reopening pre-selects what was chosen last time, so the common path is
  // Mod+B then Enter. Two Escapes, not one: the newly-opened tab's address
  // bar has focus (Theme C), and its own Escape handler (Theme G) eats the
  // first press restoring/blurring rather than closing the pane.
  await closeWithEscape(page);
  await page.locator('[data-testid="browser-toggle"]').click();
  await expect(page.getByTestId('browser-layout-left')).toHaveAttribute('aria-checked', 'true');
});


test('full screen reaches the window edge over the nav rail, and stops above the footer', async ({
  page,
}) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();

  await openBrowser(page, 'full');

  const pane = page.getByRole('dialog', { name: 'Browser' });
  const paneBox = (await pane.boundingBox())!;
  const rail = page.getByRole('complementary', { name: 'Views' });
  const railBox = (await rail.boundingBox())!;
  const statusBox = (await page.getByTestId('status-bar').boundingBox())!;
  const viewport = page.viewportSize()!;

  // Over the rail, not beside it — this is the whole point: the rail's every
  // item navigates the app behind the browser.
  expect(railBox.width).toBeGreaterThan(0);
  expect(paneBox.x).toBeLessThanOrEqual(1);
  // …and therefore all the way to the other edge, rather than a rail's width
  // short of it, which is how the right side used to be clipped.
  expect(paneBox.x + paneBox.width).toBeGreaterThanOrEqual(viewport.width - 1);
  // The footer is the one strip it leaves alone.
  expect(paneBox.y + paneBox.height).toBeLessThanOrEqual(statusBox.y + 1);
});

test('side by side reflows the workspace into the other half instead of covering it', async ({
  page,
}) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  const header = page.getByRole('columnheader', { name: 'Commit message' });
  await expect(header).toBeVisible();

  await openBrowser(page, 'right');

  const frame = page.locator('[data-browser-frame]');
  await expect(frame).toBeVisible();
  const frameBox = (await frame.boundingBox())!;
  const headerBox = (await header.boundingBox())!;

  // No overlap in either direction: the graph ends where the browser begins,
  // which is only true if the view actually gave up the room.
  expect(headerBox.x + headerBox.width).toBeLessThanOrEqual(frameBox.x + 1);
  // The rail keeps its space in a split — unlike full screen, there is a
  // workspace behind it worth navigating.
  const railBox = (await page.getByRole('complementary', { name: 'Views' }).boundingBox())!;
  expect(frameBox.x).toBeGreaterThan(railBox.x + railBox.width);

  // The toolbar's picker switches sides without closing the pane.
  await page.getByTestId('browser-layout-pick-left').click();
  const movedBox = (await page.locator('[data-browser-frame]').boundingBox())!;
  expect(movedBox.x).toBeLessThan(frameBox.x);
  await expect(page.getByRole('textbox', { name: 'Address' })).toBeVisible();
});

const browserVisibleCalls = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __mstudioBrowserVisibleCalls: () => Array<{ tabId: string; visible: boolean }>;
        }
      ).__mstudioBrowserVisibleCalls(),
  );

test('side by side does not mark the page visible until the panel finishes opening', async ({ page }) => {
  // The side-by-side column has an OUTER box the open tween animates and an
  // INNER one that stays at the settled target width throughout, so the
  // browser's own chrome doesn't re-layout every frame. A `WebContentsView`
  // is a native layer, not clipped by the outer box's `overflow-hidden` the
  // way that chrome is — so marking it visible off the (already full-width)
  // inner box the instant the pane starts opening would paint the real page
  // at its final bounds while the column is still narrower than that,
  // escaping the still-animating container. Withholding `setVisible(true)`
  // until the tween settles is what keeps that from happening.
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  const address = page.getByRole('textbox', { name: 'Address' });
  const frame = page.locator('[data-browser-frame]');

  // Navigate and close first, so the tab is ALREADY a settled `page` tab
  // before the timed reopen below — isolating the open tween's own delay
  // from one-time navigation/tab-creation overhead.
  await openBrowser(page, 'right');
  await address.fill('https://example.com');
  await address.press('Enter');
  await expect.poll(async () => (await browserVisibleCalls(page)).some((c) => c.visible)).toBe(true);
  await page.keyboard.press('Meta+b');
  await expect(frame).toHaveCount(0);
  const callsBeforeReopen = (await browserVisibleCalls(page)).length;

  const reopenedAt = Date.now();
  await openBrowser(page, 'right');
  await expect
    .poll(async () => (await browserVisibleCalls(page)).slice(callsBeforeReopen).some((c) => c.visible))
    .toBe(true);
  const elapsed = Date.now() - reopenedAt;

  // `useRevealSize`'s width tween runs ~200ms (`REVEAL_MS`) — a floor well
  // under that still fails if the gate regresses to "visible the instant the
  // pane opens" (ordinary UI-interaction overhead alone is single-digit ms)
  // without being fragile against a slower CI run, which can only push
  // `elapsed` higher, never lower.
  expect(elapsed).toBeGreaterThanOrEqual(80);
});


test('Mod+B hides the page even in side-by-side layout', async ({ page }) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await openBrowser(page, 'right');

  const address = page.getByRole('textbox', { name: 'Address' });
  await address.fill('https://example.com');
  await address.press('Enter');
  await expect.poll(async () => (await browserVisibleCalls(page)).some((c) => c.visible)).toBe(true);

  const tabId = (
    await page.evaluate(
      () => (window as unknown as { __mstudioBrowserTabs: () => string[] }).__mstudioBrowserTabs(),
    )
  )[0];

  await page.keyboard.press('Meta+b');
  await expect(page.locator('[data-browser-frame]')).toHaveCount(0);

  // The chrome collapsing away is not proof the native view actually
  // stopped painting — that's a real IPC call, and this is the only way a
  // mocked engine lets a spec see it happened.
  const calls = await browserVisibleCalls(page);
  expect(calls.at(-1)).toEqual({ tabId, visible: false });
});

const browserZoomCalls = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __mstudioBrowserZoomCalls: () => Array<{ tabId: string; factor: number }>;
        }
      ).__mstudioBrowserZoomCalls(),
  );

const activeTabId = (page: Page) =>
  page
    .evaluate(() => (window as unknown as { __mstudioBrowserTabs: () => string[] }).__mstudioBrowserTabs())
    .then((ids) => ids[0]!);

test('Mod+= zooms the active tab, and revisiting the same origin restores the factor', async ({ page }) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await openBrowser(page);

  const address = page.getByRole('textbox', { name: 'Address' });
  await address.fill('https://example.com');
  await address.press('Enter');

  await page.keyboard.press('Meta+=');
  const afterZoomIn = await browserZoomCalls(page);
  expect(afterZoomIn).toHaveLength(1);
  expect(afterZoomIn[0]?.factor).toBeGreaterThan(1);
  const zoomedFactor = afterZoomIn[0]!.factor;

  // The zoom indicator in the chrome row reflects the persisted factor —
  // only shown once it is not 1 (Theme G's own rule).
  await expect(page.getByTitle('Browser zoom')).toHaveText(`${Math.round(zoomedFactor * 100)}%`);

  // Revisiting the origin — `use-browser-tabs.ts`'s `navigated` handler is
  // what re-applies the origin's stored factor, since a real page reload
  // cannot be simulated end to end against the mocked engine.
  const tabId = await activeTabId(page);
  await page.evaluate(
    ({ tabId, url }) => {
      (window as unknown as { __mstudioBrowserEvent: (e: unknown) => void }).__mstudioBrowserEvent({
        kind: 'navigated',
        tabId,
        url,
        canGoBack: true,
        canGoForward: false,
      });
    },
    { tabId, url: 'https://example.com/again' },
  );

  await expect.poll(async () => (await browserZoomCalls(page)).length).toBeGreaterThan(1);
  expect((await browserZoomCalls(page)).at(-1)).toEqual({ tabId, factor: zoomedFactor });
});

