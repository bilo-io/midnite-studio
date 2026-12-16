import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => tmpdir() },
  ipcMain: { handle: vi.fn() },
  shell: { openExternal: vi.fn() },
}));

import { SUITE_PREFS_FILE_NAME } from '@midnite/studio-shared/suite-prefs';

import { createLauncherBannersPrefs } from './banners';

describe('createLauncherBannersPrefs', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const d of dirs.splice(0)) {
      await rm(d, { recursive: true, force: true });
    }
  });

  it('persists dismissed banner ids into suite-prefs.json without clobbering other groups', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'launcher-banners-'));
    dirs.push(dir);
    await writeFile(join(dir, SUITE_PREFS_FILE_NAME), JSON.stringify({ version: 1, appearance: { theme: 'dark' } }), 'utf8');

    const prefs = createLauncherBannersPrefs(dir);
    expect(await prefs.dismissed()).toEqual([]);

    const next = await prefs.dismiss('spring-promo');
    expect(next).toEqual(['spring-promo']);

    const onDisk = JSON.parse(await readFile(join(dir, SUITE_PREFS_FILE_NAME), 'utf8')) as Record<string, unknown>;
    expect(onDisk.appearance).toEqual({ theme: 'dark' });
    expect(onDisk.banners).toEqual({ dismissed: ['spring-promo'] });
    prefs.close();
  });

  it('caps dismissed ids at 200 newest', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'launcher-banners-cap-'));
    dirs.push(dir);
    const initial = Array.from({ length: 200 }, (_, i) => `b-${i}`);
    await writeFile(join(dir, SUITE_PREFS_FILE_NAME), JSON.stringify({ version: 1, banners: { dismissed: initial } }), 'utf8');

    const prefs = createLauncherBannersPrefs(dir);
    const next = await prefs.dismiss('b-new');
    expect(next).toHaveLength(200);
    expect(next[0]).toBe('b-1');
    expect(next.at(-1)).toBe('b-new');
    prefs.close();
  });
});
