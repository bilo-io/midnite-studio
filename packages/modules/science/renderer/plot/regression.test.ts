import { describe, expect, it } from 'vitest';

import { fitLinear, fitPolynomial, formatEquation, seriesPoints, type DataPoint } from './regression';

describe('fitLinear', () => {
  it('recovers an exact linear relation with R² === 1', () => {
    const pts: DataPoint[] = [
      [0, 1],
      [1, 3],
      [2, 5],
      [3, 7],
    ];
    const res = fitLinear(pts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.coefficients[0]).toBeCloseTo(1, 10);
    expect(res.coefficients[1]).toBeCloseTo(2, 10);
    expect(res.rSquared).toBe(1);
    expect(res.predict(10)).toBeCloseTo(21, 10);
    expect(res.equation).toBe('y = 2x + 1');
  });

  it('bounds R² between 0 and 1 on noisy data', () => {
    const pts: DataPoint[] = [
      [0, 1.2],
      [1, 2.8],
      [2, 5.4],
      [3, 6.7],
      [4, 9.1],
    ];
    const res = fitLinear(pts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rSquared).toBeGreaterThan(0.9);
    expect(res.rSquared).toBeLessThan(1);
  });

  it('returns an error instead of NaN when fewer than 2 points or identical x', () => {
    expect(fitLinear([]).ok).toBe(false);
    expect(fitLinear([[1, 2]]).ok).toBe(false);
    expect(
      fitLinear([
        [3, 1],
        [3, 5],
      ]).ok,
    ).toBe(false);
  });

  it('handles constant y with R² === 1', () => {
    const res = fitLinear([
      [0, 4],
      [5, 4],
      [10, 4],
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.coefficients[0]).toBeCloseTo(4, 10);
    expect(res.coefficients[1]).toBeCloseTo(0, 10);
    expect(res.rSquared).toBe(1);
  });

  it('ignores non-finite points', () => {
    const res = fitLinear([
      [0, 1],
      [Number.NaN, 5],
      [1, Number.POSITIVE_INFINITY],
      [2, 5],
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.coefficients[0]).toBeCloseTo(1, 10);
    expect(res.coefficients[1]).toBeCloseTo(2, 10);
  });
});

describe('fitPolynomial', () => {
  it('recovers an exact quadratic with R² === 1', () => {
    // y = 2 - 3x + x^2
    const pts: DataPoint[] = [-2, -1, 0, 1, 2, 3].map((x) => [x, 2 - 3 * x + x * x]);
    const res = fitPolynomial(pts, 2);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.degree).toBe(2);
    expect(res.coefficients[0]).toBeCloseTo(2, 8);
    expect(res.coefficients[1]).toBeCloseTo(-3, 8);
    expect(res.coefficients[2]).toBeCloseTo(1, 8);
    expect(res.rSquared).toBe(1);
    expect(res.predict(5)).toBeCloseTo(12, 8);
  });

  it('recovers an exact cubic on shifted x values', () => {
    // y = 1 + 0.5x - x^2 + 0.25x^3
    const pts: DataPoint[] = [10, 11, 12, 13, 14, 15].map((x) => [x, 1 + 0.5 * x - x * x + 0.25 * x * x * x]);
    const res = fitPolynomial(pts, 3);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rSquared).toBeCloseTo(1, 8);
    expect(res.predict(12.5)).toBeCloseTo(1 + 0.5 * 12.5 - 12.5 * 12.5 + 0.25 * 12.5 ** 3, 5);
  });

  it('rejects insufficient points, duplicate x, and invalid degrees', () => {
    const twoPts: DataPoint[] = [
      [0, 1],
      [1, 2],
    ];
    expect(fitPolynomial(twoPts, 2).ok).toBe(false);
    expect(
      fitPolynomial(
        [
          [0, 1],
          [0, 2],
          [1, 3],
        ],
        2,
      ).ok,
    ).toBe(false);
    expect(fitPolynomial(twoPts, 0).ok).toBe(false);
    expect(fitPolynomial(twoPts, 6).ok).toBe(false);
    expect(fitPolynomial(twoPts, 2.5).ok).toBe(false);
  });
});

describe('formatEquation & seriesPoints', () => {
  it('formats zero and multi-term equations cleanly', () => {
    expect(formatEquation([0, 0])).toBe('y = 0');
    expect(formatEquation([2, -3, 1])).toBe('y = x² - 3x + 2');
  });

  it('filters non-finite pairs in seriesPoints', () => {
    expect(seriesPoints([0, 1, 2], [3, Number.NaN, 5])).toEqual([
      [0, 3],
      [2, 5],
    ]);
  });
});
