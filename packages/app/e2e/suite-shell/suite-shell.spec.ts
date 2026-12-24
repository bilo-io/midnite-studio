// e2e-capability: getBoundingClientRect
import { expect, test, type Page } from '@playwright/test';

import { AGENTS_EMPTY_ANSWERS, installSuiteBridge, SUITE_APP_URLS, VANGUARD_EMPTY_ANSWERS } from '../../test-support/suite-bridge';

/**
 * The suite shell, in two hosts that render it (Phase 123 Theme I.1): Vanguard and Agents.
 *
 * The phase names Vanguard and Vault, but Vault was retired into Vanguard (Phase 124), so the second host is
 * Agents. Each app is served by its own Vite server (`playwright.config.ts`) and driven through a deep-proxy
 * `window.midniteStudio` (`test-support/suite-bridge.ts`).
 *
 * Browser capability: real keyboard dispatch (`Mod+,` goes through the frame's window-level `keydown`
 * dispatcher, which jsdom's synthetic events do not exercise end to end), real `dblclick` hit-testing on the
 * title bar's drag region against its interactive children, and real layout for the fixed rail and title bar.
 * Everything else about the shell (nav config, chords, panels) is a vitest in `packages/frame`.
 *
 * The Agents host's navigation test also walks the Agents page's Info section links: absolutely positioned
 * text in that page once stretched the document, so a link scrolled the whole shell and took the tabs out
 * of view. Only real layout and scrolling can catch that.
 */
const APPS = [
  { id: 'vanguard', name: 'Midnyte Guardian', url: SUITE_APP_URLS.vanguard, answers: VANGUARD_EMPTY_ANSWERS },
  { id: 'agents', name: 'Midnyte Agents', url: SUITE_APP_URLS.agents, answers: AGENTS_EMPTY_ANSWERS },
] as const;

/** Uncaught renderer errors this test saw; a pane that throws unmounts the shell, so none is expected. */
const pageErrors: string[] = [];

async function open(page: Page, app: (typeof APPS)[number], frameless = true): Promise<void> {
  await installSuiteBridge(page, { frameless, answers: app.answers });
  await page.setViewportSize({ width: 1200, height: 760 });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(app.url);
  await expect(page.locator(`.app-shell[data-app="${app.id}"]`)).toBeVisible();
}

/** Every Info section link moves the tab panel only: the shell and page header stay put, the tabs stay usable. */
async function checkAgentsInfoLinks(page: Page): Promise<void> {
  await page.getByRole('complementary', { name: 'Views' }).locator('a[data-view="agents"]').click();
  await page.getByTestId('agents-tab-info').click();
  await expect(page.getByTestId('agents-info')).toBeVisible();
  const shellState = () =>
    page.getByRole('tabpanel').evaluate((panel) => {
      const moved: string[] = [];
      for (let el = panel.parentElement; el; el = el.parentElement) {
        if (el.scrollTop !== 0 || el.scrollLeft !== 0) moved.push(`${el.tagName}.${el.className} ${el.scrollTop}`);
      }
      const doc = document.documentElement;
      return {
        moved,
        // Nothing may stretch the document: that is what made the shell scrollable at all.
        overflow: doc.scrollHeight - doc.clientHeight,
        headerTop: document.querySelector('[data-testid="agents-header"]')!.getBoundingClientRect().top,
      };
    });
  const before = await shellState();
  expect(before).toMatchObject({ moved: [], overflow: 0 });
  const nav = page.getByRole('navigation', { name: 'On this page' });
  for (const name of ['Links', 'Glossary', 'How a custom agent runs', 'The five stages', 'Links']) {
    const link = nav.getByRole('button', { name });
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'true');
    expect(await shellState()).toEqual(before);
    await expect(page.getByTestId('agents-tab-list')).toBeInViewport();
  }
  await page.getByTestId('agents-tab-list').click();
  await expect(page.getByTestId('agents-tab-list')).toHaveAttribute('aria-selected', 'true');
}

for (const app of APPS) {
  test.describe(`${app.name}`, () => {
    test.beforeEach(() => {
      pageErrors.length = 0;
    });
    test.afterEach(() => {
      expect(pageErrors).toEqual([]);
    });

    test('renders the shell (title bar, logo, rail, Settings row) and navigates the rail', async ({ page }) => {
      await open(page, app);
      // The title bar carries location crumbs since #1910; the app's name is its logo tile's.
      await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible();
      await expect(page.getByTestId('app-logo-tile').getByRole('img', { name: app.name })).toBeVisible();
      const rail = page.getByRole('complementary', { name: 'Views' });
      await expect(rail).toBeVisible();
      // One row is current. Since #1910 the first row is the pinned Dashboard, not the view the app opens on.
      const current = rail.locator('a[data-view][aria-current="page"]');
      await expect(current).toHaveCount(1);
      await expect(rail.getByRole('button', { name: 'Settings' })).toBeVisible();

      // Rail navigation: a row that was not current becomes the current one.
      const startView = await current.getAttribute('data-view');
      const other = rail.locator(`a[data-view]:not([data-view="${startView}"])`).first();
      const otherView = await other.getAttribute('data-view');
      await other.click();
      await expect(current).toHaveCount(1);
      await expect(current).toHaveAttribute('data-view', otherView!);

      if (app.id === 'agents') await checkAgentsInfoLinks(page);
    });

    test('opens Settings from the rail and from Mod+, and leaves it again', async ({ page }) => {
      await open(page, app);
      const settings = page.getByTestId('suite-settings');
      await page.getByRole('complementary', { name: 'Views' }).getByRole('button', { name: 'Settings' }).click();
      await expect(settings).toBeVisible();

      // Back to a view through the rail, then the chord. `Mod` is Cmd on macOS and Ctrl elsewhere.
      await page.getByRole('complementary', { name: 'Views' }).locator('a[data-view]').first().click();
      await expect(settings).toHaveCount(0);
      await page.keyboard.press('ControlOrMeta+,');
      await expect(settings).toBeVisible();
    });

    test('double-clicking the title bar toggles maximise; a control in it does not', async ({ page }) => {
      await open(page, app);
      const calls = () => page.evaluate(() => window.__shellCalls?.toggleMaximize ?? -1);
      expect(await calls()).toBe(0);
      // The bar's empty middle, between the crumbs and the clock, is the drag region.
      const bar = page.getByRole('banner', { name: 'Window title bar' });
      const box = await bar.boundingBox();
      if (!box) throw new Error('title bar has no box');
      await bar.dblclick({ position: { x: box.width / 2, y: box.height / 2 } });
      expect(await calls()).toBe(1);
      await page.getByRole('button', { name: 'Toggle theme' }).dblclick();
      expect(await calls()).toBe(1);
    });
  });
}
