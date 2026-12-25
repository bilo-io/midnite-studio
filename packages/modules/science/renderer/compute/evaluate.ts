import type { ScienceCell, ScienceTableCellValue } from '@midnite/studio-shared';
import type { MathNode } from 'mathjs';

import { samplePlot, type PlotSamples } from '../plot/sample';
import { computeNumericStats, finiteNumbers } from '../table/parse-table';
import { HELPER_NAMES } from './helpers';
import { assertAllowed, createBaseScope, math, parse } from './math';

const VAR_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const STATS_HELPER_NAMES = new Set(['mean', 'median', 'std', 'min', 'max', 'sum']);

function toValueList(args: unknown[]): unknown[] {
  if (args.length === 1) {
    const first = args[0] as { valueOf?: () => unknown } | unknown;
    const raw =
      first !== null && typeof first === 'object' && typeof (first as { valueOf?: () => unknown }).valueOf === 'function'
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

/** One non-blank line's result inside a compute cell (Phase 158 Theme B). */
export type CellLineResult =
  | { line: number; source: string; ok: true; text: string; tex?: string; assignedName?: string; warning?: string }
  | { line: number; source: string; ok: false; message: string };

/** One compute cell's answer: summary value/error for backwards compatibility, plus per-line results. */
export type CellResult =
  | { ok: true; text: string; tex?: string; lines?: CellLineResult[] }
  | { ok: false; line: number; message: string; lines?: CellLineResult[] };

export type VariableKind = 'number' | 'unit' | 'matrix' | 'function' | 'array' | 'other';

/** One user-defined variable in the notebook's final evaluation scope. */
export type VariableEntry = {
  name: string;
  kind: VariableKind;
  preview: string;
  definedInCellId: string;
  unit?: string;
};

/** Everything one worker run answers with: compute results, plot samples, and the final variable snapshot. */
export type NotebookRun = {
  results: Record<string, CellResult>;
  samples: Record<string, PlotSamples>;
  variables: VariableEntry[];
};

/**
 * Runs every compute cell top to bottom against one fresh scope (Phase 126 Theme D.1, Decision 5: no stale
 * state). Table cells with a valid `varName` are bound as column-array objects before compute cells run,
 * and null-filtering stats helpers (`mean`, `median`, `std`, `min`, `max`, `sum`) are exposed in scope.
 * Each non-blank line is evaluated in turn and the cell's summary result is the last line's value.
 * A failing line fails its cell only; later lines and later cells still run.
 */
export function evaluateNotebook(cells: readonly ScienceCell[]): Record<string, CellResult> {
  return runNotebook(cells).results;
}

/** `evaluateNotebook` plus plot samples and the Variables Inspector snapshot; binds table cells first. */
export function runNotebook(cells: readonly ScienceCell[]): NotebookRun {
  const scope = createBaseScope();
  for (const [name, fn] of statsScopeHelpers()) {
    scope.set(name, fn);
  }
  const definedIn = new Map<string, string>();
  for (const cell of cells) {
    if (cell.kind !== 'table' || !cell.varName || !VAR_NAME_RE.test(cell.varName)) continue;
    const cols: Record<string, ScienceTableCellValue[]> = {};
    for (let c = 0; c < cell.columns.length; c += 1) {
      cols[cell.columns[c]!] = cell.rows.map((row) => row[c] ?? null);
    }
    scope.set(cell.varName, cols);
    definedIn.set(cell.varName, cell.id);
  }
  const results: Record<string, CellResult> = {};
  for (const cell of cells) {
    if (cell.kind !== 'compute') continue;
    results[cell.id] = evaluateCell(cell.id, cell.source, scope, definedIn);
  }
  const samples: Record<string, PlotSamples> = {};
  for (const cell of cells) {
    if (cell.kind === 'plot') samples[cell.id] = samplePlot(cell, scope);
  }
  const variables = extractVariables(scope, definedIn);
  return { results, samples, variables };
}

function extractAssignedName(node: MathNode): string | undefined {
  const type = (node as { type?: string }).type;
  if (type === 'FunctionAssignmentNode') {
    const name = (node as { name?: string }).name;
    return typeof name === 'string' ? name : undefined;
  }
  if (type === 'AssignmentNode') {
    const object = (node as { object?: { type?: string; name?: string } }).object;
    if (object?.type === 'SymbolNode' && typeof object.name === 'string') {
      return object.name;
    }
  }
  return undefined;
}

function classifyVariable(value: unknown): { kind: VariableKind; unit?: string } {
  if (typeof value === 'number') return { kind: 'number' };
  if (typeof value === 'function') return { kind: 'function' };
  if (Array.isArray(value)) return { kind: 'array' };
  if (typeof value === 'object' && value !== null) {
    const record = value as { isUnit?: boolean; isMatrix?: boolean; isComplex?: boolean; isBigNumber?: boolean; formatUnits?: () => string };
    if (record.isUnit === true) {
      const unit = typeof record.formatUnits === 'function' ? record.formatUnits() : undefined;
      return unit ? { kind: 'unit', unit } : { kind: 'unit' };
    }
    if (record.isMatrix === true) return { kind: 'matrix' };
    if (record.isComplex === true || record.isBigNumber === true) return { kind: 'number' };
  }
  return { kind: 'other' };
}

function formatPreview(value: unknown, kind: VariableKind): string {
  if (kind === 'function') return 'f(...)';
  try {
    return math.format(value, { precision: 10 });
  } catch {
    return String(value);
  }
}

function extractVariables(scope: Map<string, unknown>, definedIn: Map<string, string>): VariableEntry[] {
  const entries: VariableEntry[] = [];
  for (const [name, value] of scope.entries()) {
    if ((HELPER_NAMES.has(name) || STATS_HELPER_NAMES.has(name)) && !definedIn.has(name)) continue;
    const { kind, unit } = classifyVariable(value);
    entries.push({
      name,
      kind,
      preview: formatPreview(value, kind),
      definedInCellId: definedIn.get(name) ?? '',
      ...(unit !== undefined ? { unit } : {}),
    });
  }
  return entries;
}

function evaluateCell(cellId: string, source: string, scope: Map<string, unknown>, definedIn: Map<string, string>): CellResult {
  let last: { text: string; tex?: string } | null = null;
  let firstError: { line: number; message: string } | null = null;
  const lineResults: CellLineResult[] = [];
  const rawLines = source.split('\n');

  for (let i = 0; i < rawLines.length; i += 1) {
    const lineSource = rawLines[i]!;
    if (lineSource.trim() === '') continue;
    const lineNumber = i + 1;
    try {
      const node = parse(lineSource);
      assertAllowed(node);
      const assignedName = extractAssignedName(node);
      let warning: string | undefined;
      if (assignedName !== undefined) {
        if (HELPER_NAMES.has(assignedName)) {
          warning = `Shadows built-in helper "${assignedName}"`;
        } else if (definedIn.has(assignedName)) {
          const prevCellId = definedIn.get(assignedName);
          warning =
            prevCellId === cellId
              ? `Redefines "${assignedName}" earlier in this cell`
              : `Overwrites "${assignedName}" from an earlier cell`;
        }
      }
      const value: unknown = node.compile().evaluate(scope);
      if (assignedName !== undefined) {
        definedIn.set(assignedName, cellId);
      }
      let tex: string | undefined;
      try {
        tex = node.toTex();
      } catch {
        tex = undefined;
      }
      const text = math.format(value, { precision: 10 });
      last = { text, ...(tex !== undefined ? { tex } : {}) };
      lineResults.push({
        line: lineNumber,
        source: lineSource,
        ok: true,
        text,
        ...(tex !== undefined ? { tex } : {}),
        ...(assignedName !== undefined ? { assignedName } : {}),
        ...(warning !== undefined ? { warning } : {}),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      lineResults.push({ line: lineNumber, source: lineSource, ok: false, message });
      if (firstError === null) {
        firstError = { line: lineNumber, message };
      }
    }
  }

  if (firstError !== null) {
    return { ok: false, line: firstError.line, message: firstError.message, lines: lineResults };
  }
  return last === null ? { ok: true, text: '', lines: [] } : { ok: true, ...last, lines: lineResults };
}
