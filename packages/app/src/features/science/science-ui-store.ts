import { create } from 'zustand';

export type ScienceSection = 'science' | 'simulator';
export type ScienceTab = 'notebooks' | 'templates' | 'reference';
export type SimulatorTab = 'sim-automata' | 'sim-worlds' | 'sim-agents';

export type ScienceStudioUiState = {
  section: ScienceSection;
  scienceView: ScienceTab;
  simView: SimulatorTab;
  /** Alias for `scienceView`, kept for existing rail/app callers. */
  tab: ScienceTab;
  setSection: (section: ScienceSection) => void;
  setScienceView: (view: ScienceTab) => void;
  setSimView: (view: SimulatorTab) => void;
  /** Switches to the Science section and selects `tab`. */
  setTab: (tab: ScienceTab) => void;
};

export const useScienceUi = create<ScienceStudioUiState>((set) => ({
  section: 'science',
  scienceView: 'notebooks',
  simView: 'sim-automata',
  tab: 'notebooks',
  setSection: (section) => set({ section }),
  setScienceView: (scienceView) => set({ scienceView, tab: scienceView }),
  setSimView: (simView) => set({ simView }),
  setTab: (tab) => set({ section: 'science', scienceView: tab, tab }),
}));
