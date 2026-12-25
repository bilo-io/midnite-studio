// e2e-capability: getBoundingClientRect, pointer drag, canvas/WebGL
import { expect, test } from '@playwright/test';

import {
  installSuiteBridge,
  SUITE_APP_URLS,
  VANGUARD_EMPTY_ANSWERS,
} from '../test-support/suite-bridge';

/**
 * Real-browser WebGL verification for the 3D Hologram Arcball Globe & Global
 * Cyberattack Map tile. Pure arcball/geo/filter math and component wiring live
 * in Vitest (`packages/frame/src/globe`, `packages/features/vanguard/renderer/overview`);
 * this single spec exercises what only Chromium can prove: live WebGL hologram
 * rendering, pointer arcball drag mutating canvas pixels without hijacking the
 * Overview tab, 4D filter HUD, timeline day pinning, country breakdown drawer,
 * analyst notes, and expanded modal dismissal.
 */
test.use({ viewport: { width: 1400, height: 900 }, contextOptions: { reducedMotion: 'reduce' } });

const NOW_MS = Date.parse('2026-12-24T12:00:00Z');

const CYBER_FIXTURE = {
  ok: true,
  snapshot: {
    fetchedAt: NOW_MS,
    fromCache: false,
    stale: false,
    incidents: [
      {
        id: 'e2e-de-1',
        title: 'German energy utility mitigates LockBit ransomware',
        summary: 'Operations remained stable across northern grids.',
        countryIso2: 'DE',
        date: '2026-12-23',
        publishedAt: Date.parse('2026-12-23T11:00:00Z'),
        category: 'ransomware',
        threatGroup: 'LockBit',
        sourceId: 'ransomware-live',
        sourceName: 'Ransomware.live',
        url: 'https://www.ransomware.live/id/e2e-de-1',
      },
      {
        id: 'e2e-us-1',
        title: 'US municipal water agency discloses intrusion',
        countryIso2: 'US',
        date: '2026-12-24',
        publishedAt: Date.parse('2026-12-24T09:00:00Z'),
        category: 'apt',
        sourceId: 'cisa',
        sourceName: 'CISA',
        url: 'https://www.cisa.gov/advisory-e2e-1',
      },
      {
        id: 'e2e-gb-1',
        title: 'UK NCSC warns of healthcare supply-chain breach',
        countryIso2: 'GB',
        date: '2026-12-23',
        publishedAt: Date.parse('2026-12-23T15:00:00Z'),
        category: 'breach',
        sourceId: 'the-record',
        sourceName: 'The Record',
        url: 'https://therecord.media/uk-ncsc-e2e',
      },
      {
        id: 'e2e-jp-1',
        title: 'Japanese telecom blocks DDoS wave',
        countryIso2: 'JP',
        date: '2026-12-22',
        publishedAt: Date.parse('2026-12-22T08:00:00Z'),
        category: 'ddos',
        sourceId: 'gdelt',
        sourceName: 'GDELT',
        url: 'https://example.com/jp-ddos',
      },
      {
        id: 'e2e-br-1',
        title: 'Brazilian logistics firm hit by Akira extortion',
        countryIso2: 'BR',
        date: '2026-12-22',
        publishedAt: Date.parse('2026-12-22T18:00:00Z'),
        category: 'ransomware',
        threatGroup: 'Akira',
        sourceId: 'ransomware-live',
        sourceName: 'Ransomware.live',
        url: 'https://www.ransomware.live/id/e2e-br-1',
      },
      {
        id: 'e2e-ua-1',
        title: 'CERT-UA tracks Sandworm phishing campaign',
        countryIso2: 'UA',
        date: '2026-12-24',
        publishedAt: Date.parse('2026-12-24T06:00:00Z'),
        category: 'apt',
        sourceId: 'hacker-news',
        sourceName: 'The Hacker News',
        url: 'https://thehackernews.com/e2e-ua-1',
      },
    ],
    sources: [
      { id: 'ransomware-live', name: 'Ransomware.live', status: 'ok', fetchedAt: NOW_MS, itemCount: 2 },
      { id: 'gdelt', name: 'GDELT', status: 'ok', fetchedAt: NOW_MS, itemCount: 1 },
      { id: 'the-record', name: 'The Record', status: 'ok', fetchedAt: NOW_MS, itemCount: 1 },
      { id: 'hacker-news', name: 'The Hacker News', status: 'ok', fetchedAt: NOW_MS, itemCount: 1 },
      { id: 'bleeping-computer', name: 'BleepingComputer', status: 'ok', fetchedAt: NOW_MS, itemCount: 0 },
      { id: 'cisa', name: 'CISA', status: 'ok', fetchedAt: NOW_MS, itemCount: 1 },
    ],
  },
};

test('renders interactive WebGL hologram cyberattack globe with arcball drag, 4D filters, timeline pin, country drawer, and modal', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await installSuiteBridge(page, {
    answers: {
      ...VANGUARD_EMPTY_ANSWERS,
      'vanguard.cyberThreats.get': CYBER_FIXTURE,
      'vanguard.cyberThreats.refresh': CYBER_FIXTURE,
    },
  });

  await page.goto(SUITE_APP_URLS.vanguard);
  await expect(page.locator('.app-shell[data-app="vanguard"]')).toBeVisible();

  const canvas = page.getByTestId('hologram-globe-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  // Wait for non-blank canvas frame and verify arcball pointer drag changes rendered pixels.
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  const before = await canvas.screenshot();
  expect(before.byteLength).toBeGreaterThan(1000);

  const cx = box!.x + box!.width * 0.5;
  const cy = box!.y + box!.height * 0.5;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy - 50, { steps: 8 });
  await page.mouse.up();

  await expect
    .poll(async () => Buffer.compare(before, await canvas.screenshot()) !== 0)
    .toBe(true);

  // Dragging inside the globe must NEVER navigate away from Guardian Overview.
  await expect(page.getByTestId('guardian-overview')).toBeVisible();

  // 4D filter HUD: select Europe + NATO
  await page.getByTestId('globe-filter-button').click();
  await page.getByTestId('globe-filter-bloc-nato').click();
  await page.getByTestId('globe-filter-tab-continents').click();
  await page.getByTestId('globe-filter-continent-europe').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('globe-filter-count')).toHaveText('2');
  await expect(page.getByTestId('globe-active-chips')).toContainText('NATO');
  await expect(page.getByTestId('globe-active-chips')).toContainText('Europe');

  // Timeline day pinning: pin 2026-12-23
  await page.getByTestId('cyber-day-bar-2026-12-23').click();
  await expect(page.getByTestId('cyber-pinned-date')).toContainText('Pinned: Dec 23');

  // Search Germany -> opens breakdown drawer with sanitized incident & https link + custom note
  const search = page.getByTestId('globe-search-input');
  await search.click();
  await search.fill('Germany');
  await search.press('Enter');
  const drawer = page.getByTestId('cyber-country-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText('German energy utility mitigates LockBit ransomware');
  await expect(drawer.locator('a[href="https://www.ransomware.live/id/e2e-de-1"]')).toBeVisible();

  await page.getByTestId('cyber-add-note-button').click();
  await page.getByTestId('cyber-note-input').fill('Monitor northern grid IOCs');
  await page.getByTestId('cyber-note-save').click();
  await expect(page.getByTestId('cyber-user-note')).toContainText('Monitor northern grid IOCs');

  // Expand modal & verify Escape dismisses cleanly
  await page.getByTestId('cyber-globe-expand').click();
  await expect(page.getByTestId('globe-expanded-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('globe-expanded-modal')).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});
