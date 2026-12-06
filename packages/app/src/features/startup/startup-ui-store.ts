import { create } from 'zustand';

import { STARTUP_DEFAULT_TAB, type StartupTab } from '@midnite/studio-shared';

/**
 * Which tab Studio's Startup view shows. A store, not component state, so a `midnite-studio://view?id=startup&tab=`
 * link (the launcher's Startup tile and its features) can land on a tab before the view has mounted.
 */
export type StartupUiState = {
  tab: StartupTab;
  setTab: (tab: StartupTab) => void;
};

export const useStartupUi = create<StartupUiState>((set) => ({
  tab: STARTUP_DEFAULT_TAB,
  setTab: (tab) => set({ tab }),
}));
