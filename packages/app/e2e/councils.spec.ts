// e2e-capability: computed CSS, real pointer hit-testing (accordion header controls)
import { expect, test } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { clickRailLink, installMockBridge, type MockFixtures } from '../test-support/mock-bridge';

/**
 * Agent councils (Phase 34), assembled. Only the reduced-motion computed-CSS
 * checks remain here; the create / run / panel-stack navigation tests moved to
 * `src/compose/councils/councils-navigation.test.tsx` (Phase 116 Theme C2).
 *
 * The settle-barrier orchestration is main-only and already covered by
 * `desktop/src/main/council-runner.test.ts` — what only the assembled app can
 * show is that creating a council seeds its starter members, that editing a
 * member persists through `council.updateMembers`, and that running a
 * consultation renders member tabs and a synthesis. Since Phase 133 Theme C
 * the prompt is the chat composer docked under the thread in the centre pane,
 * and each member is a `tab`. The mock's `run.start`
 * answers with an already-`completed` run rather than choreographing a fake
 * multi-process race — see its own comment in `mock-bridge.ts`.
 */

async function open(page: import('@playwright/test').Page, data: MockFixtures = fixtures): Promise<void> {
  await installMockBridge(page, data);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Worktrees' })).toBeVisible();

  /*
    Pre-existing flakiness, not introduced by this phase: the very first nav
    click right after boot can land during a nav-rail re-render (reproduces
    identically on the untouched "Workflows" link) and is silently dropped —
    no error, the view just never changes. A second click always lands
    cleanly once that re-render has settled, so retry rather than chase the
    race here.
  */
  await expect(async () => {
    await clickRailLink(page, 'Councils');
    await expect(page.getByRole('button', { name: 'New council' })).toBeVisible({ timeout: 2000 });
    // Long enough for a loaded CI runner, which can take 20s over this; it passes in about 1s otherwise.
  }).toPass({ timeout: 30_000 });
}

/**
 * `panel-stack`'s slide, in the three configurations that matter (Phase 42
 * Theme F) — asserted through the real cascade rather than assumed. Phase 39
 * Theme G is the cautionary tale this batch was written against: a
 * reduced-motion rule that lost on specificity and shipped believing
 * otherwise. `.panel-stack-pane` carries a `transition`, not a `@keyframes`
 * animation (Theme A's own correction), so the assertion reads
 * `transitionDuration` rather than `animationName`.
 */
test.describe('panel-stack reduced motion — three configurations (Theme F)', () => {
  const paneTransitionDuration = (page: import('@playwright/test').Page) =>
    page
      .locator('.panel-stack-pane')
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));

  test("data-motion='reduced' collapses the slide to an instant swap", async ({ page }) => {
    await open(page);
    await page.evaluate(() => document.documentElement.setAttribute('data-motion', 'reduced'));

    expect(await paneTransitionDuration(page)).toBeLessThan(0.01);
  });

  test("an explicit Motion: Full choice still animates with the OS's own reduce-motion on — the setting outranks the OS", async ({
    page,
  }) => {
    // Seeded before boot, not poked after `open()`: `motionMs()`
    // (`use-reveal.ts`) is read once per render, and nothing re-renders
    // `PanelStack` on a later DOM mutation alone — a raw post-boot
    // `setAttribute` call here would only prove the OTHER guards' pure-CSS
    // mechanism, not this component's. The persisted setting is what a real
    // explicit choice actually is: already on disk before the app's next
    // launch, present from the very first render — Phase 46 Theme E's fix
    // resolves `'system'` from the OS query, but never touches an explicit
    // `'full'`/`'reduced'` value, which is exactly what this configuration
    // now exercises end to end.
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'midnite.settings',
        JSON.stringify({ state: { motion: 'full' }, version: 1 }),
      );
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);

    expect(await paneTransitionDuration(page)).toBeGreaterThan(0.1);
  });

  test("the default 'system' setting resolves against the OS's reduce-motion before it ever reaches data-motion", async ({
    page,
  }) => {
    // Phase 46 Theme E's fix, proven directly: before it, `useMotionPreference`
    // resolved the OS query to 'reduced'/'full' first, but `useAppearanceSync`
    // ran after it and overwrote the attribute with the literal *persisted*
    // setting — 'system' by default, never having been resolved — so
    // `data-motion` read literally 'system' here, matching no
    // `[data-motion='reduced']` guard regardless of what the OS asked for
    // (only the `@media` form's own independent OS check ever caught it).
    // Fixed at the source: both writers now resolve `'system'` via
    // `resolveSystemMotion()` before it reaches the DOM, so the attribute
    // itself now reads the resolved value.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);

    expect(
      await page.evaluate(() => document.documentElement.getAttribute('data-motion')),
    ).toBe('reduced');
    expect(await paneTransitionDuration(page)).toBeLessThan(0.01);
  });
});
