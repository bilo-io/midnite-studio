import type { SecurityFindingCategory, SecurityFindingSeverity, SecurityFindingStatus, VanguardTab } from '@midnite/studio-shared';
import { create } from 'zustand';

/** What the Findings tab should open on, when something outside it (an Overview widget) asked for it. */
export type FindingsSeed = {
  severity?: SecurityFindingSeverity;
  category?: SecurityFindingCategory;
  status?: SecurityFindingStatus;
  findingId?: string;
};

/**
 * Which tab the Vanguard view shows. A store, not component state, so a `midnite-studio://view?id=vanguard&tab=`
 * link (the launcher tile's three features) can land on a tab before the view has mounted.
 */
export type VanguardUiState = {
  tab: VanguardTab;
  /** Read by the Findings tab as it mounts. Any plain tab change clears it, so it never outlives its click. */
  findingsSeed: FindingsSeed | null;
  setTab: (tab: VanguardTab) => void;
  openFindings: (seed: FindingsSeed) => void;
};

export const useVanguardUi = create<VanguardUiState>((set) => ({
  tab: 'overview',
  findingsSeed: null,
  setTab: (tab) => set({ tab, findingsSeed: null }),
  openFindings: (seed) => set({ tab: 'findings', findingsSeed: seed }),
}));
