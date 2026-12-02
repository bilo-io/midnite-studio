// @vitest-environment node
// vitest: the 3D review layers' placement (Phase 145 Themes C, D, F, E) — pure data, no three.
import { diffLevels, diffOverlayItems, OVERLAY_DASH } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { addObject, createEditState } from '../level-edit-model';
import { measure, measureLabel3d } from '../level-measure';
import { buildBlankLevel } from '../new-scene-model';
import type { CameraPose } from './camera-transition';
import { cameraFootprint } from './level-footprint';
import { dashMetres, diffBoxes3d, GHOST_SIZE, pinMarkers3d, pinScale, rulerDistances, rulerEnds, rulerPath } from './level-review';
import { levelWorldItems } from './level-world';

/** A tilted orbit over the level's middle. */
const CAMERA_ORBIT_FOR_TEST: CameraPose = { target: [20, 0, 20], span: 30, pitch: (55 * Math.PI) / 180, yaw: 0, fov: 50 };
/** 40 × 40 tiles of 32 px, one metre a tile. */
const base = () => buildBlankLevel({ width: 40, height: 40, tilewidth: 32, tileheight: 32, orientation: 'orthogonal', baseLayer: null });
const flat = () => 0;
const hill = (x: number, z: number) => x / 10 + z / 20;

function twoVersions() {
  let s = createEditState(base());
  const layer = s.level.layers[0]!.id!;
  s = addObject(s, layer, { type: 'prop', x: 64, y: 64 });
  s = addObject(s, layer, { type: 'prop', x: 160, y: 160 });
  const before = s.level;
  // Move the second prop, add a third, remove the first.
  const after = {
    ...before,
    layers: before.layers.map((l) => ({
      ...l,
      objects: (l.objects ?? []).filter((o) => o.x !== 64).map((o) => (o.x === 160 ? { ...o, x: 320 } : o)).concat([{ ...(l.objects ?? [])[0]!, id: 99, x: 480, y: 480 }]),
    })),
  };
  return { before, after };
}

describe('diffBoxes3d (C)', () => {
  it('draws one box per diff item, in the kind\'s dash, with a ghost for the removed', () => {
    const { before, after } = twoVersions();
    const items = diffOverlayItems(diffLevels(before, after));
    const world = levelWorldItems(after);
    const { boxes, arrows } = diffBoxes3d(items, world, after, flat);
    expect(boxes.map((b) => b.kind).sort()).toEqual(['added', 'moved', 'removed']);
    const removed = boxes.find((b) => b.kind === 'removed')!;
    expect(removed.size).toEqual([GHOST_SIZE, GHOST_SIZE, GHOST_SIZE]);
    expect(removed.position[0]).toBeCloseTo(2); // 64 px at one metre per tile
    expect(removed.filled && boxes.find((b) => b.kind === 'added')!.filled).toBe(true);
    expect(boxes.find((b) => b.kind === 'moved')!.filled).toBe(false);
    expect(arrows).toHaveLength(1);
    expect(arrows[0]!.from[0]).toBeCloseTo(5);
    expect(arrows[0]!.to[0]).toBeCloseTo(10);
  });

  it('keeps the strokes distinct without colour (the same dashes as the plan)', () => {
    expect(dashMetres('added')).toBeNull();
    const dashes = (['removed', 'moved', 'changed'] as const).map((k) => JSON.stringify(dashMetres(k)));
    expect(new Set(dashes).size).toBe(3);
    expect(OVERLAY_DASH.removed.length).toBeGreaterThan(1);
  });

  it('lifts a ghost onto the terrain', () => {
    const { before, after } = twoVersions();
    const { boxes } = diffBoxes3d(diffOverlayItems(diffLevels(before, after)), levelWorldItems(after), after, hill);
    const removed = boxes.find((b) => b.kind === 'removed')!;
    expect(removed.position[1]).toBeCloseTo(hill(2, 2) + GHOST_SIZE / 2);
  });

  it('is empty without a diff', () => {
    expect(diffBoxes3d([], [], base(), flat)).toEqual({ boxes: [], arrows: [] });
  });
});

describe('pinMarkers3d (D)', () => {
  it('stands a pin on the ground, and on top of the object it follows', () => {
    const { after } = twoVersions();
    const world = levelWorldItems(after);
    const target = world[0]!;
    const [free, stuck] = pinMarkers3d(
      [
        { id: 'a', at: { x: 32, y: 64 }, resolved: false },
        { id: 'b', at: { x: 0, y: 0 }, resolved: true, objectId: target.sel.objectId },
      ],
      world,
      after,
      hill,
    );
    expect(free!.position).toEqual([1, hill(1, 2), 2]);
    expect(stuck!.position[1]).toBeCloseTo(target.position[1] + target.size[1]);
    expect(stuck!.resolved).toBe(true);
  });

  it('keeps a steady size on screen, clamped', () => {
    expect(pinScale(0)).toBe(0.4);
    expect(pinScale(100)).toBeCloseTo(3.5);
    expect(pinScale(1e6)).toBe(40);
  });
});

describe('the 3D ruler (F)', () => {
  const level = base();
  it('measures the straight distance with the horizontal one in brackets', () => {
    const r = { from: { x: 0, y: 0 }, to: { x: 128, y: 0 }, fromH: 0, toH: 3 };
    const { a, b } = rulerEnds(r, level, flat);
    expect(rulerDistances(a, b)).toEqual({ straight: 5, horizontal: 4, rise: 3 });
    expect(measureLabel3d(measure(level, r.from, r.to), 3)).toBe('5 m (4 m flat) · 4 tiles · 0°');
  });

  it('takes the ground height under an end that has no hit height', () => {
    const { a, b } = rulerEnds({ from: { x: 0, y: 0 }, to: { x: 320, y: 0 } }, level, hill);
    expect(a[1]).toBe(0);
    expect(b[1]).toBeCloseTo(1);
  });

  it('lies on the terrain between its ends', () => {
    const path = rulerPath([0, 0, 0], [20, 2, 0], hill, 0.1);
    expect(path.length).toBeGreaterThan(2);
    expect(path[0]).toEqual([0, 0.1, 0]);
    expect(path[5]![1]).toBeCloseTo(hill(path[5]![0], 0) + 0.1);
    expect(path[path.length - 1]).toEqual([20, 2.1, 0]);
  });
});

describe('cameraFootprint (E)', () => {
  it('looks straight down at a rectangle centred on the focus', () => {
    const quad = cameraFootprint({ target: [10, 0, 10], span: 20, pitch: Math.PI / 2 - 1e-4, yaw: 0, fov: 2 }, 2, 0, 1000);
    const xs = quad.map((p) => p[0]), zs = quad.map((p) => p[1]);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(10, 1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(40, 0);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(20, 0);
    // Plan "up" is -Z: the first corner is the top left.
    expect(quad[0]![1]).toBeLessThan(quad[3]![1]);
    expect(quad[0]![0]).toBeLessThan(quad[1]![0]);
  });

  it('is cut at the reach when the camera sees past the horizon', () => {
    const quad = cameraFootprint({ ...CAMERA_ORBIT_FOR_TEST, pitch: 0.1 }, 1.6, 0, 500);
    const eye = [CAMERA_ORBIT_FOR_TEST.target[0]!, CAMERA_ORBIT_FOR_TEST.target[2]!];
    for (const p of quad.slice(0, 2)) expect(Math.hypot(p[0] - eye[0]!, p[1] - eye[1]!)).toBeLessThanOrEqual(500 + CAMERA_ORBIT_FOR_TEST.span * 4);
    expect(quad.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))).toBe(true);
  });

  it('turns with the yaw', () => {
    const a = cameraFootprint({ ...CAMERA_ORBIT_FOR_TEST, yaw: 0 }, 1.6, 0, 400);
    const b = cameraFootprint({ ...CAMERA_ORBIT_FOR_TEST, yaw: Math.PI / 2 }, 1.6, 0, 400);
    expect(a[0]).not.toEqual(b[0]);
  });
});
