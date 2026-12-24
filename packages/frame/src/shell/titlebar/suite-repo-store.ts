import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type SuiteRepoState = {
  selectedRepoId: string | null;
  setSelectedRepoId: (id: string | null) => void;
};

/**
 * Shared selected-repository state for suite apps' titlebar repo switcher and dashboard widgets.
 */
export const useSuiteRepoStore = create<SuiteRepoState>()(
  persist(
    (set) => ({
      selectedRepoId: null,
      setSelectedRepoId: (selectedRepoId) => set({ selectedRepoId }),
    }),
    { name: 'midnite-suite.selected-repo' },
  ),
);
