import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { LuCopy, LuLayoutTemplate, LuPin, LuPlus, LuSearch, LuTrash2, LuUpload, LuX, LuPencil } from 'react-icons/lu';
import { PiFlaskFill } from 'react-icons/pi';

import { bridge, noBridge, useFrameChrome } from '@midnite/studio-frame';
import { SCIENCE_DISCIPLINES, type ScienceDiscipline, type ScienceNotebook, type ScienceNotebookSummary, type ScienceSimulationCell } from '@midnite/studio-shared';

import { onNotebooksChanged } from '../notebook-append';
import { blankCell, freshCellIds } from '../notebook-draft';
import { relativeTime } from '../relative-time';
import { scienceUiStore, type ScienceSortBy } from '../science-ui-store';
import { NotebookEditor } from './notebook-editor';
import type { RenderSimulationCell } from './simulation-cell';

const LIST_KEY = ['science', 'list'] as const;

const SORT_OPTIONS: { value: ScienceSortBy; label: string }[] = [
  { value: 'updated', label: 'Recent' },
  { value: 'title', label: 'Title' },
  { value: 'discipline', label: 'Discipline' },
];

/** The notebook list on the left, the open-notebook tab bar and editor on the right (Phase 126 Theme C.1, Phase 158 Theme A). */
export function NotebooksView({
  onView,
  renderSimulationCell,
  onOpenSimulation,
}: {
  onView: (view: string) => void;
  renderSimulationCell?: RenderSimulationCell;
  onOpenSimulation?: (cell: ScienceSimulationCell) => void;
}) {
  const client = useQueryClient();
  const chrome = useFrameChrome();
  const { IconButton } = chrome;
  const dialogs = chrome.useDialogs();
  const ui = scienceUiStore();
  const lastId = useStore(ui, (s) => s.lastNotebookId);
  const openNotebookIds = useStore(ui, (s) => s.openNotebookIds);
  const pinnedIds = useStore(ui, (s) => s.pinnedIds);
  const sortBy = useStore(ui, (s) => s.sortBy);

  const [filter, setFilter] = useState<ScienceDiscipline | 'all'>('all');
  const [search, setSearch] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragTabId, setDragTabId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: LIST_KEY,
    queryFn: async () => (await bridge()?.science?.list()) ?? noBridge<{ notebooks: ScienceNotebookSummary[]; quarantined: number }>(),
  });
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: LIST_KEY }), [client]);
  useEffect(() => onNotebooksChanged(refresh), [refresh]);

  const result = list.data;
  const notebooks: ScienceNotebookSummary[] = useMemo(
    () => (result?.ok ? result.value.notebooks : []),
    [result],
  );
  const quarantined = result?.ok ? result.value.quarantined : 0;

  const byId = useMemo(() => new Map(notebooks.map((n) => [n.id, n])), [notebooks]);
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const disciplineCounts = useMemo(() => {
    const counts = new Map<ScienceDiscipline | 'all', number>();
    counts.set('all', notebooks.length);
    for (const d of SCIENCE_DISCIPLINES) counts.set(d, 0);
    for (const n of notebooks) counts.set(n.discipline, (counts.get(n.discipline) ?? 0) + 1);
    return counts;
  }, [notebooks]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = notebooks.filter((n) => {
      if (filter !== 'all' && n.discipline !== filter) return false;
      if (q !== '' && !n.title.toLowerCase().includes(q) && !n.discipline.toLowerCase().includes(q)) return false;
      return true;
    });
    const compare = (a: ScienceNotebookSummary, b: ScienceNotebookSummary): number => {
      const aPin = pinnedSet.has(a.id) ? 0 : 1;
      const bPin = pinnedSet.has(b.id) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'discipline') {
        const d = a.discipline.localeCompare(b.discipline);
        return d !== 0 ? d : a.title.localeCompare(b.title);
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    };
    return [...filtered].sort(compare);
  }, [notebooks, filter, search, pinnedSet, sortBy]);

  // A stored id that no longer lists falls back to none.
  const selectedId = lastId !== null && byId.has(lastId) ? lastId : null;
  const openTabs = useMemo(
    () => openNotebookIds.map((id) => byId.get(id)).filter((n): n is ScienceNotebookSummary => n !== undefined),
    [openNotebookIds, byId],
  );

  const open = useQuery({
    queryKey: ['science', 'notebook', selectedId],
    enabled: selectedId !== null,
    // Always the file on disk when a notebook is opened; the editor's own draft is the live copy.
    gcTime: 0,
    queryFn: async () => (await bridge()?.science?.read({ id: selectedId! })) ?? noBridge<{ notebook: ScienceNotebook }>(),
  });

  useEffect(() => {
    // A list still being refetched may predate a notebook that was just created and opened.
    if (!result?.ok || list.isFetching) return;
    if (lastId !== null && !byId.has(lastId)) ui.getState().setLastNotebookId(null);
  }, [lastId, result, list.isFetching, byId, ui]);

  const create = async () => {
    const res =
      (await bridge()?.science?.create({ title: 'Untitled notebook', discipline: 'general', cells: [blankCell('markdown')] })) ?? noBridge();
    if (res.ok) {
      // Listed first: an id the list does not know yet falls back to none.
      await refresh();
      ui.getState().openTab(res.value.notebook.id);
    }
  };

  /** Picks a Markdown, Jupyter or Midnyte notebook file and opens it as a new notebook. */
  const importFile = async () => {
    setImporting(true);
    setImportError(null);
    try {
      const picked = (await bridge()?.science?.importNotebook()) ?? noBridge<{ cancelled: true }>();
      if (!picked.ok) return setImportError(picked.kind === 'error' ? picked.message : 'Could not read the file.');
      if (!('text' in picked.value)) return;
      const { importNotebookText } = await import('../io/import-notebook');
      const parsed = importNotebookText(picked.value);
      if (!parsed.ok) return setImportError(parsed.message);
      const res = (await bridge()?.science?.create(parsed.notebook)) ?? noBridge<{ notebook: ScienceNotebook }>();
      if (!res.ok) return setImportError(res.kind === 'error' ? res.message : 'Could not save the notebook.');
      await refresh();
      ui.getState().openTab(res.value.notebook.id);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  const duplicate = async (n: ScienceNotebookSummary) => {
    const readRes = (await bridge()?.science?.read({ id: n.id })) ?? noBridge<{ notebook: ScienceNotebook }>();
    if (!readRes.ok) return;
    const source = readRes.value.notebook;
    const cells = freshCellIds(source.cells);
    const res =
      (await bridge()?.science?.create({
        title: `${source.title} (copy)`,
        discipline: source.discipline,
        cells,
      })) ?? noBridge();
    if (res.ok) {
      // Listed first: an id the list does not know yet falls back to none.
      await refresh();
      ui.getState().openTab(res.value.notebook.id);
    }
  };

  const remove = (n: ScienceNotebookSummary) =>
    dialogs.confirm({
      title: `Move '${n.title}' to the Trash?`,
      body: 'You can restore it from the Trash in Finder.',
      confirmLabel: 'Move to Trash',
      danger: true,
      blastRadius: { count: 1, sample: [] },
      blastRadiusKind: 'trash',
      onConfirm: () => {
        void (async () => {
          const res = (await bridge()?.science?.remove({ id: n.id })) ?? noBridge();
          if (res.ok) {
            ui.getState().closeTab(n.id);
            if (ui.getState().lastNotebookId === n.id) ui.getState().setLastNotebookId(null);
            void refresh();
          }
        })();
      },
    });

  const commitRename = async (n: ScienceNotebookSummary, title: string) => {
    setRenaming(null);
    const next = title.trim();
    if (next === '' || next === n.title) return;
    const res = (await bridge()?.science?.rename({ id: n.id, title: next })) ?? noBridge();
    if (res.ok) void refresh();
  };

  const empty = result?.ok === true && notebooks.length === 0;

  return (
    <div className="flex h-full min-h-0" data-testid="notebooks-view">
      <aside className="flex w-[280px] shrink-0 flex-col gap-2 border-r border-border bg-background p-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void create()}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
          >
            <LuPlus aria-hidden /> New notebook
          </button>
          <button
            type="button"
            title="Import a Markdown, Jupyter or Midnyte notebook file"
            disabled={importing}
            onClick={() => void importFile()}
            className="inline-flex items-center justify-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50"
          >
            <LuUpload aria-hidden /> Import
          </button>
        </div>
        {importError !== null ? (
          <div role="alert" className="flex items-start gap-2 rounded-md border border-red-500/40 p-2 text-xs">
            <span className="min-w-0 flex-1">Not imported — {importError}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setImportError(null)}>
              <LuX aria-hidden />
            </button>
          </div>
        ) : null}
        <div className="relative flex items-center">
          <LuSearch className="pointer-events-none absolute left-2 h-3.5 w-3.5 opacity-50" aria-hidden />
          <input
            type="search"
            aria-label="Search notebooks"
            placeholder="Search notebooks…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-md border border-border bg-background py-1 pl-7 pr-2 text-xs outline-none focus:border-ring"
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="science-sort" className="text-[11px] uppercase tracking-wider opacity-60">
            Sort
          </label>
          <select
            id="science-sort"
            aria-label="Sort notebooks"
            value={sortBy}
            onChange={(e) => ui.getState().setSortBy(e.target.value as ScienceSortBy)}
            className="rounded-md border border-border bg-background px-2 py-0.5 text-xs outline-none focus:border-ring"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Discipline filter">
          {(['all', ...SCIENCE_DISCIPLINES] as const).map((d) => {
            const count = disciplineCounts.get(d) ?? 0;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={filter === d}
                onClick={() => setFilter(d)}
                className={`inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs capitalize transition-colors ${
                  filter === d ? 'bg-muted font-medium' : 'hover:bg-muted/50'
                }`}
              >
                <span>{d === 'all' ? 'All' : d}</span>
                <span className="rounded-full bg-background/60 px-1 text-[10px] opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
        {result && !result.ok ? (
          <div role="alert" className="rounded-md border border-red-500/40 p-2 text-xs">
            {result.kind === 'error' ? result.message : 'Could not list notebooks.'}
            <button type="button" className="ml-2 underline" onClick={() => void list.refetch()}>
              Retry
            </button>
          </div>
        ) : null}
        {quarantined > 0 ? (
          <p className="text-xs opacity-60">{quarantined} notebook files could not be read and were set aside</p>
        ) : null}
        <ul className="min-h-0 flex-1 space-y-1 overflow-auto">
          {visible.map((n) => {
            const isPinned = pinnedSet.has(n.id);
            return (
              <li key={n.id} data-notebook-id={n.id} data-pinned={isPinned ? 'true' : 'false'}>
                {renaming === n.id ? (
                  <input
                    aria-label="Rename notebook"
                    autoFocus
                    defaultValue={n.title}
                    className="w-full rounded-md border border-border bg-background px-2 py-1 text-sm"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename(n, e.currentTarget.value);
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                    onBlur={() => setRenaming(null)}
                  />
                ) : (
                  <button
                    type="button"
                    aria-current={selectedId === n.id}
                    onClick={() => ui.getState().openTab(n.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      dialogs.openMenu?.({ clientX: e.clientX, clientY: e.clientY }, [
                        {
                          label: isPinned ? 'Unpin' : 'Pin',
                          icon: LuPin,
                          onSelect: () => ui.getState().togglePin(n.id),
                        },
                        {
                          label: 'Duplicate',
                          icon: LuCopy,
                          onSelect: () => void duplicate(n),
                        },
                        {
                          label: 'Rename',
                          icon: LuPencil,
                          onSelect: () => setRenaming(n.id),
                        },
                        { type: 'separator' },
                        {
                          label: 'Delete',
                          icon: LuTrash2,
                          danger: true,
                          onSelect: () => remove(n),
                        },
                      ]);
                    }}
                    className={`flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted ${
                      selectedId === n.id ? 'bg-muted' : ''
                    }`}
                  >
                    <span className="flex w-full items-center gap-1.5">
                      {isPinned ? <LuPin className="h-3 w-3 shrink-0 opacity-70" aria-label="Pinned" /> : null}
                      <span className="min-w-0 flex-1 truncate font-medium">{n.title}</span>
                    </span>
                    <span className="text-xs opacity-60">
                      <span className="capitalize">{n.discipline}</span> · {relativeTime(n.updatedAt)}
                    </span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {openTabs.length > 0 ? (
          <div
            role="tablist"
            aria-label="Open notebooks"
            data-testid="notebook-tab-bar"
            className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-muted/30 px-2 py-1"
          >
            {openTabs.map((tab) => {
              const active = tab.id === selectedId;
              return (
                <div
                  key={tab.id}
                  draggable
                  onDragStart={() => setDragTabId(tab.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragTabId && dragTabId !== tab.id) ui.getState().reorderTabs(dragTabId, tab.id);
                    setDragTabId(null);
                  }}
                  onDragEnd={() => setDragTabId(null)}
                  className={`flex max-w-[200px] shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors ${
                    active ? 'border-border bg-background font-medium shadow-sm' : 'border-transparent hover:bg-muted'
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => ui.getState().openTab(tab.id)}
                    className="min-w-0 flex-1 truncate text-left"
                  >
                    {tab.title}
                  </button>
                  <IconButton
                    icon={LuX}
                    label={`Close ${tab.title}`}
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      ui.getState().closeTab(tab.id);
                    }}
                  />
                </div>
              );
            })}
            <IconButton icon={LuPlus} label="New notebook tab" size="sm" onClick={() => void create()} />
          </div>
        ) : null}
        <div className="min-h-0 flex-1">
          {selectedId !== null && open.data?.ok ? (
            <NotebookEditor
              key={selectedId}
              notebook={open.data.value.notebook}
              onSaved={() => void refresh()}
              onView={onView}
              renderSimulationCell={renderSimulationCell}
              onOpenSimulation={onOpenSimulation}
            />
          ) : selectedId !== null && open.data && !open.data.ok ? (
            <p role="alert" className="p-6 text-sm">
              {open.data.kind === 'error' ? open.data.message : 'Could not open the notebook.'}
            </p>
          ) : empty ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center" data-testid="notebooks-empty">
              <PiFlaskFill size={48} className="text-[#06b6d4]" aria-hidden />
              <h2 className="text-lg font-semibold">No notebooks yet</h2>
              <p className="text-sm opacity-70">Start from a template or a blank page.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void create()}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
                >
                  <LuPlus aria-hidden /> New notebook
                </button>
                <button
                  type="button"
                  onClick={() => onView('templates')}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
                >
                  <LuLayoutTemplate aria-hidden /> Browse templates
                </button>
              </div>
            </div>
          ) : (
            <p className="p-6 text-sm opacity-60">Select a notebook</p>
          )}
        </div>
      </section>
    </div>
  );
}
