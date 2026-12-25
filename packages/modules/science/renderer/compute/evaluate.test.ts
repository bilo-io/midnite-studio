import { describe, expect, it, vi } from 'vitest';

import type { ScienceCell } from '@midnite/studio-shared';

import { evaluateNotebook, runNotebook } from './evaluate';

const c = (id: string, source: string): ScienceCell => ({ kind: 'compute', id, source });
const one = (source: string) => evaluateNotebook([c('c-aaaaaaaa', source)])['c-aaaaaaaa']!;

vi.setConfig({ testTimeout: 20_000 });

describe('evaluateNotebook', () => {
  it('carries variables across lines', () => {
    expect(one('a = 3\nb = a^2')).toMatchObject({ ok: true, text: '9' });
  });
  it('converts units', () => {
    // precision 10 is ten significant digits.
    expect(one('5 km/h to m/s')).toMatchObject({ ok: true, text: '1.388888889 m / s' });
  });
  it('does linear algebra and complex numbers', () => {
    expect(one('det([1,2;3,4])')).toMatchObject({ ok: true, text: '-2' });
    expect(one('sqrt(-4)')).toMatchObject({ ok: true, text: '2i' });
  });
  it('keeps simplify and derivative', () => {
    expect(one("derivative('x^2', 'x')")).toMatchObject({ ok: true, text: '2 * x' });
    expect(one("simplify('2 x + x')")).toMatchObject({ ok: true, text: '3 * x' });
  });
  it('disables the functions that reach JavaScript', () => {
    for (const src of ['import({}, {})', 'evaluate("1+1")', 'parse("1")', 'compile("1")', 'createUnit("x")', 'f = import', 'g(x) = evaluate']) {
      expect(one(src)).toMatchObject({ ok: false, message: expect.stringMatching(/disabled/) });
    }
  });
  it('reports the failing line and still runs later cells', () => {
    const r = evaluateNotebook([c('c-aaaaaaaa', 'x = 1\ny = nope + 1'), c('c-bbbbbbbb', 'z = 2')]);
    expect(r['c-aaaaaaaa']).toMatchObject({ ok: false, line: 2 });
    expect(r['c-bbbbbbbb']).toMatchObject({ ok: true, text: '2' });
  });
  it('lets a later cell see an earlier cell variable, and starts fresh each run', () => {
    const cells = [c('c-aaaaaaaa', 'k = 4'), c('c-bbbbbbbb', 'k * 2')];
    expect(evaluateNotebook(cells)['c-bbbbbbbb']).toMatchObject({ ok: true, text: '8' });
    expect(evaluateNotebook([c('c-bbbbbbbb', 'k * 2')])['c-bbbbbbbb']).toMatchObject({ ok: false });
  });
  it('ignores non-compute cells and blank lines', () => {
    const r = evaluateNotebook([{ kind: 'markdown', id: 'c-aaaaaaaa', source: 'x' }, c('c-bbbbbbbb', '\n\n')]);
    expect(Object.keys(r)).toEqual(['c-bbbbbbbb']);
  });
});

describe('runNotebook', () => {
  it('samples a plot against the variables the compute cells defined', () => {
    const plot: ScienceCell = { kind: 'plot', id: 'c-pppppppp', series: [{ expr: 'k*x' }], x: { min: 0, max: 1 }, y: 'auto' };
    const run = runNotebook([plot, c('c-aaaaaaaa', 'k = 3')]);
    expect(run.samples['c-pppppppp']!.series[0]!.ys.at(-1)).toBeCloseTo(3);
  });

  it('binds table cells with valid varName into scope and filters nulls in stats helpers', () => {
    const table: ScienceCell = {
      kind: 'table',
      id: 'c-tttttttt',
      name: 'Experiment',
      varName: 'data',
      columns: ['time', 'temp'],
      rows: [
        [0, 10],
        [1, null],
        [2, 20],
        [3, 30],
      ],
    };
    const r = evaluateNotebook([
      table,
      c('c-m1111111', 'mean(data.temp)'),
      c('c-m2222222', 'median(data.temp)'),
      c('c-m3333333', 'std(data.temp)'),
      c('c-m4444444', 'min(data.temp)'),
      c('c-m5555555', 'max(data.temp)'),
      c('c-m6666666', 'sum(data.temp)'),
    ]);
    expect(r['c-m1111111']).toMatchObject({ ok: true, text: '20' });
    expect(r['c-m2222222']).toMatchObject({ ok: true, text: '20' });
    expect(r['c-m3333333']).toMatchObject({ ok: true, text: '10' });
    expect(r['c-m4444444']).toMatchObject({ ok: true, text: '10' });
    expect(r['c-m5555555']).toMatchObject({ ok: true, text: '30' });
    expect(r['c-m6666666']).toMatchObject({ ok: true, text: '60' });
  });

  it('returns per-line results with assignedName and isolates errors within a cell', () => {
    const run = runNotebook([c('c-aaaaaaaa', 'a = 2\nb = missing_sym + 1\nd = a * 5')]);
    const res = run.results['c-aaaaaaaa']!;
    expect(res.ok).toBe(false);
    expect(res.lines).toHaveLength(3);
    expect(res.lines![0]).toMatchObject({ line: 1, source: 'a = 2', ok: true, text: '2', assignedName: 'a' });
    expect(res.lines![1]).toMatchObject({ line: 2, source: 'b = missing_sym + 1', ok: false });
    expect(res.lines![2]).toMatchObject({ line: 3, source: 'd = a * 5', ok: true, text: '10', assignedName: 'd' });
  });

  it('surfaces variable name clashes when redefining an earlier variable or helper', () => {
    const run = runNotebook([c('c-aaaaaaaa', 'x = 1'), c('c-bbbbbbbb', 'x = 2\ndiff = 3')]);
    const lines = run.results['c-bbbbbbbb']!.lines!;
    expect(lines[0]).toMatchObject({ ok: true, assignedName: 'x', warning: expect.stringMatching(/Overwrites "x"/) });
    expect(lines[1]).toMatchObject({ ok: true, assignedName: 'diff', warning: expect.stringMatching(/Shadows built-in helper/) });
  });

  it('extracts a variables snapshot with kinds, units, and cell ids while omitting built-in helpers', () => {
    const run = runNotebook([
      c('c-aaaaaaaa', 'n = 42\nlen = 5 m\nM = [1, 2; 3, 4]'),
      c('c-bbbbbbbb', 'f(x) = x^2\narr = [1, 2, 3]'),
    ]);
    const byName = new Map(run.variables.map((v) => [v.name, v]));
    expect(byName.has('diff')).toBe(false);
    expect(byName.has('nint')).toBe(false);
    expect(byName.get('n')).toMatchObject({ name: 'n', kind: 'number', preview: '42', definedInCellId: 'c-aaaaaaaa' });
    expect(byName.get('len')).toMatchObject({ name: 'len', kind: 'unit', unit: 'm', definedInCellId: 'c-aaaaaaaa' });
    expect(byName.get('M')).toMatchObject({ name: 'M', kind: 'matrix', definedInCellId: 'c-aaaaaaaa' });
    expect(byName.get('f')).toMatchObject({ name: 'f', kind: 'function', definedInCellId: 'c-bbbbbbbb' });
  });
});

describe('compute helpers (diff, simp, nint, nroot)', () => {
  it('supports diff and simp while blocking disabled functions', () => {
    expect(one("diff('x^3', 'x')")).toMatchObject({ ok: true, text: '3 * x ^ 2' });
    expect(one("simp('2 * x + 3 * x')")).toMatchObject({ ok: true, text: '5 * x' });
    expect(one("diff('evaluate(\"1\")', 'x')")).toMatchObject({ ok: false, message: expect.stringMatching(/disabled/) });
    expect(one("simp('import({}, {})')")).toMatchObject({ ok: false, message: expect.stringMatching(/disabled/) });
  });

  it('computes definite integrals accurately with nint and rejects non-finite bounds', () => {
    const res = one('f(x) = x^2\nnint(f, 0, 3)');
    expect(res.ok).toBe(true);
    if (res.ok) expect(Number(res.text)).toBeCloseTo(9, 6);

    const zero = one('f(x) = x\nnint(f, 2, 2)');
    expect(zero).toMatchObject({ ok: true, text: '0' });

    expect(one('f(x) = x\nnint(f, 0, Infinity)')).toMatchObject({ ok: false, message: expect.stringMatching(/finite/) });
    expect(one('f(x) = x\nnint(f, NaN, 1)')).toMatchObject({ ok: false, message: expect.stringMatching(/finite/) });
    expect(one('f(x) = 1 / x\nnint(f, 0, 1)')).toMatchObject({ ok: false, message: expect.stringMatching(/non-finite/) });
  });

  it('finds roots with nroot, terminates cleanly within iteration cap, and rejects non-finite inputs', () => {
    const sqrt2 = one('f(x) = x^2 - 2\nnroot(f, 1.5)');
    expect(sqrt2.ok).toBe(true);
    if (sqrt2.ok) expect(Number(sqrt2.text)).toBeCloseTo(Math.SQRT2, 6);

    // No real root: must fail cleanly within bounded iterations instead of hanging.
    const noRoot = one('f(x) = x^2 + 1\nnroot(f, 1)');
    expect(noRoot).toMatchObject({ ok: false, message: expect.stringMatching(/did not converge/) });

    expect(one('f(x) = x\nnroot(f, NaN)')).toMatchObject({ ok: false, message: expect.stringMatching(/finite/) });
    expect(one('f(x) = x\nnroot(f, 1, 0)')).toMatchObject({ ok: false, message: expect.stringMatching(/positive finite/) });
  });
});
