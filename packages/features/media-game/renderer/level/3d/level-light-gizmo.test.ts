// Phase 144 Theme D: range handle maths. vitest/jsdom: pure numbers.
import { describe, expect, it } from 'vitest';

import { lightIndices, rangeFromRay } from './level-light-gizmo';

describe('rangeFromRay', () => {
  it('D1 a ray through 8 m from the light reads 8', () => {
    // Looking straight down at x = 8 above the light's plane.
    expect(rangeFromRay([8, 10, 0], [0, -1, 0], [0, 2, 0])).toBe(8);
  });
  it('snaps to half a metre and never goes below it', () => {
    expect(rangeFromRay([7.8, 10, 0], [0, -1, 0], [0, 2, 0])).toBe(8);
    expect(rangeFromRay([0.01, 10, 0], [0, -1, 0], [0, 2, 0])).toBe(0.5);
  });
  it('is null for a ray parallel to or leaving the plane', () => {
    expect(rangeFromRay([0, 10, 0], [1, 0, 0], [0, 2, 0])).toBeNull();
    expect(rangeFromRay([0, 10, 0], [0, 1, 0], [0, 2, 0])).toBeNull();
  });
});

describe('lightIndices', () => {
  it('selected lights first, capped', () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ type: i === 3 ? 'prop' : 'light' }));
    expect(lightIndices(items, [5]).slice(0, 2)).toEqual([5, 0]);
    expect(lightIndices(items, [], 8)).toHaveLength(8);
  });
});
