import { describe, expect, it } from 'vitest';

import { coerceCellValue, computeNumericStats, parseTable, toCsv } from './parse-table';

describe('coerceCellValue', () => {
  it('coerces numbers, preserves empty strings as null, and keeps strings', () => {
    expect(coerceCellValue('')).toBeNull();
    expect(coerceCellValue('   ')).toBeNull();
    expect(coerceCellValue('42')).toBe(42);
    expect(coerceCellValue('-3.14')).toBe(-3.14);
    expect(coerceCellValue('1e-5')).toBe(1e-5);
    expect(coerceCellValue('hello')).toBe('hello');
    expect(coerceCellValue('Infinity')).toBe('Infinity');
  });
});

describe('parseTable', () => {
  it('parses RFC-4180 CSV with quoted fields, escaped quotes, CRLF, and embedded commas', () => {
    const csv = 'name,value,note\r\n"Alpha, 1",10.5,"said ""hi"""\r\nBeta,,\r\n';
    const res = parseTable(csv, 'csv');
    expect(res).toEqual({
      ok: true,
      columns: ['name', 'value', 'note'],
      rows: [
        ['Alpha, 1', 10.5, 'said "hi"'],
        ['Beta', null, null],
      ],
    });
  });

  it('parses TSV files', () => {
    const tsv = 't\ty\n0\t1.5\n1\t\n2\t4.5\n';
    expect(parseTable(tsv, 'tsv')).toEqual({
      ok: true,
      columns: ['t', 'y'],
      rows: [
        [0, 1.5],
        [1, null],
        [2, 4.5],
      ],
    });
  });

  it('parses JSON arrays of objects and arrays of arrays', () => {
    const objects = JSON.stringify([
      { time: 0, temp: 20 },
      { time: 1, note: 'warm' },
    ]);
    expect(parseTable(objects, 'json')).toEqual({
      ok: true,
      columns: ['time', 'temp', 'note'],
      rows: [
        [0, 20, null],
        [1, null, 'warm'],
      ],
    });

    const arrays = JSON.stringify([
      ['x', 'y'],
      [1, 2],
      [3, null],
    ]);
    expect(parseTable(arrays, 'json')).toEqual({
      ok: true,
      columns: ['x', 'y'],
      rows: [
        [1, 2],
        [3, null],
      ],
    });
  });

  it('handles ragged rows and reports malformed inputs', () => {
    expect(parseTable('a,b\n1\n2,3,4\n', 'csv')).toEqual({
      ok: true,
      columns: ['a', 'b', 'col_3'],
      rows: [
        [1, null, null],
        [2, 3, 4],
      ],
    });
    expect(parseTable('a,b\n"unterminated', 'csv')).toMatchObject({ ok: false });
    expect(parseTable('', 'csv')).toMatchObject({ ok: false });
    expect(parseTable('{not json', 'json')).toMatchObject({ ok: false });
    expect(parseTable('[]', 'json')).toMatchObject({ ok: false });
  });

  it('round-trips through toCsv', () => {
    const columns = ['label', 'x', 'note'];
    const rows: (string | number | null)[][] = [
      ['a, b', 1.25, 'quote "here"'],
      ['plain', null, 'line1\nline2'],
    ];
    const csv = toCsv(columns, rows);
    expect(parseTable(csv, 'csv')).toEqual({ ok: true, columns, rows });
  });
});

describe('computeNumericStats', () => {
  it('computes n, sum, mean, median, std, min, max ignoring null and text', () => {
    const s = computeNumericStats([2, null, 4, 'skip', 4, 4, 5, 5, 7, 9]);
    expect(s).not.toBeNull();
    expect(s!.n).toBe(8);
    expect(s!.sum).toBe(40);
    expect(s!.mean).toBe(5);
    expect(s!.median).toBe(4.5);
    expect(s!.min).toBe(2);
    expect(s!.max).toBe(9);
    expect(s!.std).toBeCloseTo(2.1380899, 5);
  });

  it('returns null when no finite numbers are present', () => {
    expect(computeNumericStats([null, 'abc'])).toBeNull();
  });
});
