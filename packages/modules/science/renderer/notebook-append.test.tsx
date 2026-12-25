// vitest/jsdom: the append path over a fake `window.midniteStudio.science` whose `write` really replaces the file.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ScienceNotebook } from '@midnite/studio-shared';

import { appendToNotebook, openNotebook } from './notebook-append';
import { SciencePane } from './science-pane';
import { scienceUiStore } from './science-ui-store';

const NEWEST = 'nb-aaaaaaaaaaaa';
const OLDER = 'nb-bbbbbbbbbbbb';

const make = (id: string, title: string, updatedAt: string): ScienceNotebook => ({
  version: 2,
  id,
  title,
  discipline: 'physics',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt,
  cells: [{ kind: 'compute', id: 'c-aaaaaaaa', source: '1 + 1' }],
});

let disk: Map<string, ScienceNotebook>;
const write = vi.fn();
const list = vi.fn();

const table = { kind: 'table' as const, name: 'Run', columns: ['tick', 'prey'], rows: [[0, 40]] };
const kindsOnDisk = (id: string) => disk.get(id)!.cells.map((c) => c.kind);

beforeEach(() => {
  disk = new Map([
    [NEWEST, make(NEWEST, 'Newest', '2026-02-02T00:00:00.000Z')],
    [OLDER, make(OLDER, 'Older', '2026-01-02T00:00:00.000Z')],
  ]);
  write.mockReset().mockImplementation(async ({ notebook }: { notebook: ScienceNotebook }) => {
    disk.set(notebook.id, structuredClone(notebook));
    return { ok: true, value: { updatedAt: notebook.updatedAt } };
  });
  list.mockReset().mockImplementation(async () => ({
    ok: true,
    value: { notebooks: [...disk.values()].map((n) => ({ ...n, cellCount: n.cells.length })), quarantined: 0 },
  }));
  window.midniteStudio = {
    science: {
      list,
      write,
      read: vi.fn(async ({ id }: { id: string }) => {
        const notebook = disk.get(id);
        return notebook ? { ok: true, value: { notebook: structuredClone(notebook) } } : { ok: false, kind: 'error', message: 'Notebook not found' };
      }),
      create: vi.fn(async (req: { title: string; cells: ScienceNotebook['cells'] }) => {
        const notebook = { ...make('nb-cccccccccccc', req.title, '2026-03-03T00:00:00.000Z'), cells: req.cells };
        disk.set(notebook.id, notebook);
        return { ok: true, value: { notebook } };
      }),
    },
  } as unknown as typeof window.midniteStudio;
  scienceUiStore().setState({ lastNotebookId: null, openNotebookIds: [] });
});
afterEach(async () => {
  cleanup();
  // The editor's last flush settles before the next test registers its own.
  await act(async () => {});
  window.midniteStudio = undefined;
});

describe('appendToNotebook with the notebook open', () => {
  it('goes through the open draft: the cell shows, and the edit still waiting to autosave survives with it', async () => {
    scienceUiStore().getState().openTab(OLDER);
    render(<SciencePane view="notebooks" onView={() => undefined} />);
    const source = await screen.findByLabelText('Compute cell');
    fireEvent.change(source, { target: { value: '2 + 2' } });

    await act(async () => {
      expect(await appendToNotebook(table)).toEqual({ ok: true, value: { id: OLDER, title: 'Older' } });
    });
    expect(document.querySelectorAll('[data-cell-kind="table"]')).toHaveLength(1);
    expect(kindsOnDisk(OLDER)).toEqual(['compute', 'table']);
    expect(disk.get(OLDER)!.cells[0]).toMatchObject({ source: '2 + 2' });

    // The next autosave of the same draft must not drop the appended cell — what happened before.
    fireEvent.change(screen.getByLabelText('Compute cell'), { target: { value: '3 + 3' } });
    await waitFor(() => expect(disk.get(OLDER)!.cells[0]).toMatchObject({ source: '3 + 3' }), { timeout: 2000 });
    expect(kindsOnDisk(OLDER)).toEqual(['compute', 'table']);
    expect(kindsOnDisk(NEWEST)).toEqual(['compute']);
  });

  it('keeps the cell in the draft and says so when the save fails', async () => {
    scienceUiStore().getState().openTab(OLDER);
    render(<SciencePane view="notebooks" onView={() => undefined} />);
    await screen.findByLabelText('Compute cell');
    write.mockResolvedValue({ ok: false, kind: 'error', message: 'disk full' });
    await act(async () => {
      const res = await appendToNotebook(table);
      expect(res).toMatchObject({ ok: false, message: expect.stringContaining('disk full') });
    });
    expect(document.querySelectorAll('[data-cell-kind="table"]')).toHaveLength(1);
  });

  it('waits for a closing editor to finish its last save', async () => {
    scienceUiStore().getState().openTab(OLDER);
    const { unmount } = render(<SciencePane view="notebooks" onView={() => undefined} />);
    fireEvent.change(await screen.findByLabelText('Compute cell'), { target: { value: '9 * 9' } });
    unmount();
    await appendToNotebook(table);
    expect(disk.get(OLDER)!.cells[0]).toMatchObject({ source: '9 * 9' });
    expect(kindsOnDisk(OLDER)).toEqual(['compute', 'table']);
  });
});

describe('appendToNotebook with no editor open', () => {
  it('writes to the notebook last opened, not the first in the list', async () => {
    scienceUiStore().getState().openTab(OLDER);
    await appendToNotebook(table);
    expect(kindsOnDisk(OLDER)).toEqual(['compute', 'table']);
    expect(kindsOnDisk(NEWEST)).toEqual(['compute']);
  });

  it('falls back to the most recently edited notebook when the last one is gone', async () => {
    scienceUiStore().getState().openTab('nb-zzzzzzzzzzzz');
    expect(await appendToNotebook(table)).toEqual({ ok: true, value: { id: NEWEST, title: 'Newest' } });
    expect(scienceUiStore().getState().lastNotebookId).toBe(NEWEST);
  });

  it('starts a notebook when there is none, and it is the one shown', async () => {
    disk.clear();
    render(<SciencePane view="notebooks" onView={() => undefined} />);
    await screen.findByText('No notebooks yet');
    await act(async () => {
      expect(await appendToNotebook(table)).toMatchObject({ ok: true, value: { title: 'Simulator notes' } });
    });
    expect(await screen.findByDisplayValue('Simulator notes')).toBeTruthy();
  });

  it('keeps both of two appends made at once', async () => {
    await Promise.all([appendToNotebook(table), appendToNotebook({ ...table, name: 'Second' })]);
    expect(kindsOnDisk(NEWEST)).toEqual(['compute', 'table', 'table']);
  });

  it('reports a failed list, a full notebook and a cell that does not validate, and writes nothing', async () => {
    list.mockResolvedValueOnce({ ok: false, kind: 'error', message: 'no access' });
    expect(await appendToNotebook(table)).toMatchObject({ ok: false, message: 'no access' });

    expect(await appendToNotebook({ ...table, columns: [] })).toMatchObject({ ok: false });

    disk.get(NEWEST)!.cells = Array.from({ length: 500 }, () => ({ kind: 'markdown' as const, id: 'c-bbbbbbbb', source: '' }));
    expect(await appendToNotebook(table)).toMatchObject({ ok: false, message: expect.stringContaining('500 cells') });
    expect(write).not.toHaveBeenCalled();
  });

  it('answers with a failure, never a throw, when there is no bridge', async () => {
    window.midniteStudio = undefined;
    expect(await appendToNotebook(table)).toMatchObject({ ok: false });
  });
});

describe('openNotebook', () => {
  it('opens a notebook the list has not seen yet', async () => {
    render(<SciencePane view="notebooks" onView={() => undefined} />);
    await screen.findByText('Newest');
    const id = 'nb-dddddddddddd';
    disk.set(id, { ...disk.get(NEWEST)!, id, title: 'From a link' });
    await act(async () => {
      expect(await openNotebook(id)).toEqual({ ok: true, value: { title: 'From a link' } });
    });
    expect(await screen.findByDisplayValue('From a link')).toBeTruthy();
  });

  it('answers why when it is gone, and leaves the open notebook alone', async () => {
    scienceUiStore().getState().openTab(NEWEST);
    expect(await openNotebook('nb-zzzzzzzzzzzz')).toMatchObject({ ok: false });
    expect(scienceUiStore().getState().lastNotebookId).toBe(NEWEST);
  });
});
