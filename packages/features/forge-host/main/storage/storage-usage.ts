import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { ensurePrivateDir, writePrivateFile } from '@midnite/studio-runtime';
import { STORAGE_CATEGORIES, type StorageCategory } from '@midnite/studio-shared';

/**
 * Growth per storage category (Phase 119 Theme J.5): a sample of each category's size, kept at most every six
 * hours for thirty days in `storage-usage.json` beside `mirrors.json` (as `drill.json` is). Growth is the change
 * since the oldest sample of the last seven days; null until there is a sample at least an hour old.
 */
export const STORAGE_SAMPLE_EVERY_MS = 6 * 3_600_000;
const KEEP_MS = 30 * 86_400_000;
const WINDOW_MS = 7 * 86_400_000;
const MIN_AGE_MS = 3_600_000;

type Sample = { at: string; bytes: Partial<Record<StorageCategory, number>> };

export function createStorageUsage(deps: { file: string; now?: () => number }) {
  const now = deps.now ?? Date.now;
  let cache: Sample[] | null = null;
  let writing: Promise<void> = Promise.resolve();

  async function read(): Promise<Sample[]> {
    if (cache) return cache;
    try {
      const parsed = JSON.parse(await readFile(deps.file, 'utf8')) as { samples?: Sample[] };
      cache = Array.isArray(parsed.samples) ? parsed.samples.filter((s) => typeof s?.at === 'string' && typeof s?.bytes === 'object') : [];
    } catch {
      cache = [];
    }
    return cache;
  }

  /** Records `current` when the newest sample is older than six hours; returns growth per category. */
  async function observe(current: Partial<Record<StorageCategory, number | null>>): Promise<Record<StorageCategory, number | null>> {
    const samples = await read();
    const t = now();
    const growth = {} as Record<StorageCategory, number | null>;
    const window = samples.filter((s) => {
      const age = t - Date.parse(s.at);
      return age <= WINDOW_MS && age >= MIN_AGE_MS;
    });
    const oldest = window[0];
    for (const category of STORAGE_CATEGORIES) {
      const before = oldest?.bytes[category];
      const after = current[category];
      growth[category] = before === undefined || after === null || after === undefined ? null : after - before;
    }
    const newest = samples[samples.length - 1];
    if (!newest || t - Date.parse(newest.at) >= STORAGE_SAMPLE_EVERY_MS) {
      const bytes: Sample['bytes'] = {};
      for (const category of STORAGE_CATEGORIES) {
        const value = current[category];
        if (typeof value === 'number') bytes[category] = value;
      }
      const next = [...samples.filter((s) => t - Date.parse(s.at) <= KEEP_MS), { at: new Date(t).toISOString(), bytes }];
      cache = next;
      writing = writing
        .then(async () => {
          await ensurePrivateDir(dirname(deps.file));
          await writePrivateFile(deps.file, `${JSON.stringify({ version: 1, samples: next }, null, 2)}\n`);
        })
        .catch(() => undefined);
      await writing;
    }
    return growth;
  }

  return { observe };
}
