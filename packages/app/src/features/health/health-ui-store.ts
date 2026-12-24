import { create } from 'zustand';

export type HealthTab = 'today' | 'biometrics' | 'nutrition' | 'workouts' | 'progress';

export const useHealthUi = create<{ tab: HealthTab; setTab: (tab: HealthTab) => void }>((set) => ({
  tab: 'today',
  setTab: (tab) => set({ tab }),
}));
