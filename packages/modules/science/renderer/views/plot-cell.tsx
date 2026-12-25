import { useMemo, useRef, useState } from 'react';
import { LuDownload, LuPlus, LuX } from 'react-icons/lu';

import type { ScienceCell, SciencePlotFit, SciencePlotMode, ScienceTableCell } from '@midnite/studio-shared';

import { exportPlotPng, exportPlotSvg } from '../plot/export-plot';
import { PlotSvg } from '../plot/plot-svg';
import { sampleTablePlot, type PlotCell, type PlotSamples } from '../plot/sample';

const MAX_SERIES = 4;
const input = 'rounded-md border border-border bg-background px-2 py-1 font-mono text-sm outline-none focus:border-ring';
const compactInput = 'rounded-md border border-border bg-background px-1.5 py-0.5 text-xs outline-none focus:border-ring';
const modes: { value: SciencePlotMode; label: string }[] = [
  { value: 'line', label: 'Line' },
  { value: 'scatter', label: 'Scatter' },
  { value: 'bar', label: 'Bar' },
];

/** Parses a number input; an empty or invalid entry keeps the previous value. */
function num(raw: string, fallback: number): number {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isFinite(n) ? n : fallback;
}

function fitToSelectValue(fit: SciencePlotFit | undefined): string {
  if (!fit) return 'none';
  if (fit.kind === 'linear') return 'linear';
  return `poly-${fit.degree ?? 2}`;
}

function parseFitSelect(raw: string, seriesIndex: number): SciencePlotFit | undefined {
  if (raw === 'none') return undefined;
  if (raw === 'linear') return { kind: 'linear', seriesIndex };
  if (raw.startsWith('poly-')) {
    const deg = Number(raw.slice(5));
    if (Number.isInteger(deg) && deg >= 2 && deg <= 5) {
      return { kind: 'poly', degree: deg, seriesIndex };
    }
  }
  return undefined;
}

/**
 * A plot cell (Phase 126 Theme E.2, Phase 158 Theme D):
 * series rows or optional table data source, range/mode/fit/label toolbar, interactive plot, and SVG/PNG export.
 */
export function PlotCellView({
  cell,
  samples,
  tableCells = [],
  onChange,
}: {
  cell: PlotCell;
  samples: PlotSamples | undefined;
  tableCells?: readonly ScienceTableCell[];
  onChange: (cell: ScienceCell) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const patch = (next: Partial<PlotCell>) => onChange({ ...cell, ...next });
  const clearField = <K extends keyof PlotCell>(key: K) => {
    const next = { ...cell };
    delete next[key];
    onChange(next);
  };
  const setSeries = (i: number, next: Partial<PlotCell['series'][number]>) =>
    patch({ series: cell.series.map((s, j) => (j === i ? { ...s, ...next } : s)) });
  // The schema requires max > min; an entry that breaks it is ignored until the other bound moves.
  const setX = (min: number, max: number) => {
    if (max > min) patch({ x: { min, max } });
  };

  const boundTable = cell.dataSource ? tableCells.find((t) => t.id === cell.dataSource?.tableCellId) : undefined;
  const activeSamples = useMemo(() => {
    if (cell.dataSource && boundTable) {
      return sampleTablePlot(boundTable, cell.dataSource.xColumn, cell.dataSource.yColumns);
    }
    return samples;
  }, [cell.dataSource, boundTable, samples]);

  const mode = cell.mode ?? 'line';
  const auto = cell.y === 'auto';
  const fitSeriesIndex = Math.min(cell.fit?.seriesIndex ?? 0, Math.max(0, (activeSamples?.series.length ?? 1) - 1));

  const handleSourceChange = (value: string) => {
    if (value === 'expr') {
      clearField('dataSource');
      return;
    }
    const table = tableCells.find((t) => t.id === value);
    if (!table) return;
    const xColumn = table.columns[0]!;
    const yCol = table.columns[1] ?? table.columns[0]!;
    patch({ dataSource: { tableCellId: table.id, xColumn, yColumns: [yCol] } });
  };

  const handleExportSvg = () => {
    setExportError(null);
    if (!svgRef.current) return;
    try {
      const name = (cell.title?.trim() || 'plot').toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
      exportPlotSvg(svgRef.current, `${name}.svg`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'SVG export failed');
    }
  };

  const handleExportPng = () => {
    setExportError(null);
    if (!svgRef.current) return;
    const name = (cell.title?.trim() || 'plot').toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
    void exportPlotPng(svgRef.current, `${name}.png`, 2).catch((err) => {
      setExportError(err instanceof Error ? err.message : 'PNG export failed');
    });
  };

  return (
    <div className="space-y-2 p-1" data-testid="plot-cell">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <input
          aria-label="Plot title"
          className={`${compactInput} min-w-[140px] flex-1`}
          placeholder="Title (optional)"
          maxLength={120}
          value={cell.title ?? ''}
          onChange={(e) => (e.target.value === '' ? clearField('title') : patch({ title: e.target.value }))}
        />
        <input
          aria-label="X axis label"
          className={`${compactInput} w-28`}
          placeholder="x label"
          maxLength={60}
          value={cell.xLabel ?? ''}
          onChange={(e) => (e.target.value === '' ? clearField('xLabel') : patch({ xLabel: e.target.value }))}
        />
        <input
          aria-label="Y axis label"
          className={`${compactInput} w-28`}
          placeholder="y label"
          maxLength={60}
          value={cell.yLabel ?? ''}
          onChange={(e) => (e.target.value === '' ? clearField('yLabel') : patch({ yLabel: e.target.value }))}
        />
        <div role="group" aria-label="Chart mode" className="inline-flex rounded-md border border-border p-0.5">
          {modes.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={mode === m.value}
              className={`rounded px-2 py-0.5 text-xs transition-colors ${mode === m.value ? 'bg-muted font-medium' : 'opacity-70 hover:opacity-100'}`}
              onClick={() => patch({ mode: m.value })}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {cell.dataSource ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1">
            Source:
            <select
              aria-label="Plot data source"
              className={compactInput}
              value={cell.dataSource.tableCellId}
              onChange={(e) => handleSourceChange(e.target.value)}
            >
              <option value="expr">Expressions</option>
              {tableCells.map((t) => (
                <option key={t.id} value={t.id}>
                  Table: {t.name}
                </option>
              ))}
            </select>
          </label>
          {boundTable ? (
            <>
              <label className="inline-flex items-center gap-1">
                x col
                <select
                  aria-label="Table x column"
                  className={compactInput}
                  value={cell.dataSource.xColumn}
                  onChange={(e) => patch({ dataSource: { ...cell.dataSource!, xColumn: e.target.value } })}
                >
                  {boundTable.columns.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </label>
              <label className="inline-flex items-center gap-1">
                y col
                <select
                  aria-label="Table y column"
                  className={compactInput}
                  value={cell.dataSource.yColumns[0] ?? ''}
                  onChange={(e) => patch({ dataSource: { ...cell.dataSource!, yColumns: [e.target.value] } })}
                >
                  {boundTable.columns.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <span className="text-amber-500">Linked table not found</span>
          )}
        </div>
      ) : (
        <>
          {cell.series.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <input aria-label={`Series ${i + 1} expression`} className={`${input} flex-1`} value={s.expr} spellCheck={false} onChange={(e) => setSeries(i, { expr: e.target.value })} />
              <input
                aria-label={`Series ${i + 1} label`}
                className={`${input} w-32`}
                placeholder="label"
                value={s.label ?? ''}
                onChange={(e) => {
                  const { label: _drop, ...rest } = s;
                  patch({ series: cell.series.map((t, j) => (j === i ? (e.target.value === '' ? rest : { ...rest, label: e.target.value }) : t)) });
                }}
              />
              <button type="button" aria-label={`Remove series ${i + 1}`} disabled={cell.series.length === 1} onClick={() => patch({ series: cell.series.filter((_, j) => j !== i) })}>
                <LuX aria-hidden />
              </button>
            </div>
          ))}
        </>
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs">
        {!cell.dataSource ? (
          <>
            <button type="button" className="inline-flex items-center gap-1" disabled={cell.series.length >= MAX_SERIES} onClick={() => patch({ series: [...cell.series, { expr: 'x' }] })}>
              <LuPlus aria-hidden /> Add series
            </button>
            <label className="inline-flex items-center gap-1">
              x
              <input aria-label="x min" type="number" className={`${input} w-20`} value={cell.x.min} onChange={(e) => setX(num(e.target.value, cell.x.min), cell.x.max)} />
              to
              <input aria-label="x max" type="number" className={`${input} w-20`} value={cell.x.max} onChange={(e) => setX(cell.x.min, num(e.target.value, cell.x.max))} />
            </label>
          </>
        ) : null}
        {!cell.dataSource && tableCells.length > 0 ? (
          <label className="inline-flex items-center gap-1">
            Source:
            <select aria-label="Plot data source" className={compactInput} value="expr" onChange={(e) => handleSourceChange(e.target.value)}>
              <option value="expr">Expressions</option>
              {tableCells.map((t) => (
                <option key={t.id} value={t.id}>
                  Table: {t.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="inline-flex items-center gap-1">
          <input
            type="checkbox"
            aria-label="Auto y range"
            checked={auto}
            onChange={(e) => patch({ y: e.target.checked ? 'auto' : { min: -1, max: 1 } })}
          />
          y auto
        </label>
        {cell.y !== 'auto' ? (
          <span className="inline-flex items-center gap-1">
            <input aria-label="y min" type="number" className={`${input} w-20`} value={cell.y.min} onChange={(e) => patch({ y: { ...(cell.y as { min: number; max: number }), min: num(e.target.value, (cell.y as { min: number }).min) } })} />
            to
            <input aria-label="y max" type="number" className={`${input} w-20`} value={cell.y.max} onChange={(e) => patch({ y: { ...(cell.y as { min: number; max: number }), max: num(e.target.value, (cell.y as { max: number }).max) } })} />
          </span>
        ) : null}
        <label className="inline-flex items-center gap-1">
          Fit
          <select
            aria-label="Curve fit"
            className={compactInput}
            value={fitToSelectValue(cell.fit)}
            onChange={(e) => {
              const nextFit = parseFitSelect(e.target.value, fitSeriesIndex);
              if (nextFit) patch({ fit: nextFit });
              else clearField('fit');
            }}
          >
            <option value="none">None</option>
            <option value="linear">Linear</option>
            <option value="poly-2">Poly 2</option>
            <option value="poly-3">Poly 3</option>
            <option value="poly-4">Poly 4</option>
          </select>
        </label>
        <span className="ml-auto inline-flex items-center gap-1.5">
          <button
            type="button"
            disabled={activeSamples === undefined}
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 hover:bg-muted disabled:opacity-50"
            onClick={handleExportSvg}
          >
            <LuDownload className="h-3 w-3" aria-hidden /> Export SVG
          </button>
          <button
            type="button"
            disabled={activeSamples === undefined}
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 hover:bg-muted disabled:opacity-50"
            onClick={handleExportPng}
          >
            <LuDownload className="h-3 w-3" aria-hidden /> Export PNG
          </button>
        </span>
      </div>
      {exportError ? (
        <p role="alert" className="text-xs text-red-400">
          {exportError}
        </p>
      ) : null}
      {activeSamples !== undefined ? (
        <PlotSvg
          svgRef={svgRef}
          samples={activeSamples}
          y={cell.y}
          mode={mode}
          fit={cell.fit}
          title={cell.title}
          xLabel={cell.xLabel}
          yLabel={cell.yLabel}
        />
      ) : (
        <p className="text-xs opacity-60">Plotting…</p>
      )}
    </div>
  );
}
