import { describe, expect, it } from 'vitest';

import { fillHeatmapImage } from './grid';
import type { Body } from './nbody';
import {
  advanceCellAges,
  boidSpeedColor,
  cellAgeColor,
  computeCenterOfMass,
  DEFAULT_VIEW,
  isStarBody,
  lerpCameraTarget,
  panViewBy,
  parseHexRgb01,
  predPreyColor,
  resolveCameraFollowTarget,
  shouldShowGridlines,
  writeTrailColorRamp,
  zoomViewAt,
} from './visual-helpers';

const body = (name: string, mass: number, x = 0, y = 0, z = 0): Body => ({
  name,
  mass,
  x,
  y,
  z,
  vx: 0,
  vy: 0,
  vz: 0,
  color: '#facc15',
  radius: 1,
});

describe('parseHexRgb01', () => {
  it('parses 6-digit and 3-digit hex strings', () => {
    expect(parseHexRgb01('#ff0080')[0]).toBeCloseTo(1);
    expect(parseHexRgb01('#ff0080')[1]).toBeCloseTo(0);
    expect(parseHexRgb01('#ff0080')[2]).toBeCloseTo(128 / 255);
    expect(parseHexRgb01('#0f0')).toEqual([0, 1, 0]);
  });

  it('falls back to white on malformed input', () => {
    expect(parseHexRgb01('not-a-color')).toEqual([1, 1, 1]);
  });
});

describe('writeTrailColorRamp', () => {
  it('fades monotonically from dark tail to bright head', () => {
    const out = new Float32Array(5 * 3);
    const written = writeTrailColorRamp(out, 5, '#38bdf8');
    expect(written).toBe(5);
    // Tail starts at 0.
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(0);
    expect(out[2]).toBe(0);
    // Head is brightest.
    expect(out[12]!).toBeGreaterThan(out[9]!);
    expect(out[14]!).toBeGreaterThan(out[11]!);
    expect(out[14]!).toBeLessThanOrEqual(1);
  });

  it('handles 0 and 1 point buffers safely', () => {
    const out = new Float32Array(3);
    expect(writeTrailColorRamp(out, 0, '#ffffff')).toBe(0);
    expect(writeTrailColorRamp(out, 1, '#ff0000')).toBe(1);
    expect(out[0]).toBeCloseTo(1);
  });
});

describe('isStarBody', () => {
  it('identifies the dominant mass as a star and lower masses as planets', () => {
    const bodies = [body('Sun', 1000), body('Earth', 1), body('Moon', 0.01)];
    expect(isStarBody(bodies, 0)).toBe(true);
    expect(isStarBody(bodies, 1)).toBe(false);
    expect(isStarBody(bodies, 2)).toBe(false);
  });
});

describe('camera follow helpers', () => {
  it('computes mass-weighted centre of mass', () => {
    const bodies = [body('A', 3, 0, 0, 0), body('B', 1, 4, 8, 12)];
    const positions = new Float32Array([0, 0, 0, 4, 8, 12]);
    expect(computeCenterOfMass(bodies, positions)).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('resolves none, com, and specific body index targets', () => {
    const bodies = [body('A', 1), body('B', 3)];
    const positions = new Float32Array([0, 0, 0, 4, 0, 0]);
    expect(resolveCameraFollowTarget('none', bodies, positions)).toBeNull();
    expect(resolveCameraFollowTarget('com', bodies, positions)).toEqual({ x: 3, y: 0, z: 0 });
    expect(resolveCameraFollowTarget(1, bodies, positions)).toEqual({ x: 4, y: 0, z: 0 });
    expect(resolveCameraFollowTarget(5, bodies, positions)).toBeNull();
  });

  it('lerps smoothly and clamps alpha to [0, 1]', () => {
    expect(lerpCameraTarget({ x: 0, y: 0, z: 0 }, { x: 10, y: 20, z: 30 }, 0.5)).toEqual({ x: 5, y: 10, z: 15 });
    expect(lerpCameraTarget({ x: 0, y: 0, z: 0 }, { x: 10, y: 20, z: 30 }, 2)).toEqual({ x: 10, y: 20, z: 30 });
  });
});

describe('agent palettes', () => {
  it('maps boid speed into valid [0, 1] RGB triples', () => {
    const slow = boidSpeedColor(0);
    const fast = boidSpeedColor(1);
    for (const c of [...slow, ...fast]) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1);
    }
    expect(fast[0]).toBeGreaterThan(slow[0]);
  });

  it('produces distinct predator and prey colours modulated by energy', () => {
    const prey = predPreyColor(false, 1);
    const pred = predPreyColor(true, 1);
    expect(prey[1]).toBeGreaterThan(prey[0]);
    expect(pred[0]).toBeGreaterThan(pred[1]);
  });
});

describe('automata heatmap and viewport mapping', () => {
  it('maps newborn cells brighter than long-lived cells and dead cells to dark slate', () => {
    const dead = cellAgeColor(0);
    const newborn = cellAgeColor(1);
    const old = cellAgeColor(64);
    expect(dead[0] + dead[1] + dead[2]).toBeLessThan(100);
    expect(newborn[0] + newborn[1] + newborn[2]).toBeGreaterThan(old[0] + old[1] + old[2]);
  });

  it('advances cell ages and writes heatmap pixels', () => {
    const ages = new Uint16Array(3);
    advanceCellAges(ages, [1, 0, 1], 3);
    advanceCellAges(ages, [1, 1, 0], 3);
    expect(Array.from(ages)).toEqual([2, 1, 0]);
    const img = { data: new Uint8ClampedArray(3 * 4) };
    fillHeatmapImage(img, ages, 3, cellAgeColor);
    expect(img.data[3]).toBe(255);
    expect(img.data[4]).toBe(224); // newborn R
  });

  it('zooms around pointer anchor, pans by delta, and gates gridlines by zoom', () => {
    const zoomed = zoomViewAt(DEFAULT_VIEW, 2, 100, -50);
    expect(zoomed.zoom).toBe(2);
    expect(zoomed.x).toBe(-100);
    expect(zoomed.y).toBe(50);
    const panned = panViewBy(zoomed, 20, -10);
    expect(panned).toEqual({ zoom: 2, x: -80, y: 40 });
    expect(shouldShowGridlines(true, 2)).toBe(false);
    expect(shouldShowGridlines(true, 4)).toBe(true);
    expect(shouldShowGridlines(false, 8)).toBe(false);
  });
});
