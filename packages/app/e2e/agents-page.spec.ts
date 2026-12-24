// e2e-capability: real layout and scrolling (jsdom has neither), so a scroll that moves the shell shows up
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { clickRailLink, installMockBridge } from '../test-support/mock-bridge';

async function openInfo(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 640 });
  await installMockBridge(page, fixtures);
  await page.goto('/');
  await clickRailLink(page, 'Agents');
  await page.getByTestId('agents-tab-info').click();
  await expect(page.getByTestId('agents-info')).toBeVisible();
}

/** Every element above the tab panel that has been scrolled, and where the page header sits. */
function shellState(page: Page) {
  return page.getByRole('tabpanel').evaluate((panel) => {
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
}

test('an Info section link scrolls only the panel, never the shell', async ({ page }) => {
  await openInfo(page);
  const before = await shellState(page);
  expect(before).toMatchObject({ moved: [], overflow: 0 });
  const nav = page.getByRole('navigation', { name: 'On this page' });
  for (const name of ['Links', 'Glossary', 'How a custom agent runs', 'The five stages', 'Links']) {
    await nav.getByRole('button', { name }).click();
    await expect(nav.getByRole('button', { name })).toHaveAttribute('aria-current', 'true');
    expect(await shellState(page)).toEqual(before);
    await expect(page.getByTestId('agents-tab-list')).toBeInViewport();
  }
  await page.getByTestId('agents-tab-list').click();
  await expect(page.getByTestId('agents-tab-list')).toHaveAttribute('aria-selected', 'true');
});
