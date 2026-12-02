import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * The Prompt Lab's own renderer state (Phase 110 Theme D).
 *
 * - **Live values** — what a person typed into the variables panel for each template, so switching templates
 *   and back keeps them. Memory only: a value can be anything pasted, and nothing typed for a test run is
 *   written to disk unless it is saved as a set.
 * - **Variable sets** — named snapshots of those values, saved on purpose and persisted per template
 *   (`mstudio.prompts.lab`, the key the feature toggle's "Delete this feature's data" removes).
 *
 * Keyed by `draftKey` (scope, repo and template id), so two repositories' `review` templates keep apart.
 */

export interface VariableSet {
  name: string;
  values: Record<string, string>;
}

export const MAX_SETS_PER_TEMPLATE = 32;
const MAX_SET_NAME = 60;

interface LabState {
  values: Record<string, Record<string, string>>;
  sets: Record<string, VariableSet[]>;
  setValue: (key: string, name: string, value: string) => void;
  /** Drop one value, so the variable falls back to its default or its context token. */
  clearValue: (key: string, name: string) => void;
  replaceValues: (key: string, values: Record<string, string>) => void;
  /** Save the current values under `name`, replacing a set of that name. */
  saveSet: (key: string, name: string) => void;
  deleteSet: (key: string, name: string) => void;
  /** Move a template's values and sets to a new key (a rename on save). */
  rekey: (from: string, to: string) => void;
}

export const useLabStore = create<LabState>()(
  persist(
    (set, get) => ({
      values: {},
      sets: {},
      setValue: (key, name, value) => set((s) => ({ values: { ...s.values, [key]: { ...s.values[key], [name]: value } } })),
      clearValue: (key, name) =>
        set((s) => {
          const { [name]: _drop, ...rest } = s.values[key] ?? {};
          return { values: { ...s.values, [key]: rest } };
        }),
      replaceValues: (key, values) => set((s) => ({ values: { ...s.values, [key]: { ...values } } })),
      saveSet: (key, name) => {
        const trimmed = name.trim().slice(0, MAX_SET_NAME);
        if (!trimmed) return;
        const values = { ...get().values[key] };
        set((s) => {
          const others = (s.sets[key] ?? []).filter((x) => x.name !== trimmed);
          return { sets: { ...s.sets, [key]: [...others, { name: trimmed, values }].slice(-MAX_SETS_PER_TEMPLATE) } };
        });
      },
      deleteSet: (key, name) => set((s) => ({ sets: { ...s.sets, [key]: (s.sets[key] ?? []).filter((x) => x.name !== name) } })),
      rekey: (from, to) =>
        set((s) => {
          if (from === to) return s;
          const { [from]: values, ...restValues } = s.values;
          const { [from]: sets, ...restSets } = s.sets;
          return {
            values: values ? { ...restValues, [to]: values } : restValues,
            sets: sets ? { ...restSets, [to]: sets } : restSets,
          };
        }),
    }),
    {
      name: 'mstudio.prompts.lab',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      // Only the sets a person saved on purpose; live values stay in memory.
      partialize: (s) => ({ sets: s.sets }),
    },
  ),
);
