import type { ScienceCell, ScienceTableCellValue } from '@midnite/studio-shared';

import { samplePlot, type PlotSamples } from '../plot/sample';
import { computeNumericStats, finiteNumbers } from '../table/parse-table';
import { compile, math, parse } from './math';

const VAR_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function toValueList(args: unknown[]): unknown[] {
  if (args.length === 1) {
    const first = args[0] as { valueOf?: () => unknown } | unknown;
    const raw = first !== null && typeof first === 'object' && typeof (first as { valueOf?: () => unknown }).valueOf === 'function'
      ? (first as { valueOf: () => unknown }).valueOf()
      : first;
    if (Array.isArray(raw)) return raw;
  }
  return args;
}

function statsScopeHelpers(): [string, (...args: unknown[]) => number][] {
  const requireStats = (name: string, args: unknown[]) => {
    const stats = computeNumericStats(toValueList(args));
    if (stats === null) throw new Error(`${name}() requires at least one finite number`);
    return stats;
  };
  return [
    ['mean', (...args) => requireStats('mean', args).mean],
    ['median', (...args) => requireStats('median', args).median],
    ['std', (...args) => requireStats('std', args).std],
    ['min', (...args) => requireStats('min', args).min],
    ['max', (...args) => requireStats('max', args).max],
    ['sum', (...args) => finiteNumbers(toValueList(args)).reduce((a, b) => a + b, 0)],
  ];
}

/** One compute cell's answer: the formatted value (and its TeX), or the line that failed. */
export type CellResult = { ok: true; text: string; tex?: string } | { ok: false; line: number; message: string };

/**
 * Runs every compute cell top to bottom against one fresh scope (Phase 126 Theme D.1, Decision 5: no stale
 * state). Table cells with a valid `varName` are bound as column-array objects before compute cells run,
 * and null-filtering stats helpers (`mean`, `median`, `std`, `min`, `max`, `sum`) are exposed in scope.
 * Each non-blank line is evaluated in turn and the cell's result is the last line's value. A failing
 * line fails its cell only; later cells still run.
 */
export function evaluateNotebook(cells: readonly ScienceCell[]): Record<string, CellResult> {
  return runNotebook(cells).results;
}

/** Everything one worker run answers with: compute results, plus each plot cell sampled against the final scope (Theme E). */
export type NotebookRun = { results: Record<string, CellResult>; samples: Record<string, PlotSamples> };

/** `evaluateNotebook` plus the plot cells' samples; a plot reads the variables every compute and table cell defined. */
export function runNotebook(cells: readonly ScienceCell[]): NotebookRun {
  const scope = new Map<string, unknown>(statsScopeHelpers());
  for (const cell of cells) {
    if (cell.kind !== 'table' || !cell.varName || !VAR_NAME_RE.test(cell.varName)) continue;
    const cols: Record<string, ScienceTableCellValue[]> = {};
    for (let c = 0; c < cell.columns.length; c += 1) {
      cols[cell.columns[c]!] = cell.rows.map((row) => row[c] ?? null);
    }
    scope.set(cell.varName, cols);
  }
  const results: Record<string, CellResult> = {};
  for (const cell of cells) {
    if (cell.kind !== 'compute') continue;
    results[cell.id] = evaluateCell(cell.source, scope);
  }
  const samples: Record<string, PlotSamples> = {};
  for (const cell of cells) {
    if (cell.kind === 'plot') samples[cell.id] = samplePlot(cell, scope);
  }
  return { results, samples };
}

function evaluateCell(source: string, scope: Map<string, unknown>): CellResult {
  let last: { text: string; tex?: string } | null = null;
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.trim() === '') continue;
    try {
      const value: unknown = compile(line).evaluate(scope);
      let tex: string | undefined;
      try {
        tex = parse(line).toTex();
      } catch {
        tex = undefined;
      }
      last = { text: math.format(value, { precision: 10 }), ...(tex !== undefined ? { tex } : {}) };
    } catch (e) {
      return { ok: false, line: i + 1, message: e instanceof Error ? e.message : String(e) };
    }
  }
  return last === null ? { ok: true, text: '' } : { ok: true, ...last };
}
