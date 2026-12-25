import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { LuArrowDown, LuArrowUp, LuCopy, LuDownload, LuPlus, LuTrash2, LuVariable } from 'react-icons/lu';

import { bridge, noBridge, useFrameChrome } from '@midnite/studio-frame';
import type { ScienceCell, ScienceExportFormat, ScienceNotebook, ScienceSimulationCell, ScienceTableCell } from '@midnite/studio-shared';

import type { PlotSamples } from '../plot/sample';
import { trackOpenDraft } from '../notebook-append';
import { blankCell, createNotebookDraft, duplicateCell, moveCell, type CellKind } from '../notebook-draft';
import { useCompute } from '../compute/compute-worker-factory';
import { ComputeResult } from './compute-cell';
import { MoleculeCellView } from './molecule-cell';
import { PlotCellView } from './plot-cell';
import { MarkdownCell } from './markdown-cell';
import { SimulationCellView, type RenderSimulationCell } from './simulation-cell';
import { TableCellView } from './table-cell';
import { VariablesInspector } from './variables-inspector';

const KINDS: { kind: CellKind; label: string }[] = [
  { kind: 'markdown', label: 'Text' },
  { kind: 'compute', label: 'Compute' },
  { kind: 'plot', label: 'Plot' },
  { kind: 'table', label: 'Table' },
  { kind: 'molecule', label: 'Molecule' },
  { kind: 'simulation', label: 'Simulation' },
];

const EXPORTS: { format: ScienceExportFormat; label: string }[] = [
  { format: 'md', label: 'Markdown (.md)' },
  { format: 'html', label: 'Web page (.html)' },
  { format: 'json', label: 'Midnyte notebook (.json)' },
];

const VIEW_SHORTCUTS: Record<string, string> = {
  '1': 'notebooks',
  '2': 'templates',
  '3': 'reference',
};

type Props = {
  notebook: ScienceNotebook;
  /** A write or rename landed: the list refreshes. */
  onSaved: () => void;
  /** Optional view switcher so Cmd/Ctrl+1..3 can jump between Science sub-views. */
  onView?: (view: string) => void;
  /** Host-injected renderer for `simulation` cells (keeps Science decoupled from Simulator). */
  renderSimulationCell?: RenderSimulationCell;
  /** Called when a user clicks "Open in Simulator" on a simulation cell. */
  onOpenSimulation?: (cell: ScienceSimulationCell) => void;
};

/**
 * One notebook's editor (Phase 126 Theme C.2, Phase 158 Theme A): title, cells with a hover toolbar using
 * `useFrameChrome().IconButton`, an Add cell menu, scoped keyboard shortcuts, and an autosaving draft. Keyed by
 * notebook id by its parent, so switching notebooks remounts it and the old draft flushes on unmount.
 */
export function NotebookEditor({ notebook, onSaved, onView, renderSimulationCell, onOpenSimulation }: Props) {
  const { IconButton, useDialogs } = useFrameChrome();
  const dialogs = useDialogs();
  const draft = useMemo(
    () =>
      createNotebookDraft({
        notebook,
        write: async (nb) => (await bridge()?.science?.write({ notebook: nb })) ?? noBridge(),
        onSaved,
      }),
    // A draft lives for one notebook id; the parent remounts this component for another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notebook.id],
  );
  // Registered so a cell added from outside (Simulator's "Embed in notebook") lands in this draft; released with a flush.
  useEffect(() => trackOpenDraft(notebook.id, draft), [notebook.id, draft]);

  const state = useStore(draft);
  const cells = state.notebook.cells;
  const tableCells = useMemo(
    () => cells.filter((c): c is ScienceTableCell => c.kind === 'table'),
    [cells],
  );
  const compute = useCompute(cells);
  const [title, setTitle] = useState(state.notebook.title);
  const [adding, setAdding] = useState(false);
  const [activeCellId, setActiveCellId] = useState<string | null>(cells[0]?.id ?? null);
  const [activeSimulationCellId, setActiveSimulationCellId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [exported, setExported] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const cellRefs = useRef(new Map<string, HTMLElement>());

  const insertSymbolIntoActiveCell = (symbol: string) => {
    const active = activeCellId !== null ? cells.find((c) => c.id === activeCellId) : undefined;
    const target =
      active?.kind === 'compute'
        ? active
        : [...cells].reverse().find((c) => c.kind === 'compute');
    if (target) {
      const sep = target.source !== '' && !/[\s(+\-*/^,=[{]$/.test(target.source) ? ' ' : '';
      const nextSource = `${target.source}${sep}${symbol}`;
      setCell(target.id, { ...target, source: nextSource });
      setActiveCellId(target.id);
      const section = cellRefs.current.get(target.id);
      section?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
      return;
    }
    const created = { ...blankCell('compute'), source: symbol };
    draft.setCells((cs) => [...cs, created]);
    setActiveCellId(created.id);
  };

  const focusCell = (cellId: string | undefined) => {
    if (!cellId) return;
    setActiveCellId(cellId);
    const section = cellRefs.current.get(cellId);
    if (!section) return;
    const focusable = section.querySelector<HTMLElement>('textarea, input, button, [tabindex="0"]');
    if (focusable) focusable.focus();
    else section.focus();
  };

  const focusNextCell = (fromIndex: number) => {
    const next = cells[fromIndex + 1];
    if (next) focusCell(next.id);
  };

  const commitTitle = async () => {
    const next = title.trim();
    if (next === '' || next === state.notebook.title) {
      setTitle(state.notebook.title);
      return;
    }
    await draft.flush();
    const res = (await bridge()?.science?.rename({ id: notebook.id, title: next })) ?? noBridge();
    if (res.ok) {
      draft.setSavedTitle(next);
      onSaved();
    }
  };

  /** Writes what is on screen, answers included, to a file the user picks, and says how it went. */
  const exportAs = async (format: ScienceExportFormat) => {
    setExporting(true);
    setExported(null);
    try {
      // The exporters bring a server-side React renderer with them: loaded only when one is used.
      const { exportNotebookText } = await import('../io/export-notebook');
      const { notebook: current } = draft.getState();
      const content = exportNotebookText(format, current, compute);
      const res = (await bridge()?.science?.exportNotebook({ format, content, suggestedName: current.title })) ?? noBridge<{ name: string } | { cancelled: true }>();
      if (!res.ok) setExported({ ok: false, text: `Not exported — ${res.kind === 'error' ? res.message : 'the file could not be written'}` });
      else if ('name' in res.value) setExported({ ok: true, text: `Exported to ${res.value.name}` });
    } catch (e) {
      setExported({ ok: false, text: `Not exported — ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setExporting(false);
    }
  };

  const setCell = (id: string, next: ScienceCell) => draft.setCells((cs) => cs.map((c) => (c.id === id ? next : c)));

  const activeIndex = activeCellId !== null ? cells.findIndex((c) => c.id === activeCellId) : -1;

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && !e.altKey && e.key in VIEW_SHORTCUTS && onView) {
      e.preventDefault();
      onView(VIEW_SHORTCUTS[e.key]!);
      return;
    }
    if (activeIndex < 0) return;

    if (e.altKey && !mod && e.key === 'ArrowUp') {
      if (activeIndex > 0) {
        e.preventDefault();
        draft.setCells((cs) => moveCell(cs, activeIndex, -1));
      }
      return;
    }
    if (e.altKey && !mod && e.key === 'ArrowDown') {
      if (activeIndex < cells.length - 1) {
        e.preventDefault();
        draft.setCells((cs) => moveCell(cs, activeIndex, 1));
      }
      return;
    }
    if (mod && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
      e.preventDefault();
      draft.setCells((cs) => duplicateCell(cs, activeIndex));
      return;
    }
    if (mod && !e.shiftKey && e.key === 'Enter') {
      e.preventDefault();
      focusNextCell(activeIndex);
    }
  };

  return (
    <div
      className="flex h-full min-w-0 flex-col bg-background"
      data-testid="notebook-editor"
      onKeyDown={handleEditorKeyDown}
    >
      <header className="flex items-center gap-3 border-b border-border px-4 py-2">
        <input
          aria-label="Notebook title"
          className="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void commitTitle()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        {state.error !== null ? (
          <span role="alert" className="text-xs text-red-400">
            Not saved — {state.error}
          </span>
        ) : state.dirty ? (
          <span className="text-xs opacity-60">Saving…</span>
        ) : null}
        {exported !== null ? (
          <span role={exported.ok ? 'status' : 'alert'} className={`min-w-0 truncate text-xs ${exported.ok ? 'opacity-70' : 'text-red-400'}`} title={exported.text}>
            {exported.text}
          </span>
        ) : null}
        <button
          type="button"
          aria-haspopup="menu"
          disabled={exporting}
          onClick={(e) => {
            const { left, bottom } = e.currentTarget.getBoundingClientRect();
            dialogs.openMenu?.(
              { clientX: left, clientY: bottom + 4 },
              EXPORTS.map(({ format, label }) => ({ label, onSelect: () => void exportAs(format) })),
            );
          }}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs transition-colors hover:bg-muted disabled:opacity-50"
        >
          <LuDownload className="h-3.5 w-3.5" aria-hidden />
          <span>{exporting ? 'Exporting…' : 'Export'}</span>
        </button>
        <button
          type="button"
          aria-pressed={inspectorOpen}
          aria-label="Toggle variables inspector"
          onClick={() => setInspectorOpen((v) => !v)}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors ${
            inspectorOpen ? 'border-[#06b6d4]/60 bg-muted font-medium' : 'border-border hover:bg-muted'
          }`}
        >
          <LuVariable className="h-3.5 w-3.5 text-[#06b6d4]" aria-hidden />
          <span>Variables</span>
          {compute.variables.length > 0 ? (
            <span className="rounded-full bg-background/80 px-1.5 text-[10px] opacity-80">{compute.variables.length}</span>
          ) : null}
        </button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="flex-1 space-y-3 overflow-auto px-4 pb-4 pt-9">
        {cells.map((cell, index) => {
          const isActive = activeCellId === cell.id;
          return (
            <section
              key={cell.id}
              ref={(el) => {
                if (el) cellRefs.current.set(cell.id, el);
                else cellRefs.current.delete(cell.id);
              }}
              tabIndex={-1}
              data-cell-id={cell.id}
              data-cell-kind={cell.kind}
              data-active={isActive ? 'true' : 'false'}
              onFocusCapture={() => setActiveCellId(cell.id)}
              onMouseDown={() => setActiveCellId(cell.id)}
              className={`group relative rounded-md border p-1 transition-colors ${
                isActive ? 'border-border/80 bg-muted/20' : 'border-transparent hover:border-border'
              }`}
            >
              {/* Above the cell, not over it: a cell keeps its own buttons in that corner. */}
              <div className="absolute bottom-full right-1 z-10 hidden items-center gap-0.5 rounded-md border border-border bg-background/95 p-0.5 shadow-sm group-hover:flex group-focus-within:flex">
                <IconButton
                  icon={LuArrowUp}
                  label="Move cell up"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => draft.setCells((cs) => moveCell(cs, index, -1))}
                />
                <IconButton
                  icon={LuArrowDown}
                  label="Move cell down"
                  size="sm"
                  disabled={index === cells.length - 1}
                  onClick={() => draft.setCells((cs) => moveCell(cs, index, 1))}
                />
                <IconButton
                  icon={LuCopy}
                  label="Duplicate cell"
                  size="sm"
                  onClick={() => draft.setCells((cs) => duplicateCell(cs, index))}
                />
                <IconButton
                  icon={LuTrash2}
                  label="Delete cell"
                  size="sm"
                  tone="danger"
                  onClick={() => {
                    if (activeSimulationCellId === cell.id) setActiveSimulationCellId(null);
                    draft.setCells((cs) => cs.filter((c) => c.id !== cell.id));
                  }}
                />
              </div>
              <CellBody
                cell={cell}
                samples={compute.samples[cell.id]}
                simulationActive={activeSimulationCellId === cell.id}
                onActivateSimulation={() => setActiveSimulationCellId(cell.id)}
                onDeactivateSimulation={() => setActiveSimulationCellId((cur) => (cur === cell.id ? null : cur))}
                onOpenSimulation={onOpenSimulation}
                renderSimulationCell={renderSimulationCell}
                tableCells={tableCells}
                onChange={(next) => setCell(cell.id, next)}
                onCommit={() => focusNextCell(index)}
              />
              {cell.kind === 'compute' ? <ComputeResult result={compute.results[cell.id]} pending={compute.pending} /> : null}
            </section>
          );
        })}
        <div className="relative">
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
            aria-haspopup="menu"
            aria-expanded={adding}
            onClick={() => setAdding((v) => !v)}
          >
            <LuPlus aria-hidden /> Add cell
          </button>
          {adding ? (
            <div role="menu" className="mt-1 inline-flex gap-1 rounded-md border border-border bg-background p-1">
              {KINDS.map(({ kind, label }) => (
                <button
                  key={kind}
                  type="button"
                  role="menuitem"
                  className="rounded px-2 py-1 text-sm hover:bg-muted"
                  onClick={() => {
                    const next = blankCell(kind);
                    draft.setCells((cs) => [...cs, next]);
                    setActiveCellId(next.id);
                    setAdding(false);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {inspectorOpen ? (
        <VariablesInspector
          variables={compute.variables}
          onInsert={insertSymbolIntoActiveCell}
          onClose={() => setInspectorOpen(false)}
        />
      ) : null}
      </div>
    </div>
  );
}

/** The body of one cell. The compute cell's result row is drawn by the parent; each kind has its own body view. */
function CellBody({
  cell,
  samples,
  simulationActive,
  onActivateSimulation,
  onDeactivateSimulation,
  onOpenSimulation,
  renderSimulationCell,
  tableCells,
  onChange,
  onCommit,
}: {
  cell: ScienceCell;
  samples: PlotSamples | undefined;
  simulationActive: boolean;
  onActivateSimulation: () => void;
  onDeactivateSimulation: () => void;
  onOpenSimulation?: (cell: ScienceSimulationCell) => void;
  renderSimulationCell?: RenderSimulationCell;
  tableCells: readonly ScienceTableCell[];
  onChange: (cell: ScienceCell) => void;
  onCommit?: () => void;
}) {
  switch (cell.kind) {
    case 'markdown':
      return <MarkdownCell source={cell.source} onChange={(source) => onChange({ ...cell, source })} onCommit={onCommit} />;
    case 'compute':
      return (
        <textarea
          aria-label="Compute cell"
          value={cell.source}
          rows={3}
          spellCheck={false}
          className="w-full resize-none rounded-md border border-border bg-background p-2 font-mono text-sm outline-none focus:border-ring"
          onChange={(e) => onChange({ ...cell, source: e.target.value })}
        />
      );
    case 'plot':
      return <PlotCellView cell={cell} samples={samples} tableCells={tableCells} onChange={onChange} />;
    case 'molecule':
      return <MoleculeCellView cell={cell} onChange={onChange} />;
    case 'table':
      return <TableCellView cell={cell} onChange={onChange} />;
    case 'simulation':
      return (
        <SimulationCellView
          cell={cell}
          active={simulationActive}
          onActivate={onActivateSimulation}
          onDeactivate={onDeactivateSimulation}
          onOpenInSimulator={() => onOpenSimulation?.(cell)}
          onChange={onChange}
          renderSimulationCell={renderSimulationCell}
        />
      );
  }
}
