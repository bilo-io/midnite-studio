import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { writePrivateFile } from '@midnite/studio-runtime';
import { ForgeHostSettingsSchema, type ForgeHostSettings } from '@midnite/studio-shared';

/**
 * `Settings ▸ Midnite Git` (Phase 119 Theme B), kept in main as `~/Midnite/Git/settings.json` (0600). It sits
 * beside the forge's data rather than in either app's userData because there is one forge per Mac: Studio and
 * Midnite Git read and write the same file, so the start mode cannot disagree between them.
 */

export const FORGEJO_SETTINGS_DEFAULTS: ForgeHostSettings = {
  // Nothing starts a container until the user asks: a first launch never pulls a few hundred MB unbidden.
  startMode: 'manual',
};

export const defaultForgejoSettingsFile = (home: string = homedir()): string => join(home, 'Midnite', 'Git', 'settings.json');

export type ForgejoSettingsStore = {
  load(): Promise<ForgeHostSettings>;
  save(settings: ForgeHostSettings): Promise<ForgeHostSettings>;
};

/** A missing or malformed file reads as the defaults (a field a later theme adds falls back the same way). */
export function forgejoSettingsStore(file: string): ForgejoSettingsStore {
  return {
    async load() {
      let raw: unknown;
      try {
        raw = JSON.parse(await readFile(file, 'utf8'));
      } catch {
        return { ...FORGEJO_SETTINGS_DEFAULTS };
      }
      const merged = ForgeHostSettingsSchema.safeParse({ ...FORGEJO_SETTINGS_DEFAULTS, ...(raw as object) });
      if (merged.success) return merged.data;
      // A bad egress entry (a hand edit, or a validator tightened since it was saved) drops the per-repo hosts, not
      // the whole file: falling back to the defaults would switch the runner sandbox off without a word.
      // The same for a bad host-runner entry (Theme L): it drops the trusted list (no host jobs), never the rest.
      // And for bad opt-in job hardening (Theme E item 1): it drops the hardening (off), never the sandbox switch.
      const droppable = ['runnerEgress', 'hostRunner', 'runnerHardening'] as const;
      const drops = [1, 2, 3, 4, 5, 6, 7].map((mask) => Object.fromEntries(droppable.filter((_, i) => mask & (1 << i)).map((k) => [k, undefined])));
      drops.sort((a, b) => Object.keys(a).length - Object.keys(b).length);
      for (const drop of drops) {
        const without = ForgeHostSettingsSchema.safeParse({ ...FORGEJO_SETTINGS_DEFAULTS, ...(raw as object), ...drop });
        if (without.success) return without.data;
      }
      return { ...FORGEJO_SETTINGS_DEFAULTS };
    },
    async save(settings) {
      const valid = ForgeHostSettingsSchema.parse(settings);
      await writePrivateFile(file, `${JSON.stringify(valid, null, 2)}\n`);
      return valid;
    },
  };
}
