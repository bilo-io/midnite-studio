// e2e-capability: getBoundingClientRect, computed CSS
import { expect, test, type Locator, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge } from '../test-support/mock-bridge';
import { animationsSettled, resizeViewport } from './conditions';

/**
 * Every right-side item is opt-in since the footer's right zone became preferences (#1974), and the
 * narrowing test needs the zone full so it has something to collapse. The mock bridge has no
 * `suitePrefs`, so the status-bar prefs store reads its localStorage fallback, seeded here.
 */
async function showAllRightItems(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'midnite.status-bar-prefs',
      JSON.stringify({
        state: {
          rightItems: { finance: true, 'test-verdict': true, 'checks-verdict': true, liveness: true },
        },
        version: 1,
      }),
    );
  });
}

/**
 * Narrows the window from `from` down toward `to` in `step`-px strides,
 * stopping the instant `bar`'s own `data-density` first reports `target` —
 * used instead of a written-down pixel width because density is decided from
 * *measured* content width (`use-overflow.ts`), which a runner's font metrics
 * change out from under a hard-coded number (`@linux-red`, Phase 38 Theme I).
 * A short settle wait per step covers the `ResizeObserver` callback + React
 * commit; walking one direction only avoids `densityFor`'s restore
 * hysteresis, which needs `compactWidth + 24px` to come back from `collapsed`
 * rather than the same width that dropped it there.
 */
async function narrowUntilDensity(
  page: Page,
  bar: Locator,
  target: 'compact' | 'collapsed',
  { from, to = 320, step = 20 }: { from: number; to?: number; step?: number },
): Promise<number> {
  for (let width = from; width >= to; width -= step) {
    await resizeViewport(page, { width, height: 800 });
    if ((await bar.getAttribute('data-density')) === target) return width;
  }
  throw new Error(`bar never reached density="${target}" narrowing ${from}px → ${to}px`);
}

/**
 * Phase 27 Theme C: the status bar as a three-column grid, not `ml-auto`/
 * `mr-auto` flex siblings.
 *
 * The regression this guards against is a wrapper element around a segment
 * that renders `null` — it would still occupy a `gap-3` slot, so the left
 * zone's own footprint must not depend on what the right zone has to show.
 * `toHaveCount(0)` on the absent segments would pass even with that bug, so
 * this asserts the left zone's actual measured width instead.
 */
test('the left zone footprint is unaffected by what the right zone renders', async ({ page }) => {
  // Generously wide: this asserts a layout invariant that has nothing to do
  // with the rail's own density collapse, and riding near a density
  // breakpoint (a shortcut rail with more toggles needs more headroom than it
  // used to) is exactly the kind of thing that makes an unrelated assertion
  // flake on a runner whose font metrics differ from the one it was written
  // against.
  await page.setViewportSize({ width: 1600, height: 800 });
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  const leftZone = page.getByTestId('status-bar-left');
  await expect(leftZone).toBeVisible();
  const emptyRightZoneWidth = (await leftZone.boundingBox())!.width;

  /*
    Now give the right zone something to render: a live metrics sample, so the
    monitor cluster mounts.

    Diagnostics used to be the other half of this fixture. Phase 39 moved it
    into the LEFT zone, where populating it legitimately changes the left zone's
    width — so using it here would have made this assertion test the opposite of
    what it is for. `metricsSamples` alone is a purely right-zone change.
  */
  await installMockBridge(page, {
    ...fixtures,
    metricsSamples: [{ at: Date.now(), cpu: 42, memory: 55, gpu: 30, disk: 72 }],
  });
  await page.goto('/');
  await expect(page.getByTestId('monitor-cluster')).toBeVisible();
  const populatedRightZoneWidth = (await leftZone.boundingBox())!.width;

  expect(populatedRightZoneWidth).toBeCloseTo(emptyRightZoneWidth, 0);
});

/**
 * The repositories toggle reads "Git Repos" — plain "Repos" was ambiguous
 * next to the browser/terminal toggles, which are also "repo" surfaces in
 * their own way — and wears the Git mark in Git's own `#F05032`.
 *
 * The colour is asserted as a computed value rather than a class name because
 * that is the whole point of the literal: it must survive whichever accent the
 * user has picked, so a theme token silently replacing it is exactly the
 * regression worth catching.
 *
 * Since Phase 39 the name lives in the shared `.status-label` span and is shown
 * only while the surface is open or the button is hovered. The repositories
 * panel IS open on a fresh profile, so the name is visible here — the wording
 * is still asserted, because the *reason* for "Git Repos" over "Repos" has not
 * changed. The state rule itself is covered in `shortcut-rail.spec.ts`.
 */
test('the repositories toggle is the Git mark in brand orange, named "Git Repos"', async ({
  page,
}) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  const toggle = page.getByTestId('repos-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle.locator('.status-label')).toHaveText('Git Repos');
  await expect(toggle.locator('.status-label')).toBeVisible();
  await expect(toggle.locator('svg').first()).toHaveCSS('color', 'rgb(240, 80, 50)');
});

const GITHUB_REMOTE = {
  name: 'origin',
  fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
  pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
  forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
};

/** A checks-verdict segment for the checked-out branch (`main`, per the fixture). */
const FAILING_PR = {
  number: 7,
  title: 'x',
  state: 'open',
  isDraft: false,
  reviewDecision: null,
  checks: 'failing',
  headBranch: 'main',
  author: 'me',
  url: 'https://example.com/pr/7',
  mergedAt: null,
  closedAt: null,
};

/**
 * Phase 27 Theme A: the bar is now a sibling of the content row, not the
 * column — its left edge must sit at the row's own left edge regardless of
 * the repositories panel's presence, state or width. Before the move this
 * would have drifted with the panel; after it, the row's edge does not move
 * at all, so the bar's left edge is provably constant across all three panel
 * states, not merely close to the aside's in one of them.
 */
test("the bar's left edge does not move with the repositories panel", async ({ page }) => {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');

  const bar = page.getByTestId('status-bar');
  const aside = page.locator('aside[aria-label="Repositories"]');
  await expect(bar).toBeVisible();
  await expect(aside).toBeVisible();
  await animationsSettled(page);

  const openBox = (await bar.boundingBox())!;
  const asideBox = (await aside.boundingBox())!;
  expect(openBox.x).toBeLessThanOrEqual(asideBox.x + 1);

  // Shut the panel — the aside unmounts entirely, but the bar spans the row
  // regardless of what the row's other child is doing.
  await page.getByRole('button', { name: 'Toggle Repositories' }).click();
  await expect(aside).toHaveCount(0);
  await animationsSettled(page);
  const shutBox = (await bar.boundingBox())!;
  expect(shutBox.x).toBeCloseTo(openBox.x, 0);

  // Re-open and drag the splitter to its widest — "mid-slide" is the same
  // invariant at any width in between, and the max is the sharpest case.
  await page.getByRole('button', { name: 'Toggle Repositories' }).click();
  await expect(aside).toBeVisible();
  await animationsSettled(page);
  await page.getByRole('separator', { name: 'Resize repositories sidebar' }).focus();
  await page.keyboard.press('End');
  await animationsSettled(page);
  const resizedBox = (await bar.boundingBox())!;
  expect(resizedBox.x).toBeCloseTo(openBox.x, 0);
});

/**
 * Phase 27 Theme E: narrowing the bar itself (not the window) drives
 * `full → compact → collapsed`, and every segment that moved into the
 * overflow popover keeps its click behaviour — collapsing must not turn an
 * action into a label.
 *
 * Density is measured per zone since Phase 87, so this walks the LEFT zone's
 * own `data-density` down — see the comment at its declaration below for why
 * that still exercises the right zone's collapse too.
 *
 * The two transitions are found by walking the viewport down
 * (`narrowUntilDensity`, above) rather than jumping to a written-down width —
 * `@bilo-io/shell`'s own `md:` (768px) breakpoint sits well under wherever
 * either lands regardless of what this fixture measures, so the bar's own
 * collapse is always what narrows it, never the shell's mobile chrome.
 */
test(
  'narrowing drives compact then collapsed, and a collapsed segment still acts',
  async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 800 });
    await showAllRightItems(page);
    await installMockBridge(page, {
      ...fixtures,
      remotes: [GITHUB_REMOTE],
      diagnostics: {
        candidates: [{ id: 'eslint', label: 'ESLint' }],
        trust: { state: 'trusted', command: null, trustedAt: Date.now() },
        result: { total: 3 },
      },
      metricsSamples: [{ at: Date.now(), cpu: 42, memory: 55, gpu: 30, disk: 72 }],
      forge: { pulls: [FAILING_PR] },
    });
    await page.goto('/');

    // The rail's own zone, not the whole bar (Phase 87: density is measured
    // per zone — see `use-overflow.ts`'s `useZoneDensities`). Left is
    // measured against the bar's whole width, so it is the LAST of the two
    // to give way, not the first: right (finance, monitor, verdicts, alerts)
    // is measured against whatever is left once left's own claim is
    // subtracted, so it degrades earlier. It can also *recover* right where
    // left steps down a level — left giving up its claim hands right a
    // sudden windfall — so reaching `collapsed` on the left is not proof
    // right is still collapsed too; the second narrowing pass below checks
    // right explicitly rather than assuming it.
    const bar = page.getByTestId('status-bar-left');
    const right = page.getByTestId('status-bar-right');
    await expect(bar).toHaveAttribute('data-density', 'full');
    await expect(page.getByTestId('status-segment-checks-verdict')).toBeVisible();

    // `@linux-red` used to live on this test: it jumped straight to three
    // hard-coded viewport widths (1400/1080/900), tuned against macOS's own
    // font metrics. See `narrowUntilDensity`'s own docblock for why walking
    // down instead is what makes this hold on any runner's fonts.
    const compactWidth = await narrowUntilDensity(page, bar, 'compact', { from: 1600 });
    // Icon-only: the toggles' trailing labels are hidden, not removed.
    await expect(page.getByRole('button', { name: 'Toggle Repositories' })).toBeVisible();

    const leftCollapsedWidth = await narrowUntilDensity(page, bar, 'collapsed', {
      from: compactWidth - 20,
    });
    // Left recovering right's room (see above) means right can still be
    // showing its segments here — keep narrowing until it, too, collapses.
    await narrowUntilDensity(page, right, 'collapsed', { from: leftCollapsedWidth });
    await expect(page.getByTestId('status-segment-checks-verdict')).toHaveCount(0);

    const trigger = page.getByTestId('status-overflow');
    await expect(trigger).toBeVisible();
    // `collapseFor` moves every STATUS_SEGMENTS entry into the popover at `collapsed` density
    await expect(trigger).toHaveAccessibleName(/\d+ more/);
    // A window this narrow is well past `@bilo-io/shell`'s `md:` (768px)
    // breakpoint, whose mobile bottom-nav overlay then sits on top of the
    // footer — unrelated to what this test checks, so the trigger is
    // dispatched to directly rather than clicked at a screen coordinate the
    // overlay would intercept (`shortcut-rail.spec.ts` hits the same thing).
    await trigger.dispatchEvent('click');

    const panel = page.getByTestId('status-overflow-panel');
    await expect(panel).toBeVisible();
    for (const name of ['Toggle Repositories', 'Toggle Terminal', 'Toggle Browser']) {
      await expect(panel.getByRole('button', { name })).toBeVisible();
    }
    await expect(panel.getByTestId('status-segment-checks-verdict')).toBeVisible();

    // Click-through: a segment collapsed into the popover keeps its own click
    // behaviour rather than becoming an inert label.
    await panel.getByRole('button', { name: 'Toggle Terminal' }).click();
    await expect(page.locator('[data-terminal-frame]')).toBeVisible();
  },
);
