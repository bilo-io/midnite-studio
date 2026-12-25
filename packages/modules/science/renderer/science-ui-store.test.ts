import { describe, expect, it } from 'vitest';

import { createScienceUiStore } from './science-ui-store';

function memory(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('science ui store', () => {
  it('persists the last notebook id and opens a tab for it', () => {
    const storage = memory();
    createScienceUiStore(storage).getState().setLastNotebookId('nb-aaaaaaaaaaaa');
    expect(createScienceUiStore(storage).getState()).toMatchObject({
      v: 2,
      lastNotebookId: 'nb-aaaaaaaaaaaa',
      openNotebookIds: ['nb-aaaaaaaaaaaa'],
    });
  });

  it('migrates v1 blobs by seeding openNotebookIds from lastNotebookId', () => {
    const withLast = memory({ 'midnite-science.ui': JSON.stringify({ v: 1, lastNotebookId: 'nb-aaaaaaaaaaaa' }) });
    expect(createScienceUiStore(withLast).getState()).toMatchObject({
      v: 2,
      lastNotebookId: 'nb-aaaaaaaaaaaa',
      openNotebookIds: ['nb-aaaaaaaaaaaa'],
      pinnedIds: [],
      sortBy: 'updated',
    });

    const withNull = memory({ 'midnite-science.ui': JSON.stringify({ v: 1, lastNotebookId: null }) });
    expect(createScienceUiStore(withNull).getState()).toMatchObject({
      v: 2,
      lastNotebookId: null,
      openNotebookIds: [],
      pinnedIds: [],
      sortBy: 'updated',
    });
  });

  it('replaces a blob of an unknown version with the defaults', () => {
    const storage = memory({ 'midnite-science.ui': JSON.stringify({ v: 99, lastNotebookId: 'nb-aaaaaaaaaaaa' }) });
    expect(createScienceUiStore(storage).getState()).toMatchObject({
      v: 2,
      lastNotebookId: null,
      openNotebookIds: [],
      pinnedIds: [],
      sortBy: 'updated',
    });
  });

  it('opens, closes, and reorders notebook tabs', () => {
    const store = createScienceUiStore(memory());
    store.getState().openTab('nb-1');
    store.getState().openTab('nb-2');
    store.getState().openTab('nb-3');
    expect(store.getState().openNotebookIds).toEqual(['nb-1', 'nb-2', 'nb-3']);
    expect(store.getState().lastNotebookId).toBe('nb-3');

    store.getState().reorderTabs('nb-3', 'nb-1');
    expect(store.getState().openNotebookIds).toEqual(['nb-3', 'nb-1', 'nb-2']);

    store.getState().closeTab('nb-3');
    expect(store.getState().openNotebookIds).toEqual(['nb-1', 'nb-2']);
    expect(store.getState().lastNotebookId).toBe('nb-1');

    store.getState().closeTab('nb-2');
    expect(store.getState().openNotebookIds).toEqual(['nb-1']);
    expect(store.getState().lastNotebookId).toBe('nb-1');

    store.getState().closeTab('nb-1');
    expect(store.getState().openNotebookIds).toEqual([]);
    expect(store.getState().lastNotebookId).toBeNull();
  });

  it('toggles pinned notebooks and updates sort order', () => {
    const storage = memory();
    const store = createScienceUiStore(storage);
    store.getState().togglePin('nb-a');
    store.getState().togglePin('nb-b');
    store.getState().setSortBy('title');
    expect(store.getState().pinnedIds).toEqual(['nb-a', 'nb-b']);
    expect(store.getState().sortBy).toBe('title');

    store.getState().togglePin('nb-a');
    const reloaded = createScienceUiStore(storage);
    expect(reloaded.getState().pinnedIds).toEqual(['nb-b']);
    expect(reloaded.getState().sortBy).toBe('title');
  });
});
