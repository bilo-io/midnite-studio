// e2e-capability: getBoundingClientRect, computed CSS
import { expect, test, type Page } from '@playwright/test';

import { decodePng, pixelAt, type Raster } from './png-pixels';
import { installShotsBridge } from './shots-helper';
import { animationsSettled, nextFrames } from './conditions';

/**
 * The docked companion panel's three reads, asserted in PIXELS.
 *
 * This spec exists because the previous fix for this bug passed every test
 * there was and did not work. `companion-glow.test.ts` parses the stylesheet
 * and can prove a rule says `inset`; `companion-panel.test.tsx` can prove the
 * class is on the element. Neither can prove anything reached the
 * framebuffer — and what was actually wrong was amplitude, a glow calibrated
 * for a 32px FAB painted inward along a 360×800px panel edge, which is
 * invisible while being, on every textual measure, correct.
 *
 * So: drive the real panel through each state, screenshot it, decode the PNG
 * and sample the light along its edge. Every number below is a ratio against
 * the same frame's own interior rather than an absolute, so a theme change or
 * a different transcript moves both terms and the assertion still means
 * "the edge is lit relative to the middle".
 */

/** Enough of Web Speech for the app to boot headless; the panel greets on mount. */
async function open(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const noop = () => {};
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak: (utterance: { onend?: (event: Event) => void } | undefined) => {
          setTimeout(() => utterance?.onend?.(new Event('end')), 0);
        },
        cancel: noop,
        pause: noop,
        resume: noop,
        getVoices: () => [],
        addEventListener: noop,
        removeEventListener: noop,
        speaking: false,
        pending: false,
        paused: false,
      },
    });
    try {
      const stored = localStorage.getItem('midnite-studio.ui');
      const persisted = stored ? JSON.parse(stored) : { version: 12 };
      persisted.state = { ...persisted.state, companionEnabled: true };
      localStorage.setItem('midnite-studio.ui', JSON.stringify(persisted));
    } catch {
      /* Unparseable profile — the app discards it too. */
    }
  });
  await installShotsBridge(page, {});
  await page.goto('/');
  await expect(page.getByRole('columnheader', { name: 'Commit message' })).toBeVisible();
  // Motion ON: two of the three states under test ARE animations, and the
  // reduced-motion fallback is asserted separately at the end of this file.
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.setAttribute('data-motion', 'full');
  });
  await page.keyboard.press('Meta+l');
  await page.keyboard.press('c');
  await expect(page.getByTestId('companion-panel')).toBeVisible();
  /*
    Let the greeting finish before touching anything.

    The panel greets on mount, which walks the state machine through
    `greeting`/`speaking` and back to `idle` — and every one of those steps is
    React writing the `data-companion-state` prop. A manual `setAttribute`
    lands on the DOM, not on the prop, so a render that arrives afterwards
    silently reverts it and the next screenshot photographs the wrong state.
    That is not theoretical: it is what made this file's `speaking` floor
    measure exactly `idle`'s number on one run in two.

    Waiting for the attribute to be ABSENT is waiting for the machine to reach
    `idle`, after which nothing moves it until this spec does.
  */
  await expect(page.getByTestId('companion-panel')).not.toHaveAttribute(
    'data-companion-state',
    /.*/,
  );
}

/**
 * Put the panel in `state` (absent attribute for idle) at speech level
 * `level`.
 *
 * The attribute is set directly rather than by driving the state machine to
 * each value, the same choice `companion-shots.spec.ts` makes and for the
 * same reason: `thinking`, `handoff` and a sustained `speaking` are only
 * reachable through machinery this spec is not testing, and the attribute is
 * the entire input to the CSS under test. `--companion-level` goes on the
 * root because that is precisely where `speaker.ts` writes it.
 */
async function setState(page: Page, state: string | null, level = 0): Promise<void> {
  await page.evaluate(
    ({ next, lvl }) => {
      const el = document.querySelector('[data-testid="companion-panel"]')!;
      if (next) el.setAttribute('data-companion-state', next);
      else el.removeAttribute('data-companion-state');
      document.documentElement.style.setProperty('--companion-level', String(lvl));
    },
    { next: state, lvl: level },
  );
  await animationsSettled(page);
}

/**
 * Stop the clock at a chosen phase before measuring.
 *
 * Not a nicety — without it this file is genuinely flaky, and CI proved it
 * (three attempts, `idle` scoring 1.07 against 1.25 locally). The panel is
 * 360×650, so a ~92deg sector of a conic gradient covers far more of the
 * PERIMETER pointing along a long side than it does pointing at a short one:
 * the same glow, unchanged, measures nearly twice as bright depending on
 * where the 15s orbit happens to have got to when the shutter opens.
 *
 * So each state is photographed at a defined phase instead. `200deg` puts the
 * lit sector down the panel's left edge (the same angle the reduced-motion
 * rule pins to), and `--companion-glow` is held at the top of
 * `companion-think-pulse`'s 0→24px travel so `thinking` is measured at its
 * peak rather than wherever the second animation landed. Inline styles, so
 * they beat the stylesheet's own `animation` shorthand.
 *
 * The orbit's motion is not lost coverage: it is what the two specs after
 * this one assert, on the computed styles where it can be read exactly rather
 * than inferred from a brightness.
 */
async function freezeAtPhase(page: Page): Promise<void> {
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="companion-panel"]') as HTMLElement;
    el.style.animation = 'none';
    el.style.setProperty('--companion-orbit', '200deg');
    el.style.setProperty('--companion-glow', '24px');
    // The chat is not what is measured, and the greeting is picked at random: an
    // afternoon line that wraps to a third row pushed its bubbles into
    // `groundMean`'s patch and read a healthy idle glow as 1.23.
    const thread = el.querySelector<HTMLElement>('[data-testid="companion-thread"]');
    if (!thread) throw new Error('companion-thread is missing from the panel');
    thread.style.visibility = 'hidden';
  });
  await nextFrames(page, 2);
}

/** Mean luminance of the one-pixel ring `depth` inside the raster's edge. */
function ringMean(raster: Raster, depth: number): number {
  let sum = 0;
  let n = 0;
  const add = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= raster.width || y >= raster.height) return;
    const [r, g, b] = pixelAt(raster, x, y);
    sum += r + g + b;
    n += 1;
  };
  for (let x = depth; x < raster.width - depth; x += 3) {
    add(x, depth);
    add(x, raster.height - 1 - depth);
  }
  for (let y = depth; y < raster.height - depth; y += 3) {
    add(depth, y);
    add(raster.width - 1 - depth, y);
  }
  return sum / n / 3;
}

/**
 * Mean luminance of an empty patch of the panel's middle — the reference the
 * edge is measured against.
 *
 * Deliberately NOT another deep ring. A ring at 120px still runs along the top
 * of the transcript, where the greeting bubble sits, and the greeting text is
 * not the same length every run ("Back at it." / "Evening. The studio is
 * yours."). That alone moved the denominator between 21.3 and 24.2 here, which
 * is enough to swing the ratio by a sixth — and it is the likeliest half of
 * why CI scored `idle` at 1.07 where this machine scored 1.22. This patch sits
 * below the last turn and above the input bar, so it is panel fill in every
 * state and every run.
 *
 * It starts at 70% of the height, not 55%: the greeting grew an overview turn
 * (bullets, links, a second bubble) that reaches ~66%, and a patch that
 * overlapped its bubbles measured bubble fill as "ground", dragging `idle`
 * to ~1.04 with a glow that was visibly fine.
 */
function groundMean(raster: Raster): number {
  let sum = 0;
  let n = 0;
  for (let y = Math.round(raster.height * 0.7); y < Math.round(raster.height * 0.86); y += 3) {
    for (let x = 120; x < raster.width - 120; x += 3) {
      const [r, g, b] = pixelAt(raster, x, y);
      sum += r + g + b;
      n += 1;
    }
  }
  return sum / n / 3;
}

/**
 * How much brighter the panel's edge REGION is than its own interior, in this
 * frame.
 *
 * Averaged over four depths rather than read at one, and the shallowest is
 * 4px in rather than 1px. Both choices are what make this measure the bug.
 * The state that shipped broken drew a 4px inset ring, which at a single
 * one-pixel depth measures about as bright as the fix does — it is simply
 * gone by the sixth pixel, where the fix still reaches thirty-odd. Sampling
 * across depth measures the glow's REACH, which is the thing a human sees;
 * starting at 4px keeps the panel's own hairline borders out of the number.
 *
 * The denominator is `groundMean`'s empty patch — 120px in from either side
 * and well past the widest band any state paints, so it is unlit panel fill in
 * every state, which is what makes this a ratio the theme cannot move.
 */
async function edgeLift(page: Page): Promise<number> {
  await freezeAtPhase(page);
  const panel = page.getByTestId('companion-panel');
  const box = (await panel.boundingBox())!;
  const raster = decodePng(await page.screenshot({ clip: box }));
  const depths = [4, 10, 18, 28];
  const lit = depths.reduce((sum, d) => sum + ringMean(raster, d), 0) / depths.length;
  return lit / groundMean(raster);
}

test('idle, thinking and speaking each light the panel edge, and each differently', async ({
  page,
}) => {
  await open(page);

  await setState(page, null);
  const idle = await edgeLift(page);
  await setState(page, 'thinking');
  const thinking = await edgeLift(page);
  await setState(page, 'speaking', 0.85);
  const speaking = await edgeLift(page);

  // Idle is the muted one, but it is not nothing. The version that shipped
  // broken measures about 1.0 here — its 4px ring reaches no further than the
  // panel's own fill, which is the bug report in one number.
  expect(idle, `idle edge lift ${idle}`).toBeGreaterThan(1.3);
  // …and each state is a clear step up from the one below it, so the three
  // are told apart at a glance rather than by comparison.
  expect(thinking, `thinking ${thinking} vs idle ${idle}`).toBeGreaterThan(idle * 1.35);
  expect(speaking, `speaking ${speaking} vs thinking ${thinking}`).toBeGreaterThan(thinking * 1.4);
});

test('the speaking glow tracks the level speaker.ts writes', async ({ page }) => {
  await open(page);

  await setState(page, 'speaking', 0);
  const quiet = await edgeLift(page);
  await setState(page, 'speaking', 0.35);
  const middling = await edgeLift(page);
  await setState(page, 'speaking', 0.85);
  const loud = await edgeLift(page);

  // The floor first. The local voice engine emits no word boundaries, so the
  // level genuinely sits at 0 for seconds at a time — a state that only lights
  // up on a pulse is a state nobody sees speak.
  expect(quiet, `speaking at level 0 lifted the edge by ${quiet}`).toBeGreaterThan(1.6);
  expect(middling).toBeGreaterThan(quiet);
  expect(loud).toBeGreaterThan(middling);
});

/**
 * The "matched up" requirement, in the rendered styles rather than the source.
 *
 * The arc lives in the host's own conic border and the bloom in its `::after`,
 * and they have to be the same object seen twice. One animated inheriting
 * angle is how that is guaranteed — so the proof is that the pseudo's
 * resolved gradient carries the SAME `from` angle as the host's, at an
 * arbitrary moment mid-rotation, and that the angle is moving at all.
 */
test('the idle arc and its bloom orbit on one timeline', async ({ page }) => {
  await open(page);
  await setState(page, null);

  const read = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-testid="companion-panel"]') as HTMLElement;
      const angleOf = (image: string): string => image.match(/from ([\d.]+deg)/)?.[1] ?? '';
      return {
        host: angleOf(getComputedStyle(el).backgroundImage),
        band: angleOf(getComputedStyle(el, '::after').backgroundImage),
      };
    });

  const first = await read();
  expect(first.host, 'the host ring should carry a resolved orbit angle').not.toBe('');
  expect(first.band, 'the bloom should carry the same angle, not its initial 0deg').toBe(first.host);

  // The orbit is an infinite animation: poll until the angle has moved off its first reading.
  await expect.poll(async () => (await read()).host).not.toBe(first.host);
  const second = await read();
  expect(second.band).toBe(second.host);
  expect(second.host, 'the orbit should have advanced').not.toBe(first.host);
});

test('idle orbits at a fifth of thinking, and both motion gates stop it', async ({ page }) => {
  await open(page);

  const duration = async (state: string | null): Promise<string> => {
    await setState(page, state);
    return page.evaluate(
      () =>
        getComputedStyle(document.querySelector('[data-testid="companion-panel"]')!)
          .animationDuration,
    );
  };

  expect(await duration(null)).toBe('15s');
  expect(await duration('thinking')).toContain('3s');

  await setState(page, null);
  await page.evaluate(() => document.documentElement.setAttribute('data-motion', 'reduced'));
  const still = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('[data-testid="companion-panel"]')!);
    return { name: cs.animationName, orbit: cs.getPropertyValue('--companion-orbit').trim() };
  });
  expect(still.name).toBe('none');
  // Pinned, not merely stopped: a frozen arc parked wherever the clock left it
  // reads as damage rather than as stillness.
  expect(still.orbit).toBe('200deg');

  await page.evaluate(() => {
    document.documentElement.setAttribute('data-motion', 'full');
    document.documentElement.setAttribute('data-window-focused', 'false');
  });
  expect(
    await page.evaluate(
      () =>
        getComputedStyle(document.querySelector('[data-testid="companion-panel"]')!)
          .animationPlayState,
    ),
  ).toBe('paused');
});
