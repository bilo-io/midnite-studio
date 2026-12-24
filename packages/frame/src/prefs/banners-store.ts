import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  appendDismissedBanner,
  BannersPrefsSchema,
  type BannersPrefs,
} from '@midnite/studio-shared';

import { registerSuitePrefsStore, suitePrefsStorage } from './suite-prefs-storage';

/**
 * Dismissed marketing banners (Phase 157 Theme D), on the suite-prefs file's
 * `banners` group (`banners.dismissed: string[]`, capped at 200 newest) so a
 * dismissal in one app hides that banner in every suite app.
 */
export type BannersState = {
  dismissed: string[];
  dismiss: (id: string) => void;
};

export const useBannersStore = create<BannersState>()(
  persist(
    (set) => ({
      dismissed: [],
      dismiss: (id) =>
        set((state) => ({
          dismissed: appendDismissedBanner(state.dismissed, id),
        })),
    }),
    {
      name: 'midnite.banners',
      version: 1,
      storage: suitePrefsStorage<BannersPrefs>('banners', 1),
      partialize: (state): BannersPrefs => ({ dismissed: state.dismissed }),
      merge: (persisted, current) => {
        const parsed = BannersPrefsSchema.safeParse(persisted ?? {});
        return { ...current, dismissed: parsed.success ? parsed.data.dismissed : current.dismissed };
      },
    },
  ),
);

registerSuitePrefsStore('banners', useBannersStore);

/** The list of dismissed banner ids. A hook. */
export function useDismissedBanners(): string[] {
  return useBannersStore((state) => state.dismissed);
}
