import { describe, expect, it } from 'vitest';

import { measure, measureLabel, snapAngle } from './level-measure';

const LEVEL = { tilewidth: 32, tileheight: 32, orientation: 'orthogonal' as const, properties: [{ name: 'midnite.metresPerTile', type: 'float' as const, value: 2 }] };

describe('measure', () => {
  it('reports consistent units for a 32 px, 2 m/tile level (F1)', () => {
    const m = measure(LEVEL, { x: 0, y: 0 }, { x: 64, y: 0 });
    expect(m.pixels).toBe(64);
    expect(m.tiles).toBe(2);
    expect(m.metres).toBe(4);
    expect(m.angle).toBe(0);
    const d = measure(LEVEL, { x: 32, y: 32 }, { x: 64, y: 64 });
    expect(d.tiles).toBeCloseTo(Math.SQRT2);
    expect(d.metres).toBeCloseTo(2 * Math.SQRT2);
    expect(d.metres).toBeCloseTo(d.tiles * 2);
    expect(d.angle).toBeCloseTo(45);
  });

  it('labels all three units', () => {
    expect(measureLabel(measure(LEVEL, { x: 0, y: 0 }, { x: 0, y: 32 }))).toBe('2 m · 1 tiles · 32 px · 90°');
  });
});

describe('snapAngle', () => {
  it('snaps to multiples of 45 degrees and keeps the length (F2)', () => {
    const from = { x: 10, y: 10 };
    for (const to of [{ x: 100, y: 20 }, { x: 60, y: 90 }, { x: -30, y: 70 }, { x: 5, y: -80 }, { x: 77, y: 31 }]) {
      const s = snapAngle(from, to);
      const m = measure(LEVEL, from, s);
      expect(Math.min(m.angle % 45, 45 - (m.angle % 45))).toBeLessThan(1e-6);
      expect(m.pixels).toBeCloseTo(Math.hypot(to.x - from.x, to.y - from.y));
    }
  });

  it('leaves a zero-length ruler alone', () => {
    expect(snapAngle({ x: 1, y: 1 }, { x: 1, y: 1 })).toEqual({ x: 1, y: 1 });
  });
});
