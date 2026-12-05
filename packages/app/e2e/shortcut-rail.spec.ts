// e2e-capability: getBoundingClientRect, real pointer hover
import { expect, test, type Locator, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge } from '../test-support/mock-bridge';

/**
 * Narrows the window from `from` down in `step`-px strides, stopping the
 * instant `bar`'s own `data-density` first reports `target` — used instead of
 * a written-down pixel width because density is decided from *measured*
 * content width (`use-overflow.ts`), which a runner's font metrics change out
 * from under a hard-coded number (`@linux-red`, Phase 38 Theme I). Mirrors
 * `status-bar.spec.ts`'s identical helper rather than importing it — each e2e
 * spec file in this suite is self-contained, with no shared helpers module.
 */
async function narrowUntilDensity(
  page: Page,
  bar: Locator,
  target: 'compact' | 'collapsed',
  { from, to = 320, step = 20 }: { from: number; to?: number; step?: number },
): Promise<number> {
  for (let width = from; width >= to; width -= step) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(50); // allow-timeout: one reflow after setViewportSize before measuring
    if ((await bar.getAttribute('data-density')) === target) return width;
  }
  throw new Error(`bar never reached density="${target}" narrowing ${from}px → ${to}px`);
}

/**
 * The status bar's shortcut rail (Phase 39 Themes A–F).
 *
 * The end-to-end proof for a change whose whole point is what the bar *looks
 * like at rest*: five toggles showing chords and no names, and clusters
 * separated by rules that appear only where there is something on both sides
 * of them.
 *
 * The four loop launchers used to be here too. They moved to the title bar's
 * agent cluster with the live-agent count, and their specs went with them to
 * `titlebar-agents.spec.ts`.
 *
 * Deliberately not a screenshot suite — the density × state matrix belongs to
 * Theme G, which is not in this PR. These are the behavioural assertions that
 * would break silently under a refactor.
 *
 * **Six of this spec's original twelve tests moved to
 * `status-bar.bridge.test.tsx` under jsdom** (Phase 82 Theme C, wave 1) — the
 * separator-pruning and zone/render-order tests, none of which needed real
 * CSS or real layout. The six tests remaining here are a genuine geometry/CSS
 * straggler: the three name-reveal tests turn on a `[data-density]`-scoped
 * rule in `styles.css` that jsdom never applies (see `status-toggle.tsx`'s own
 * comment), the two density tests need real measured `scrollWidth`/
 * `clientWidth` narrowing jsdom cannot produce, and "the palette and
 * Go-to-File live only on the rail" asserts an ABSENCE in the title bar — a
 * different component, so the check is inherently cross-component.
 *
 * **Phase 116 Theme C, wave C7a audited the six that remain and moved none.** A name is shown or hidden by the stylesheet's
 * `[data-density] .status-toggle[data-named='false'] .status-label` rule and by `:hover`, so `toBeVisible`/`toBeHidden` read real CSS;
 * the density tests measure real widths; and the absence from the title bar needs the whole `App` header, which no jsdom
 * harness mounts.
 */
const left = (page: Page) => page.getByTestId('status-bar-left');

async function open(page: Page): Promise<void> {
  await installMockBridge(page, { ...fixtures });
  await page.goto('/');
  await expect(page.getByTestId('status-bar')).toBeVisible();
}

/**
 * A bar with enough in it that the density thresholds sit where
 * `status-bar.spec.ts` measured them — full ≥ ~1200px, compact ~1000-1150px,
 * collapsed ≤ ~950px. The default fixture leaves both zones sparse, so it stays
 * `full` at widths where a real session would already have collapsed.
 */
async function openWide(page: Page): Promise<void> {
  await installMockBridge(page, {
    ...fixtures,
    diagnostics: {
      candidates: [{ id: 'eslint', label: 'ESLint' }],
      trust: { state: 'trusted', command: null, trustedAt: Date.now() },
      result: { total: 3 },
    },
    metricsSamples: [{ at: Date.now(), cpu: 42, memory: 55, gpu: 30, disk: 72 }],
  } as never);
  await page.goto('/');
  await expect(page.getByTestId('status-bar')).toBeVisible();
}

/**
 * At rest the rail teaches chords, not names. This is the phase's premise, and
 * the one thing a well-meaning refactor back to an always-visible label would
 * undo without failing anything else.
 *
 * Asserted against `aria-pressed` rather than "no toggle has a name": the
 * repositories panel is open on a fresh profile, so `repos-toggle` *is* active
 * and legitimately shows "Git Repos". The rule being tested is that the name
 * tracks the surface, not that the bar is always bare.
 */
test('a toggle shows its chord always, and its name only while its surface is open', async ({
  page,
}) => {
  await open(page);
  for (const [testId, name] of [
    ['repos-toggle', 'Git Repos'],
    ['terminal-toggle', 'Terminal'],
    ['browser-toggle', 'Browser'],
    ['palette-toggle', 'Palette'],
    ['files-toggle', 'Go to File'],
  ] as const) {
    const toggle = page.getByTestId(testId);
    await expect(toggle).toBeVisible();
    await expect(toggle.locator('.status-chord')).toBeVisible();

    /*
      Visibility, not `toContainText`. The name lives in a `hidden` span rather
      than being conditionally unmounted — one node, two independent gates (the
      state rule in JS and `.status-label`'s density rule in CSS) — and
      `textContent` includes hidden text, so a text assertion would pass in
      both states and prove nothing.
    */
    const label = toggle.locator('.status-label');
    await expect(label).toHaveText(name);
    const surfaceOpen = (await toggle.getAttribute('aria-pressed')) === 'true';
    if (surfaceOpen) await expect(label).toBeVisible();
    else await expect(label).toBeHidden();
  }
});

test('toggling a surface on reveals that button’s name, and only that one', async ({ page }) => {
  await open(page);
  const terminal = page.getByTestId('terminal-toggle');
  await expect(terminal.locator('.status-label')).toBeHidden();
  await terminal.click();
  await expect(terminal).toHaveAttribute('aria-pressed', 'true');
  await expect(terminal.locator('.status-label')).toBeVisible();
  // The pointer is over `terminal` after the click, so the one neighbour
  // checked is a button it is definitely not hovering.
  await expect(page.getByTestId('browser-toggle').locator('.status-label')).toBeHidden();
});

test('hovering reveals a name without changing the surface', async ({ page }) => {
  await open(page);
  const browser = page.getByTestId('browser-toggle');
  await browser.hover();
  await expect(browser.locator('.status-label')).toBeVisible();
  await expect(browser).toHaveAttribute('aria-pressed', 'false');
});

/**
 * The two controls Theme C moved out of the title bar. Asserting the title bar
 * no longer has them is half the point — one control, one home.
 */
test('the palette and Go-to-File live only on the rail', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('palette-toggle')).toBeVisible();
  await expect(page.getByTestId('files-toggle')).toBeVisible();
  await expect(left(page).locator('[data-testid="palette-toggle"]')).toHaveCount(1);

  const titleBarPalette = page.locator('header').getByRole('button', { name: /Command Palette/i });
  await expect(titleBarPalette).toHaveCount(0);
});

/**
 * Density beats state for the NAME: at `compact` no toggle shows one, active
 * or not.
 *
 * The rule lives in one place (`.status-label` under `[data-density]`) and this
 * is the assertion that it still wins over the JS-driven state gate. An active
 * label reappearing in a narrow window could re-trigger the very overflow that
 * produced the narrow window.
 *
 * The CHORD is a different story on purpose: it carries no density rule at
 * all (`styles.css`'s own comment on `.status-chord`), so narrowing the
 * window must never take it away — "at rest you read the chord" is the
 * rail's entire premise, and `compact` is exactly when a user needs that
 * premise to hold.
 */
test('compact density hides every name but keeps every chord, including on an active toggle', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 800 });
  await openWide(page);
  const repos = page.getByTestId('repos-toggle');
  await expect(repos).toHaveAttribute('aria-pressed', 'true');
  await expect(repos.locator('.status-label')).toBeVisible();
  await expect(repos.locator('.status-chord')).toBeVisible();

  // The rail's own zone, not the whole bar (Phase 87: density is measured
  // per zone, so a crowded right zone no longer decides when the rail goes
  // compact).
  const bar = page.getByTestId('status-bar-left');
  // `@linux-red` used to live on this test — it asserted `compact` at a
  // hard-coded 1080px, tuned against macOS's own font metrics. See
  // `narrowUntilDensity`'s own docblock for why walking down instead is what
  // makes this hold on any runner's fonts.
  await narrowUntilDensity(page, bar, 'compact', { from: 1600 });
  await expect(repos.locator('.status-label')).toBeHidden();
  await expect(repos.locator('.status-chord')).toBeVisible();
  // Hovering must not bring the name back at compact either; the chord was
  // never gone to begin with.
  await repos.hover();
  await expect(repos.locator('.status-label')).toBeHidden();
  await expect(repos.locator('.status-chord')).toBeVisible();
});

/**
 * The regression that made the state gate CSS rather than a `hidden` attribute.
 *
 * `overflow-popover.tsx`'s own comment states the contract: its panel portals
 * into `document.body`, outside the zone's own `<div data-density>`, "so a
 * segment's label comes back automatically — no override needed". A JS `hidden` travelled
 * with the element into that portal, and the popover listed five unlabelled 14px
 * glyphs with their chords — the one surface where the name is the only
 * affordance there is.
 */
test('the overflow popover shows every rail toggle’s name', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 800 });
  await openWide(page);
  const bar = page.getByTestId('status-bar-left');
  // Phase 87: the rail is now measured against the bar's own whole budget,
  // not a shared one, so it takes a genuinely narrow window to force it into
  // `collapsed` on its own — narrow enough to cross `@bilo-io/shell`'s `md:`
  // (768px) breakpoint into its mobile bottom-nav layout, which sits on top
  // of the footer at that width. That overlay is unrelated to what this test
  // checks (the popover's own contract), so the trigger is dispatched to
  // directly rather than clicked at a screen coordinate the overlay would
  // intercept.
  await narrowUntilDensity(page, bar, 'collapsed', { from: 1600 });

  const trigger = page.getByTestId('status-overflow');
  await trigger.dispatchEvent('click');
  const panel = page.getByTestId('status-overflow-panel');
  await expect(panel).toBeVisible();

  for (const name of ['Git Repos', 'Terminal', 'Browser', 'Palette', 'Go to File']) {
    await expect(panel.getByText(name, { exact: true })).toBeVisible();
  }
});

