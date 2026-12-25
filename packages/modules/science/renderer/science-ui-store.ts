import { createPersistedStore } from '@midnite/studio-frame';
import type { StoreApi } from 'zustand';

export type ScienceSortBy = 'updated' | 'title' | 'discipline';

const VALID_SORT: ReadonlySet<string> = new Set<ScienceSortBy>(['updated', 'title', 'discipline']);

type PersistedV1 = { v: 1; lastNotebookId: string | null };

type Persisted = {
  v: 2;
  lastNotebookId: string | null;
  openNotebookIds: string[];
  pinnedIds: string[];
  sortBy: ScienceSortBy;
};

export type ScienceUiState = Persisted & {
  setLastNotebookId: (id: string | null) => void;
  openTab: (id: string) => void;
  closeTab: (id: string) => void;
  reorderTabs: (fromId: string, toId: string) => void;
  togglePin: (id: string) => void;
  setSortBy: (sortBy: ScienceSortBy) => void;
};

const DEFAULTS: Persisted = {
  v: 2,
  lastNotebookId: null,
  openNotebookIds: [],
  pinnedIds: [],
  sortBy: 'updated',
};

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function migrate(initial: Persisted | PersistedV1): Persisted {
  if (initial.v === 1) {
    const lastNotebookId = typeof initial.lastNotebookId === 'string' ? initial.lastNotebookId : null;
    return {
      v: 2,
      lastNotebookId,
      openNotebookIds: lastNotebookId !== null ? [lastNotebookId] : [],
      pinnedIds: [],
      sortBy: 'updated',
    };
  }
  if (initial.v === 2) {
    const lastNotebookId = typeof initial.lastNotebookId === 'string' ? initial.lastNotebookId : null;
    const openNotebookIds = uniqueStrings(initial.openNotebookIds);
    if (lastNotebookId !== null && !openNotebookIds.includes(lastNotebookId)) {
      openNotebookIds.push(lastNotebookId);
    }
    return {
      v: 2,
      lastNotebookId,
      openNotebookIds,
      pinnedIds: uniqueStrings(initial.pinnedIds),
      sortBy: VALID_SORT.has(initial.sortBy) ? initial.sortBy : 'updated',
    };
  }
  return DEFAULTS;
}

/**
 * What Science remembers across launches in this window's localStorage: the active notebook, open notebook tabs,
 * pinned notebooks, and sidebar sort order.
 * `createPersistedStore` has no `migrate`, so the version check and v1→v2 migration live in `state`.
 */
export function createScienceUiStore(storage?: Storage): StoreApi<ScienceUiState> {
  return createPersistedStore<ScienceUiState, Persisted>({
    key: 'midnite-science.ui',
    defaults: DEFAULTS,
    pick: ({ v, lastNotebookId, openNotebookIds, pinnedIds, sortBy }) => ({
      v,
      lastNotebookId,
      openNotebookIds,
      pinnedIds,
      sortBy,
    }),
    ...(storage ? { storage } : {}),
    state: (set, initial) => {
      const safe = migrate(initial as Persisted | PersistedV1);
      return {
        ...safe,
        setLastNotebookId: (lastNotebookId) =>
          set((s) => {
            if (lastNotebookId === null) return { lastNotebookId: null };
            const openNotebookIds = s.openNotebookIds.includes(lastNotebookId)
              ? s.openNotebookIds
              : [...s.openNotebookIds, lastNotebookId];
            return { lastNotebookId, openNotebookIds };
          }),
        openTab: (id) =>
          set((s) => ({
            lastNotebookId: id,
            openNotebookIds: s.openNotebookIds.includes(id) ? s.openNotebookIds : [...s.openNotebookIds, id],
          })),
        closeTab: (id) =>
          set((s) => {
            const idx = s.openNotebookIds.indexOf(id);
            if (idx === -1) return s;
            const openNotebookIds = s.openNotebookIds.filter((item) => item !== id);
            let lastNotebookId = s.lastNotebookId;
            if (s.lastNotebookId === id) {
              lastNotebookId = openNotebookIds[Math.min(idx, openNotebookIds.length - 1)] ?? null;
            }
            return { openNotebookIds, lastNotebookId };
          }),
        reorderTabs: (fromId, toId) =>
          set((s) => {
            if (fromId === toId) return s;
            const fromIdx = s.openNotebookIds.indexOf(fromId);
            const toIdx = s.openNotebookIds.indexOf(toId);
            if (fromIdx === -1 || toIdx === -1) return s;
            const openNotebookIds = [...s.openNotebookIds];
            const [moved] = openNotebookIds.splice(fromIdx, 1);
            openNotebookIds.splice(toIdx, 0, moved!);
            return { openNotebookIds };
          }),
        togglePin: (id) =>
          set((s) => ({
            pinnedIds: s.pinnedIds.includes(id) ? s.pinnedIds.filter((item) => item !== id) : [...s.pinnedIds, id],
          })),
        setSortBy: (sortBy) => set({ sortBy }),
      };
    },
  });
}

let shared: StoreApi<ScienceUiState> | null = null;
/** The app-wide store (lazy, so a test can build its own with `createScienceUiStore`). */
export function scienceUiStore(): StoreApi<ScienceUiState> {
  shared ??= createScienceUiStore();
  return shared;
}
