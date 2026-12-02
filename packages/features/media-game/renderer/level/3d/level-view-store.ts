import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { DEFAULT_LEVEL_SNAP, sanitiseSnap, type LevelSnap } from '../level-snap';
import { DEFAULT_OPTIMISATION, presetFor, type OptimisationStep } from './optimisation';

export type LevelViewMode = 'plan' | '3d';
/** Where the group gizmo sits (Unity's Pivot / Center) and how it is oriented (Local / World). */
export type GizmoPivot = 'pivot' | 'centre';
export type GizmoSpace = 'local' | 'world';
/** The View menu's overlays (Phase 140 Themes F and G): the same three switches drive the editor and the running game. */
export type LevelOverlays = { colliders: boolean; triggers: boolean; nav: boolean; spawners: boolean };
export const DEFAULT_OVERLAYS: LevelOverlays = { colliders: false, triggers: false, nav: false, spawners: true };

/** Anything that is not exactly `true` is off (spawners, on by default, only `false` turns off), so a hand-edited payload never turns an overlay on. */
export function sanitiseOverlays(value: unknown): LevelOverlays {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof LevelOverlays, unknown>>;
  return { colliders: v.colliders === true, triggers: v.triggers === true, nav: v.nav === true, spawners: v.spawners !== false };
}

type State = {
  /** Floorplan or 3D, per game (Phase 136 Theme E). A game nobody switched opens on Floorplan. */
  modeByGame: Record<string, LevelViewMode>;
  /** The Optimisation slider (Theme G), one setting for every game: it is about this machine, not the level. */
  optimisation: OptimisationStep;
  /** The FPS / draw-call / visible-object readout. */
  stats: boolean;
  /** Snap settings (Phase 137 Theme F), shared by the Floorplan and the 3D gizmo. */
  snap: LevelSnap;
  /** Phase 137 Theme D: the group gizmo's pivot and orientation. */
  pivot: GizmoPivot;
  space: GizmoSpace;
  overlays: LevelOverlays;
  /** Phase 141 Theme D: a drag keeps an elevated object's height above the terrain. Off by default. */
  conform: boolean;
  setConform: (on: boolean) => void;
  /** Phase 141 Theme E: the Floorplan's hillshade under the grid. On by default. */
  hillshade: boolean;
  setHillshade: (on: boolean) => void;
  /** Phase 144 Theme C: light the 3D view from the level's environment (sky, sun, fog colour). Off is the neutral editing light. */
  lit: boolean;
  setLit: (on: boolean) => void;
  /** Phase 144 Theme E: the sun's shadows in the 3D view; the Optimisation preset can still turn them off. */
  shadows: boolean;
  setShadows: (on: boolean) => void;
  /** Phase 142 Theme D: draw every link between objects (the selection's bold). Off draws only the selection's. On by default. */
  links: boolean;
  setLinks: (on: boolean) => void;
  /** Phase 145 Theme E: the corner minimap over the plan. Off by default, so the canvas looks as it always did. */
  minimap: boolean;
  setMinimap: (on: boolean) => void;
  setSnap: (snap: Partial<LevelSnap>) => void;
  setPivot: (pivot: GizmoPivot) => void;
  setSpace: (space: GizmoSpace) => void;
  setOverlay: (key: keyof LevelOverlays, on: boolean) => void;
  setMode: (gameId: string, mode: LevelViewMode) => void;
  setOptimisation: (step: number) => void;
  toggleStats: () => void;
};

/** Persisted in the renderer (`midnite-studio.level-view`, listed in the Media toggle's data). Main never reads it. */
export const useLevelViewStore = create<State>()(
  persist(
    (set) => ({
      modeByGame: {},
      optimisation: DEFAULT_OPTIMISATION,
      stats: false,
      snap: DEFAULT_LEVEL_SNAP,
      pivot: 'pivot',
      space: 'world',
      overlays: DEFAULT_OVERLAYS,
      conform: false,
      setConform: (conform) => set({ conform }),
      hillshade: true,
      setHillshade: (hillshade) => set({ hillshade }),
      lit: true,
      setLit: (lit) => set({ lit }),
      shadows: true,
      setShadows: (shadows) => set({ shadows }),
      links: true,
      setLinks: (links) => set({ links }),
      minimap: false,
      setMinimap: (minimap) => set({ minimap }),
      setSnap: (snap) => set((s) => ({ snap: sanitiseSnap({ ...s.snap, ...snap }) })),
      setPivot: (pivot) => set({ pivot }),
      setSpace: (space) => set({ space }),
      setOverlay: (key, on) => set((s) => ({ overlays: { ...s.overlays, [key]: on } })),
      setMode: (gameId, mode) => set((s) => ({ modeByGame: { ...s.modeByGame, [gameId]: mode } })),
      setOptimisation: (step) => set({ optimisation: presetFor(step).step }),
      toggleStats: () => set((s) => ({ stats: !s.stats })),
    }),
    {
      name: 'midnite-studio.level-view',
      version: 1,
      partialize: (s) => ({ modeByGame: s.modeByGame, optimisation: s.optimisation, stats: s.stats, snap: s.snap, pivot: s.pivot, space: s.space, overlays: s.overlays, conform: s.conform, hillshade: s.hillshade, lit: s.lit, shadows: s.shadows, links: s.links, minimap: s.minimap }),
      // A hand-edited or older payload never breaks the editor: anything unexpected falls back to the default.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>;
        const modes: Record<string, LevelViewMode> = {};
        if (p.modeByGame && typeof p.modeByGame === 'object') {
          for (const [id, mode] of Object.entries(p.modeByGame)) if (mode === 'plan' || mode === '3d') modes[id] = mode;
        }
        return { ...current, modeByGame: modes, optimisation: presetFor(typeof p.optimisation === 'number' ? p.optimisation : DEFAULT_OPTIMISATION).step, stats: p.stats === true, snap: sanitiseSnap(p.snap), pivot: p.pivot === 'centre' ? 'centre' : 'pivot', space: p.space === 'local' ? 'local' : 'world', overlays: sanitiseOverlays(p.overlays), conform: p.conform === true, hillshade: p.hillshade !== false, lit: p.lit !== false, shadows: p.shadows !== false, links: p.links !== false, minimap: p.minimap === true };
      },
    },
  ),
);

export const levelViewMode = (state: Pick<State, 'modeByGame'>, gameId: string): LevelViewMode => state.modeByGame[gameId] ?? 'plan';
