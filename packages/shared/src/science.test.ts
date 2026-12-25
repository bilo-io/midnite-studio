import { describe, expect, it } from 'vitest';

import {
  migrateScienceNotebook,
  SCIENCE_TABLE_MAX_BYTES,
  ScienceCellSchema,
  ScienceNotebookSchema,
  ScienceRequestSchema,
  type ScienceNotebook,
} from './science';

const tableCell = {
  kind: 'table' as const,
  id: 'c-eeeeeeee',
  name: 'Measurements',
  varName: 'data',
  columns: ['time', 'temp'],
  rows: [
    [0, 20.5],
    [1, null],
    [2, 'bad'],
  ],
  sourceFile: 'readings.csv',
};

const simulationCell = {
  kind: 'simulation' as const,
  id: 'c-ffffffff',
  scenarioId: 'sim-abcdefghij12',
  simKind: 'nbody' as const,
  title: 'Sun-Earth-Moon',
  seed: 1,
  paramsSnapshot: { G: 1, dt: 0.01 },
  notes: 'Baseline orbit',
};

const notebook: ScienceNotebook = {
  version: 2,
  id: 'nb-abcdefghij12',
  title: 'Projectile',
  discipline: 'physics',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  cells: [
    { kind: 'markdown', id: 'c-aaaaaaaa', source: '# Hi $x^2$' },
    { kind: 'compute', id: 'c-bbbbbbbb', source: 'a = 3 m/s^2' },
    { kind: 'plot', id: 'c-cccccccc', series: [{ expr: 'sin(x)' }], x: { min: 0, max: 6.28 }, y: 'auto' },
    { kind: 'molecule', id: 'c-dddddddd', name: 'water', format: 'xyz', text: '3\n\nO 0 0 0\nH 0 0 1\nH 0 1 0' },
    tableCell,
    simulationCell,
  ],
};

describe('science schemas', () => {
  it('round-trips a valid v2 notebook including table cells', () => {
    expect(ScienceNotebookSchema.parse(JSON.parse(JSON.stringify(notebook)))).toEqual(notebook);
    expect(migrateScienceNotebook(notebook)).toEqual(notebook);
  });

  it('migrates a v1 notebook to v2 in-memory', () => {
    const v1 = {
      ...notebook,
      version: 1,
      cells: notebook.cells.filter((c) => c.kind !== 'table' && c.kind !== 'simulation'),
    };
    expect(migrateScienceNotebook(v1)).toEqual({ ...v1, version: 2 });
  });

  it('exposes the 5 MB table import limit', () => {
    expect(SCIENCE_TABLE_MAX_BYTES).toBe(5 * 1024 * 1024);
  });

  it('validates table cell schema limits', () => {
    expect(ScienceCellSchema.safeParse(tableCell).success).toBe(true);
    expect(ScienceCellSchema.safeParse({ ...tableCell, varName: '1bad' }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...tableCell, varName: 'a'.repeat(41) }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...tableCell, columns: [] }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...tableCell, columns: Array.from({ length: 65 }, (_, i) => `c${i}`) }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...tableCell, rows: [[Number.POSITIVE_INFINITY, 1]] }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...tableCell, rows: Array.from({ length: 10_001 }, () => [1]) }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...tableCell, name: '' }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...tableCell, sourceFile: 'x'.repeat(261) }).success).toBe(false);
  });

  it('validates simulation cell schema limits', () => {
    expect(ScienceCellSchema.safeParse(simulationCell).success).toBe(true);
    expect(ScienceCellSchema.safeParse({ ...simulationCell, paramsSnapshot: undefined, notes: undefined }).success).toBe(true);
    expect(ScienceCellSchema.safeParse({ ...simulationCell, scenarioId: '../bad' }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...simulationCell, simKind: 'unknown' }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...simulationCell, title: '' }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...simulationCell, seed: 1.5 }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...simulationCell, notes: 'x'.repeat(1_001) }).success).toBe(false);
  });

  it('rejects a path-shaped id', () => {
    expect(ScienceNotebookSchema.safeParse({ ...notebook, id: '../x' }).success).toBe(false);
    expect(ScienceRequestSchema.safeParse({ op: 'read', id: '../x' }).success).toBe(false);
  });

  it('rejects a plot whose x range is not increasing', () => {
    const bad = { ...notebook, cells: [{ kind: 'plot', id: 'c-cccccccc', series: [{ expr: 'x' }], x: { min: 1, max: 1 }, y: 'auto' }] };
    expect(ScienceNotebookSchema.safeParse(bad).success).toBe(false);
  });

  it('validates extended plot cell fields (mode, fit, dataSource, labels)', () => {
    const extended = {
      kind: 'plot',
      id: 'c-cccccccc',
      series: [{ expr: 'x' }],
      x: { min: 0, max: 10 },
      y: 'auto',
      mode: 'scatter',
      fit: { kind: 'poly', degree: 3, seriesIndex: 0 },
      dataSource: { tableCellId: 'c-eeeeeeee', xColumn: 'time', yColumns: ['temp'] },
      title: 'Temperature vs Time',
      xLabel: 'time (s)',
      yLabel: 'temp (C)',
    };
    expect(ScienceCellSchema.safeParse(extended).success).toBe(true);
    expect(ScienceCellSchema.safeParse({ ...extended, mode: 'pie' }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...extended, fit: { kind: 'poly', degree: 6, seriesIndex: 0 } }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...extended, fit: { kind: 'linear', seriesIndex: 4 } }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...extended, title: 'x'.repeat(121) }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...extended, xLabel: 'x'.repeat(61) }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...extended, yLabel: 'y'.repeat(61) }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...extended, dataSource: { tableCellId: 'bad', xColumn: 'a', yColumns: ['b'] } }).success).toBe(false);
    expect(ScienceCellSchema.safeParse({ ...extended, dataSource: { tableCellId: 'c-eeeeeeee', xColumn: 'a', yColumns: [] } }).success).toBe(false);
  });

  it('rejects 501 cells', () => {
    const cells = Array.from({ length: 501 }, () => ({ kind: 'markdown' as const, id: 'c-aaaaaaaa', source: '' }));
    expect(ScienceNotebookSchema.safeParse({ ...notebook, cells }).success).toBe(false);
  });

  it('returns null for an unknown version', () => {
    expect(migrateScienceNotebook({ version: 3 })).toBeNull();
    expect(migrateScienceNotebook({ ...notebook, version: 3 })).toBeNull();
    expect(migrateScienceNotebook('junk')).toBeNull();
  });

  it('accepts every op', () => {
    for (const req of [
      { op: 'list' },
      { op: 'read', id: notebook.id },
      { op: 'create', title: 'T', discipline: 'maths', cells: [] },
      { op: 'write', notebook },
      { op: 'rename', id: notebook.id, title: 'x' },
      { op: 'remove', id: notebook.id },
      { op: 'importStructure' },
      { op: 'importTable' },
    ]) {
      expect(ScienceRequestSchema.safeParse(req).success).toBe(true);
    }
  });
});
