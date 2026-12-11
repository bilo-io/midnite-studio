import { create } from 'zustand';

export type GameDevDimension = '2d' | '3d';

export const useGameDevModeStore = create<{
  dimension: GameDevDimension;
  setDimension: (dimension: GameDevDimension) => void;
}>((set) => ({
  dimension: '2d',
  setDimension: (dimension) => set({ dimension }),
}));
