import { create } from 'zustand';

export type ScienceTab = 'notebooks' | 'templates';

export const useScienceUi = create<{ tab: ScienceTab; setTab: (tab: ScienceTab) => void }>((set) => ({
  tab: 'notebooks',
  setTab: (tab) => set({ tab }),
}));
