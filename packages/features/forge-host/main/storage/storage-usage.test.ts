import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createStorageUsage, STORAGE_SAMPLE_EVERY_MS } from './storage-usage';

let dir = '';
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const HOUR = 3_600_000;

describe('storage usage samples (Phase 119 Theme J.5)', () => {
  it('has no growth until a sample is an hour old, then reports the change since the oldest of the week', async () => {
    dir = await mkdtemp(join(tmpdir(), 'storage-usage-'));
    const file = join(dir, 'storage-usage.json');
    let t = Date.parse('2026-12-01T00:00:00Z');
    const usage = createStorageUsage({ file, now: () => t });
    expect((await usage.observe({ mirrors: 100, forge: 50, lfs: null })).mirrors).toBeNull();
    t += 2 * HOUR; // too soon for a second sample, old enough to compare
    expect(await usage.observe({ mirrors: 160, forge: 40, lfs: 10 })).toMatchObject({ mirrors: 60, forge: -10, lfs: null, runner: null });
    expect(JSON.parse(await readFile(file, 'utf8')).samples).toHaveLength(1);
    t += STORAGE_SAMPLE_EVERY_MS;
    await usage.observe({ mirrors: 200 });
    expect(JSON.parse(await readFile(file, 'utf8')).samples).toHaveLength(2);
  });

  it('drops samples older than the week from the comparison', async () => {
    dir = await mkdtemp(join(tmpdir(), 'storage-usage-'));
    let t = Date.parse('2026-12-01T00:00:00Z');
    const usage = createStorageUsage({ file: join(dir, 'u.json'), now: () => t });
    await usage.observe({ mirrors: 100 });
    t += 8 * 24 * HOUR;
    expect((await usage.observe({ mirrors: 500 })).mirrors).toBeNull();
  });
});
