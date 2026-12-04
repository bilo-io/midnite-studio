import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { VISITED_ORIGINS_FILE } from '@midnite/studio-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@midnite/studio-feature-browser/main', () => ({ hasBrowserTab: (id: string) => id === 'open-tab' }));

import {
  clearVisitedOrigins,
  readVisitedOrigins,
  recordBrowserVisit,
  startVisitedOrigins,
  stopVisitedOrigins,
  visitedOriginsEnabled,
} from './browser-visited-origins';
import { applySettingsSync, resetSettingsMirrorForTests } from './settings-mirror';

const BASE = { autoFetchEnabled: false, autoFetchIntervalMs: 60_000 };
let dir: string;
const file = () => join(dir, VISITED_ORIGINS_FILE);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'studio-visited-'));
  resetSettingsMirrorForTests();
  startVisitedOrigins({ userData: dir });
});
afterEach(async () => {
  await stopVisitedOrigins();
  rmSync(dir, { recursive: true, force: true });
});

describe('browser visited origins (Phase 122 Theme E)', () => {
  it('is off, and records nothing, before settings sync and while the switch is off', async () => {
    expect(visitedOriginsEnabled()).toBe(false);
    recordBrowserVisit({ url: 'https://a.example/x', tabId: 'open-tab' });
    applySettingsSync({ ...BASE, browserVisitedOrigins: false });
    recordBrowserVisit({ url: 'https://b.example/y', tabId: 'open-tab' });
    await stopVisitedOrigins();
    expect(readVisitedOrigins(0)).toEqual([]);
    expect(existsSync(file())).toBe(false);
  });

  it('records origins while on, with the tab only while it is open', async () => {
    applySettingsSync({ ...BASE, browserVisitedOrigins: true });
    recordBrowserVisit({ url: 'https://a.example/path?q=1', tabId: 'open-tab' });
    recordBrowserVisit({ url: 'https://b.example/', tabId: 'closed-tab' });
    const read = readVisitedOrigins(0);
    expect(read.map((v) => [v.origin, v.tabId])).toEqual([
      ['https://b.example', undefined],
      ['https://a.example', 'open-tab'],
    ]);
    await stopVisitedOrigins();
    expect(existsSync(file())).toBe(true);
  });

  it('deletes what was kept when the switch goes off, and on Clear', async () => {
    applySettingsSync({ ...BASE, browserVisitedOrigins: true });
    recordBrowserVisit({ url: 'https://a.example/' });
    await stopVisitedOrigins();
    startVisitedOrigins({ userData: dir });
    applySettingsSync({ ...BASE, browserVisitedOrigins: false });
    await stopVisitedOrigins();
    expect(existsSync(file())).toBe(false);

    startVisitedOrigins({ userData: dir });
    applySettingsSync({ ...BASE, browserVisitedOrigins: true });
    recordBrowserVisit({ url: 'https://c.example/' });
    await expect(clearVisitedOrigins()).resolves.toEqual({ ok: true });
    expect(readVisitedOrigins(0)).toEqual([]);
    expect(existsSync(file())).toBe(false);
  });
});
