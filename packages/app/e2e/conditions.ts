import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Condition-based waits that replace `page.waitForTimeout` (Phase 116 Theme C).
 *
 * Each one waits on a signal the browser itself exposes rather than on elapsed time, so it is as
 * fast as the app allows and does not flake when the machine is slow.
 */

/**
 * Resolves after `count` animation frames. A frame boundary is where ResizeObserver callbacks,
 * layout and React's commit for the change that triggered them have all run, so this is the
 * condition "one reflow has happened" after `setViewportSize` or a dispatched event.
 */
export async function nextFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        const step = (left: number): void => {
          if (left <= 0) resolve();
          else requestAnimationFrame(() => step(left - 1));
        };
        step(n);
      }),
    count,
  );
}

/**
 * Waits for the viewport to actually be `width` wide, then one reflow. `setViewportSize` resolves
 * before the page has laid out against the new size.
 */
export async function resizeViewport(
  page: Page,
  size: { width: number; height: number },
): Promise<void> {
  await page.setViewportSize(size);
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(size.width);
  await nextFrames(page);
}

/**
 * Waits until every FINITE CSS animation and transition in the document has finished.
 * Infinite animations (an orbiting glow) are ignored, since they never finish. Loops because a
 * finished transition can start the next one.
 */
export async function animationsSettled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const finite = (): Animation[] =>
      document.getAnimations().filter((a) => {
        const iterations = a.effect?.getComputedTiming().iterations;
        return a.playState === 'running' && iterations !== Infinity;
      });
    for (let round = 0; round < 20; round += 1) {
      const running = finite();
      if (running.length === 0) return;
      await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
    }
  });
  await nextFrames(page, 1);
}

/**
 * Waits until the element's pixels stop changing between two consecutive captures. The signal for
 * a canvas (WebGL, sigma) that animates without any DOM completion event.
 */
export async function pixelsStable(locator: Locator): Promise<Buffer> {
  let previous: Buffer | null = null;
  let latest: Buffer = Buffer.alloc(0);
  await expect
    .poll(
      async () => {
        latest = await locator.screenshot();
        const same = previous !== null && previous.equals(latest);
        previous = latest;
        return same;
      },
      { intervals: [50, 100, 150, 250], timeout: 10_000 },
    )
    .toBe(true);
  return latest;
}

/**
 * Runs `action`, waits for the element's pixels to change from what they were before it, then
 * waits for them to stop changing. For a canvas camera move (sigma's `camera.animate`) that has no
 * DOM signal: the change proves the move started, the stability proves it landed.
 */
export async function pixelsSettledAfter(
  locator: Locator,
  action: () => Promise<void>,
): Promise<Buffer> {
  const before = await locator.screenshot();
  await action();
  await expect.poll(async () => (await locator.screenshot()).equals(before)).toBe(false);
  return pixelsStable(locator);
}

/**
 * Resolves once the title bar's page crumb has folded its label away, `PAGE_LABEL_REVEAL_MS` after arrival. A crop
 * of the title bar taken before this has whichever width the timer allowed.
 */
export async function pageLabelFolded(page: Page): Promise<void> {
  await expect(page.locator('header .breadcrumb-page-label')).toHaveAttribute('data-revealed', 'false');
}
