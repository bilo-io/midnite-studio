import { describe, expect, it } from 'vitest';

import { minimapLayout, mapToMinimap, minimapToMap, viewCentredOn, viewportMapRect } from './level-minimap-model';
import { screenToMap } from './level-view';

const BOUNDS = { minX: -100, minY: 0, maxX: 900, maxY: 500 };

describe('minimap mapping', () => {
  it('round-trips a map point through the minimap', () => {
    const l = minimapLayout(BOUNDS);
    const back = minimapToMap(l, mapToMinimap(l, { x: 300, y: 200 }).x, mapToMinimap(l, { x: 300, y: 200 }).y);
    expect(back.x).toBeCloseTo(300);
    expect(back.y).toBeCloseTo(200);
  });

  it('a click centres the plan view on that point (E1)', () => {
    const l = minimapLayout(BOUNDS);
    const size = { width: 640, height: 400 };
    const view = { zoom: 2, x: 30, y: -10 };
    const at = minimapToMap(l, ...(Object.values(mapToMinimap(l, { x: 500, y: 100 })) as [number, number]));
    const next = viewCentredOn(view, size, at);
    expect(next.zoom).toBe(2);
    const centre = screenToMap(next, size.width / 2, size.height / 2);
    expect(centre.x).toBeCloseTo(500);
    expect(centre.y).toBeCloseTo(100);
  });

  it('clamps a click in the margin to the level edge', () => {
    const l = minimapLayout(BOUNDS);
    expect(minimapToMap(l, -50, -50)).toEqual({ x: BOUNDS.minX, y: BOUNDS.minY });
    expect(minimapToMap(l, 9999, 9999)).toEqual({ x: BOUNDS.maxX, y: BOUNDS.maxY });
  });

  it('the viewport rectangle is what the canvas shows', () => {
    expect(viewportMapRect({ zoom: 2, x: -40, y: -20 }, { width: 200, height: 100 })).toEqual({ x: 20, y: 10, width: 100, height: 50 });
  });

  it('fits the whole level inside the box', () => {
    const l = minimapLayout(BOUNDS, { width: 168, height: 112 });
    const a = mapToMinimap(l, { x: BOUNDS.minX, y: BOUNDS.minY }), b = mapToMinimap(l, { x: BOUNDS.maxX, y: BOUNDS.maxY });
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(b.x).toBeLessThanOrEqual(168);
    expect(b.y).toBeLessThanOrEqual(112);
  });
});
