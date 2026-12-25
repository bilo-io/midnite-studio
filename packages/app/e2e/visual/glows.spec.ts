import { expect, test, type Page } from '@playwright/test';

import { animationsSettled, nextFrames, pageLabelFolded } from '../conditions';
import {
  clickRailLink,
  fixtures,
  freezeClock,
  installMockBridge,
  type MockFixtures,
  prepareForVisualCapture,
  seedUiState,
  setTheme,
} from '../shots-helper';

/**
 * The state glows (Phase 82 Theme D, second slice): the companion panel's three states, the title bar's
 * live-agent count, a running loop launcher, and the two buttons that light up under the pointer.
 *
 * Browser capability: appearance. These are gradients, masks and box-shadows with no text to read. The
 * functional specs keep the behaviour (orbits, timings, the reduced-motion switch); these hold the still
 * frame a user sees under reduced motion, which is also the only frame that is the same twice.
 */
async function openDark(page: Page, data: MockFixtures = fixtures): Promise<void> {
  await installMockBridge(page, data);
  await page.goto('/');
  await expect(page.getByTestId('status-bar')).toBeVisible();
  await setTheme(page, 'dark');
}

for (const state of ['idle', 'thinking', 'speaking'] as const) {
  test(`the companion panel's edge while ${state}`, async ({ page }) => {
    await page.addInitScript(() => {
      const noop = () => {};
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          speak: (utterance: { onend?: (event: Event) => void } | undefined) => {
            setTimeout(() => utterance?.onend?.(new Event('end')), 0);
          },
          cancel: noop, pause: noop, resume: noop, getVoices: () => [],
          addEventListener: noop, removeEventListener: noop,
          speaking: false, pending: false, paused: false,
        },
      });
    });
    await seedUiState(page, { companionEnabled: true });
    await openDark(page);
    // By the button and its row, not the chord: a key pressed before the app has mounted its dispatcher is lost.
    await page.getByRole('button', { name: 'Open quick access panel' }).click();
    await page.getByTestId('quick-access-row-c').click();
    const panel = page.getByTestId('companion-panel');
    await expect(panel).toBeVisible();
    // The greeting walks the machine through `speaking` and back; the attribute is absent once it is idle.
    await expect(panel).not.toHaveAttribute('data-companion-state', /.*/);
    await prepareForVisualCapture(page);
    /*
      The attribute and `--companion-level` are the CSS's whole input, so they are set directly
      (`companion-panel-glow.spec.ts` does the same). The thread is hidden because its greeting is picked at
      random, and the orb because it is a particle canvas that draws a different frame every time.
    */
    await panel.evaluate((el, next) => {
      if (next !== 'idle') el.setAttribute('data-companion-state', next);
      document.documentElement.style.setProperty('--companion-level', next === 'speaking' ? '0.85' : '0');
      for (const id of ['companion-thread', 'companion-orb']) {
        const moving = el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        if (!moving) throw new Error(`${id} is missing from the panel`);
        moving.style.visibility = 'hidden';
      }
    }, state);
    await animationsSettled(page);
    await expect(panel).toHaveScreenshot(`companion-${state}.png`);
  });
}

const LIVE_AGENT: MockFixtures['terminalSessions'] = [
  {
    session: {
      id: 'sess-claude', kind: 'agent', agentId: 'claude', title: 'midnite-studio',
      cwd: '/tmp/midnite-studio', repoId: 'repo-1', createdAt: 1_787_000_000,
    },
    live: { ptyId: 'pty-restored', pid: 4242, cols: 80, rows: 24 },
  },
];

test('the title bar\'s live-agent count and a running loop launcher', async ({ page }) => {
  await freezeClock(page);
  await openDark(page, { ...fixtures, terminalSessions: LIVE_AGENT });
  // Opening the loops console is what binds a restored session, and it holds the launcher strip open.
  await page.getByRole('button', { name: 'Open quick access panel' }).click();
  await page.keyboard.press('l');
  await expect(page.getByTestId('titlebar-agent-count')).toBeVisible();
  await expect(page.getByTestId('fab-launchers')).toHaveAttribute('data-expanded', 'true');
  await prepareForVisualCapture(page);
  await page.getByTestId('loop-launcher-watchdog').evaluate((el) => el.classList.add('is-running', 'is-pulsing'));
  await page.mouse.move(0, 0);
  await pageLabelFolded(page);
  await animationsSettled(page);
  // The whole bar, because the launcher's glow spills past the cluster's own box. The pill shows live weather.
  await expect(page.locator('header').first()).toHaveScreenshot('titlebar-agents-live.png', {
    mask: [page.getByTestId('titlebar-status-pill')],
  });
});

test('the "+" tile under the pointer in Media ▸ Images', async ({ page }) => {
  await openDark(page, { ...fixtures, media: { files: { 'image:launch': { 'shot-1.png': 'png' } } } });
  const plus = page.getByRole('button', { name: 'Generate image' });
  await expect(async () => {
    await clickRailLink(page, 'Images');
    await page.getByRole('tab', { name: 'Images' }).click();
    await expect(plus).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await prepareForVisualCapture(page);
  await plus.hover();
  await animationsSettled(page);
  await expect(plus).toHaveScreenshot('media-plus-tile-hover.png');
});

test('the Insights button under the pointer on the Finance board', async ({ page }) => {
  await openDark(page, { ...fixtures, markets: {} });
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await page.getByRole('tab', { name: /^Finance/ }).click();
  const insights = page.getByRole('button', { name: 'Insights' });
  await expect(insights).toBeVisible();
  await prepareForVisualCapture(page);
  await insights.hover();
  await animationsSettled(page);
  await nextFrames(page);
  await expect(insights).toHaveScreenshot('finance-insights-hover.png');
});
