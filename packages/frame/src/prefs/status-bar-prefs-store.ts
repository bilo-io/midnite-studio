import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  STATUS_BAR_ALWAYS_ON_RIGHT_IDS,
  defaultRightItemVisible,
  type StatusBarPrefs,
} from '@midnite/studio-shared';

import { registerSuitePrefsStore, suitePrefsStorage } from './suite-prefs-storage';

/**
 * Visibility preferences for right-side status bar (footer) items across every
 * suite app, persisted in the suite-prefs file's `statusBar` group.
 *
 * - MCP (`mcp-indicator`), Notifications (`notification-bell`), and the
 *   mini-FAB (`assistant-menu`) are always shown and ignore overrides.
 * - System monitor (`monitor`) is opt-out: ON by default.
 * - All other right-side segments are opt-in: OFF by default.
 */
export type StatusBarPrefsState = {
  rightItems: Record<string, boolean>;
  setRightItemVisible: (id: string, visible: boolean) => void;
  resetStatusBarPrefs: () => void;
};

/** Resolve whether a right-side status bar segment should render. */
export function isRightStatusSegmentVisible(
  id: string,
  rightItems: Record<string, boolean>,
): boolean {
  if ((STATUS_BAR_ALWAYS_ON_RIGHT_IDS as readonly string[]).includes(id)) return true;
  const saved = rightItems[id];
  if (typeof saved === 'boolean') return saved;
  return defaultRightItemVisible(id);
}

export const useStatusBarPrefsStore = create<StatusBarPrefsState>()(
  persist(
    (set) => ({
      rightItems: {},
      setRightItemVisible: (id, visible) => {
        if ((STATUS_BAR_ALWAYS_ON_RIGHT_IDS as readonly string[]).includes(id)) return;
        set((state) => ({
          rightItems: { ...state.rightItems, [id]: visible },
        }));
      },
      resetStatusBarPrefs: () => set({ rightItems: {} }),
    }),
    {
      name: 'midnite.status-bar-prefs',
      version: 1,
      storage: suitePrefsStorage<StatusBarPrefs>('statusBar', 1),
      partialize: (s): StatusBarPrefs => ({
        rightItems: s.rightItems,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<StatusBarPrefs>;
        return {
          ...current,
          rightItems:
            saved.rightItems && typeof saved.rightItems === 'object' && !Array.isArray(saved.rightItems)
              ? saved.rightItems
              : current.rightItems,
        };
      },
    },
  ),
);

registerSuitePrefsStore('statusBar', useStatusBarPrefsStore);
