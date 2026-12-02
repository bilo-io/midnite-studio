// vitest/node: the pure edit model — tiles, objects, layers, undo, serialise, snapping.
import { levelEntityToWorld, parseGameLevel } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { blankLevel3d } from './test-helpers';

import {
  DEFAULT_SIZE_Y,
  UNDO_LIMIT,
  addLayer,
  addObject,
  addPathPoint,
  addSpawner,
  activeFloor,
  ghostedLayerIds,
  stepActiveFloor,
  moveObjectToSection,
  setLevelTimeOfDay,
  setLevelTimeScale,
  setLevelWeather,
  setMapProps,
  resetLevelEnvironment,
  applyAgentOps,
  beginStroke,
  cellCentre,
  createEditState,
  deleteObject,
  endStroke,
  erase,
  fillRect,
  finishPath,
  mapPointToObject,
  moveObject,
  objectToMapPoint,
  paint,
  pick,
  redo,
  removeProperty,
  renameLayer,
  rotateObject,
  rotationToward,
  serialise,
  setObjectField,
  setOptionalNumber,
  setOptionalText,
  setProperty,
  setActiveLayer,
  setVolume,
  drawSpawner,
  snapRotation,
  toEditLevel,
  toggleVisible,
  undo,
  markSaved,
  type EditLevel,
} from './level-edit-model';
import { buildBlankLevel } from './new-scene-model';

const blank = (): EditLevel => buildBlankLevel({ width: 4, height: 3, tilewidth: 32, tileheight: 32, orientation: 'orthogonal', baseLayer: 'ground' });
const state = () => createEditState({ ...blank(), editorsettings: { keep: 'me' }, layers: blank().layers.map((l) => ({ ...l, custom: 1 })) } as EditLevel);

describe('tiles', () => {
  it('paints, erases and fills a rectangle into the right data cells', () => {
    let s = state();
    s = paint(s, 1, [{ x: 1, y: 0 }, { x: 3, y: 2 }], 5);
    expect(s.level.layers[0]!.data).toEqual([0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5]);
    s = erase(s, 1, [{ x: 1, y: 0 }]);
    expect(s.level.layers[0]!.data![1]).toBe(0);
    s = fillRect(s, 1, { x: 2, y: 1 }, { x: 0, y: 0 }, 7);
    expect(s.level.layers[0]!.data).toEqual([7, 7, 7, 0, 7, 7, 7, 0, 0, 0, 0, 5]);
    expect(pick(s, 1, { x: 1, y: 1 })).toBe(7);
    expect(pick(s, 1, { x: 9, y: 9 })).toBe(0);
  });

  it('ignores off-map cells and writes that change nothing', () => {
    const s = state();
    expect(paint(s, 1, [{ x: -1, y: 0 }, { x: 4, y: 0 }], 3)).toBe(s);
    expect(erase(s, 1, [{ x: 0, y: 0 }])).toBe(s);
    expect(paint(s, 3, [{ x: 0, y: 0 }], 3)).toBe(s); // an object layer
  });

  it('shares unchanged layers (structural sharing)', () => {
    const s = state();
    const next = paint(s, 1, [{ x: 0, y: 0 }], 2);
    expect(next.level.layers[1]).toBe(s.level.layers[1]);
    expect(next.level.layers[0]).not.toBe(s.level.layers[0]);
  });
});

describe('undo and redo', () => {
  it('round-trips, and a redo is dropped by a new edit', () => {
    let s = state();
    s = paint(s, 1, [{ x: 0, y: 0 }], 2);
    s = paint(s, 1, [{ x: 1, y: 0 }], 2);
    expect(s.dirty).toBe(true);
    s = undo(s);
    expect(s.level.layers[0]!.data![1]).toBe(0);
    s = redo(s);
    expect(s.level.layers[0]!.data![1]).toBe(2);
    s = undo(undo(s));
    expect(s.dirty).toBe(false);
    s = paint(s, 1, [{ x: 2, y: 2 }], 4);
    expect(s.future).toHaveLength(0);
    expect(redo(s)).toBe(s);
  });

  it('caps the stack at 100 and drops the oldest', () => {
    let s = state();
    for (let i = 1; i <= UNDO_LIMIT + 20; i += 1) s = paint(s, 1, [{ x: i % 4, y: 0 }], i);
    expect(s.past).toHaveLength(UNDO_LIMIT);
    for (let i = 0; i < UNDO_LIMIT + 5; i += 1) s = undo(s);
    expect(s.past).toHaveLength(0);
  });

  it('folds a stroke into one undo step', () => {
    let s = beginStroke(state());
    s = paint(s, 1, [{ x: 0, y: 0 }], 2);
    s = paint(s, 1, [{ x: 1, y: 0 }], 2);
    s = paint(s, 1, [{ x: 2, y: 0 }], 2);
    s = endStroke(s);
    expect(s.past).toHaveLength(1);
    expect(undo(s).level.layers[0]!.data!.slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('is clean again after saving, dirty after the next edit', () => {
    let s = paint(state(), 1, [{ x: 0, y: 0 }], 2);
    s = markSaved(s);
    expect(s.dirty).toBe(false);
    s = undo(s);
    expect(s.dirty).toBe(true);
    s = redo(s);
    expect(s.dirty).toBe(false);
  });
});

describe('objects', () => {
  it('numbers objects from nextobjectid and bumps it', () => {
    let s = state();
    expect(s.level.nextobjectid).toBe(2);
    s = addObject(s, 3, { type: 'enemy', x: 48, y: 48 });
    s = addObject(s, 3, { type: 'pickup', x: 16, y: 16, name: 'coin' });
    const objects = s.level.layers[2]!.objects!;
    expect(objects.map((o) => o.id)).toEqual([1, 2, 3]);
    expect(s.level.nextobjectid).toBe(4);
    expect(objects[2]).toMatchObject({ name: 'coin', type: 'pickup', point: true });
    expect(s.selection).toEqual({ layerId: 3, objectId: 3 });
  });

  it('moves, edits fields, and deletes (clearing the selection)', () => {
    let s = addObject(state(), 3, { type: 'enemy', x: 48, y: 48 });
    const sel = s.selection!;
    s = moveObject(s, sel, 80, 16);
    s = setObjectField(s, sel, 'name', 'grunt');
    s = setObjectField(s, sel, 'width', 32);
    const o = s.level.layers[2]!.objects![1]!;
    expect(o).toMatchObject({ x: 80, y: 16, name: 'grunt', width: 32 });
    expect(o.point).toBeUndefined();
    expect(setObjectField(s, sel, 'x', Number.NaN)).toBe(s);
    s = deleteObject(s, sel);
    expect(s.level.layers[2]!.objects).toHaveLength(1);
    expect(s.selection).toBeNull();
  });

  it('sets typed properties, rejects bad numbers, and removes them', () => {
    let s = addObject(state(), 3, { type: 'enemy', x: 1, y: 1 });
    const sel = s.selection!;
    s = setProperty(s, sel, 'hp', 'int', '12.7');
    s = setProperty(s, sel, 'speed', 'float', '1.5');
    s = setProperty(s, sel, 'boss', 'bool', 'true');
    s = setProperty(s, sel, 'tag', 'string', 'x');
    expect(s.level.layers[2]!.objects![1]!.properties).toEqual([
      { name: 'hp', type: 'int', value: 12 },
      { name: 'speed', type: 'float', value: 1.5 },
      { name: 'boss', type: 'bool', value: true },
      { name: 'tag', type: 'string', value: 'x' },
    ]);
    expect(setProperty(s, sel, 'hp', 'int', 'abc')).toBe(s);
    s = removeProperty(s, sel, 'tag');
    expect(s.level.layers[2]!.objects![1]!.properties).toHaveLength(3);
    s = setProperty(s, 'map', 'midnite.note', 'string', 'hi');
    expect(s.level.properties!.at(-1)).toEqual({ name: 'midnite.note', type: 'string', value: 'hi' });
  });
});

describe('layers', () => {
  it('adds, renames and toggles layers', () => {
    let s = addLayer(state(), 'tile', 'decor');
    expect(s.level.layers.at(-1)).toMatchObject({ id: 4, type: 'tilelayer', name: 'decor' });
    expect(s.level.layers.at(-1)!.data).toHaveLength(12);
    expect(s.activeLayerId).toBe(4);
    s = addLayer(s, 'object', 'zones');
    expect(s.level.layers.at(-1)).toMatchObject({ id: 5, type: 'objectgroup', objects: [] });
    expect(s.level.nextlayerid).toBe(6);
    s = renameLayer(s, 4, 'props');
    expect(s.level.layers[3]!.name).toBe('props');
    expect(renameLayer(s, 4, '  ')).toBe(s);
    s = toggleVisible(s, 4);
    expect(s.level.layers[3]!.visible).toBe(false);
    s = toggleVisible(s, 4);
    expect(s.level.layers[3]!.visible).toBe(true);
  });

  it('gives hand-written layers without ids stable ids', () => {
    const s = createEditState({ ...blank(), layers: blank().layers.map(({ id: _id, ...l }) => l as never), nextlayerid: undefined });
    expect(s.level.layers.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(s.dirty).toBe(false);
  });
});

describe('serialise', () => {
  it('keeps every field it did not touch and still parses as a level', () => {
    let s = state();
    s = paint(s, 1, [{ x: 0, y: 0 }], 2);
    s = addObject(s, 3, { type: 'exit', x: 16, y: 16 });
    const out = serialise(s);
    expect((out as Record<string, unknown>).editorsettings).toEqual({ keep: 'me' });
    expect((out.layers[0] as Record<string, unknown>).custom).toBe(1);
    expect(parseGameLevel(out).ok).toBe(true);
  });

  it('adds nextobjectid when the file had none', () => {
    const { nextobjectid: _n, ...rest } = blank();
    const out = serialise(createEditState(rest as EditLevel));
    expect(out.nextobjectid).toBe(2);
  });
});

describe('toEditLevel', () => {
  it('accepts a map and refuses what is not one', () => {
    expect(toEditLevel(blank())).not.toBeNull();
    expect(toEditLevel(null)).toBeNull();
    expect(toEditLevel({ type: 'map' })).toBeNull();
    expect(toEditLevel({ ...blank(), orientation: 'hexagonal' })).toBeNull();
  });
});

describe('geometry', () => {
  it('snaps to cell centres on both orientations and round-trips map points', () => {
    const ortho = blank();
    expect(cellCentre(ortho, { x: 1, y: 2 })).toEqual({ x: 48, y: 80 });
    const iso = { orientation: 'isometric' as const, height: 5, tilewidth: 64, tileheight: 32 };
    const c = cellCentre(iso, { x: 2, y: 3 });
    expect(c).toEqual({ x: 80, y: 112 });
    const back = mapPointToObject(iso, objectToMapPoint(iso, c.x, c.y).x, objectToMapPoint(iso, c.x, c.y).y);
    expect(back.x).toBeCloseTo(c.x);
    expect(back.y).toBeCloseTo(c.y);
    expect(mapPointToObject(ortho, 10, 20)).toEqual({ x: 10, y: 20 });
  });
});

describe('3D placement (Phase 132 Theme E)', () => {
  const plan = () => createEditState(buildBlankLevel({ width: 20, height: 20, tilewidth: 32, tileheight: 32, orientation: 'orthogonal', baseLayer: null }));
  const objectsId = (s: ReturnType<typeof plan>) => s.level.layers.find((l) => l.type === 'objectgroup')!.id!;
  const last = (s: ReturnType<typeof plan>) => s.level.layers.find((l) => l.type === 'objectgroup')!.objects!.at(-1)!;
  const worldOf = (s: ReturnType<typeof plan>, o = last(s)) => levelEntityToWorld(o as never, s.level as never);

  it('turns degrees into Tiled rotation, clockwise from up, and snaps', () => {
    expect(rotationToward({ x: 0, y: 0 }, { x: 0, y: -10 })).toBe(0);
    expect(rotationToward({ x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(90);
    expect(rotationToward({ x: 0, y: 0 }, { x: 0, y: 10 })).toBeCloseTo(180);
    expect(rotationToward({ x: 0, y: 0 }, { x: -10, y: 0 })).toBeCloseTo(270);
    expect(snapRotation(52, 15)).toBe(45);
    expect(snapRotation(-10)).toBe(350);
    expect(snapRotation(370, 15)).toBe(15);
  });

  it('writes yaw as Tiled\'s own rotation; the kit yaw is its negation in radians', () => {
    let s = addObject(plan(), objectsId(plan()), { type: 'prop', x: 320, y: 320 });
    s = rotateObject(s, s.selection!, 90);
    expect(last(s).rotation).toBe(90);
    expect(worldOf(s).yaw).toBeCloseTo(-Math.PI / 2);
  });

  it('rotates a footprint about its centre, so its world position does not move', () => {
    let s = plan();
    s = setVolume(s, objectsId(s), { x: 64, y: 96 }, { x: 192, y: 160 });
    const before = worldOf(s).position;
    for (const deg of [30, 90, 200]) {
      s = rotateObject(s, s.selection!, deg);
      const after = worldOf(s).position;
      expect(after[0]).toBeCloseTo(before[0]);
      expect(after[2]).toBeCloseTo(before[2]);
    }
  });

  it('snaps a rotation to the step and is one undo step', () => {
    let s = addObject(plan(), objectsId(plan()), { type: 'prop', x: 10, y: 10 });
    const done = s.past.length;
    s = rotateObject(s, s.selection!, 52, 15);
    expect(last(s).rotation).toBe(45);
    expect(s.past).toHaveLength(done + 1);
    expect(rotateObject(s, s.selection!, 45, 15)).toBe(s);
    expect(last(undo(s)).rotation).toBe(0);
    expect(rotateObject(s, s.selection!, Number.NaN)).toBe(s);
  });

  it('drags a rectangle into a prop box with the default sizeY', () => {
    const s = setVolume(plan(), objectsId(plan()), { x: 192, y: 160 }, { x: 64, y: 96 });
    expect(last(s)).toMatchObject({ type: 'prop', x: 64, y: 96, width: 128, height: 64 });
    expect(last(s).properties).toEqual([{ name: 'sizeY', type: 'float', value: DEFAULT_SIZE_Y }]);
    expect(worldOf(s).size).toEqual([4, 3, 2]);
    expect(s.selection).toEqual({ layerId: objectsId(s), objectId: last(s).id });
    expect(parseGameLevel(serialise(s)).ok).toBe(true);
  });

  it('draws a spawner zone from a drag in either direction, as one undo step', () => {
    const s0 = plan();
    const s = drawSpawner(s0, objectsId(s0), { x: 192, y: 160 }, { x: 64, y: 96 }, 'pedestrians');
    const zone = s.level.layers.flatMap((l) => (l.type === 'objectgroup' ? l.objects : [])).at(-1)!;
    expect(zone).toMatchObject({ type: 'spawner', x: 64, y: 96, width: 128, height: 64 });
    expect(zone.properties).toEqual([{ name: 'spawns', type: 'string', value: 'pedestrians' }, { name: 'density', type: 'float', value: 1 }]);
    expect(undo(s).level).toEqual(s0.level);
    expect(drawSpawner(s0, objectsId(s0), { x: 5, y: 5 }, { x: 5, y: 99 })).toBe(s0);
  });

  it('makes no volume from a click or a line', () => {
    const s = plan();
    expect(setVolume(s, objectsId(s), { x: 5, y: 5 }, { x: 5, y: 5 })).toBe(s);
    expect(setVolume(s, objectsId(s), { x: 5, y: 5 }, { x: 99, y: 5 })).toBe(s);
  });

  it('collects path points, ignores a repeat, and finishes into a polyline relative to the first point', () => {
    let draft = addPathPoint([], { x: 100, y: 200 });
    draft = addPathPoint(draft, { x: 100, y: 200 });
    draft = addPathPoint(draft, { x: 164, y: 200 });
    draft = addPathPoint(draft, { x: 164, y: 264 });
    expect(draft).toHaveLength(3);
    const s0 = plan();
    const s = finishPath(s0, objectsId(s0), draft);
    expect(last(s)).toMatchObject({ type: 'path', x: 100, y: 200, polyline: [{ x: 0, y: 0 }, { x: 64, y: 0 }, { x: 64, y: 64 }] });
    expect(last(s).point).toBeUndefined();
    expect(last(undo(s)).type).toBe('spawn');
  });

  it('finishes no path from fewer than two points', () => {
    const s = plan();
    expect(finishPath(s, objectsId(s), [{ x: 1, y: 1 }])).toBe(s);
    expect(finishPath(s, objectsId(s), [])).toBe(s);
  });

  it('sets an optional number, and clearing it removes the property so the kit snaps to ground', () => {
    let s = addObject(plan(), objectsId(plan()), { type: 'prop', x: 320, y: 320 });
    s = setOptionalNumber(s, s.selection!, 'elevation', '2.5');
    expect(worldOf(s).position[1]).toBe(2.5);
    expect(setOptionalNumber(s, s.selection!, 'elevation', 'abc')).toBe(s);
    s = setOptionalNumber(s, s.selection!, 'elevation', '');
    expect(worldOf(s).position[1]).toBeNull();
    expect(last(s).properties ?? []).toEqual([]);
  });

  it('sets a text property (model, collider) and clears it when empty', () => {
    let s = addObject(plan(), objectsId(plan()), { type: 'prop', x: 0, y: 0 });
    s = setOptionalText(s, s.selection!, 'model', 'crate');
    s = setOptionalText(s, s.selection!, 'collider', 'none');
    expect(last(s).properties).toEqual([{ name: 'model', type: 'string', value: 'crate' }, { name: 'collider', type: 'string', value: 'none' }]);
    s = setOptionalText(s, s.selection!, 'model', '');
    expect(last(s).properties).toEqual([{ name: 'collider', type: 'string', value: 'none' }]);
  });
});

describe('multi-selection (Phase 137 Theme A)', async () => {
  const sel = await import('./level-edit-model');
  const plan = () => createEditState(buildBlankLevel({ width: 20, height: 20, tilewidth: 32, tileheight: 32, orientation: 'orthogonal', baseLayer: null }));
  /** Three objects: a (10..30), b (100..120) and c, a wide floor straddling x = 60. */
  const fixture = () => {
    let s = addLayer(plan(), 'object', 'fixture'); // a fresh layer: the blank level's own object layer is not empty
    const layerId = s.activeLayerId!;
    s = addObject(s, layerId, { type: 'prop', x: 10, y: 10, width: 20, height: 20 });
    s = addObject(s, layerId, { type: 'prop', x: 100, y: 100, width: 20, height: 20 });
    s = addObject(s, layerId, { type: 'prop', x: 0, y: 200, width: 100, height: 20 });
    return { s: sel.selectOnly(s, null), layerId, ref: (id: number) => ({ layerId, objectId: id }), ids: s.level.layers.find((l) => l.id === layerId)!.objects!.map((o) => o.id) };
  };
  const invariant = (s: ReturnType<typeof plan>) => {
    if (s.selection === null) expect(s.selected).toEqual([]);
    else expect(s.selected).toContainEqual(s.selection);
    if (s.selected.length === 0) expect(s.selection).toBeNull();
  };
  const positions = (s: ReturnType<typeof plan>, layerId: number) => s.level.layers.find((l) => l.id === layerId)!.objects!.map((o) => [o.x, o.y]);

  it('A1 starts empty; selectOnly sets one ref as primary', () => {
    const f = fixture();
    expect(createEditState(blank()).selected).toEqual([]);
    const s = sel.selectOnly(f.s, f.ref(f.ids[0]!));
    expect(s.selected).toEqual([f.ref(f.ids[0]!)]);
    expect(s.selection).toEqual(f.ref(f.ids[0]!));
    expect(sel.select(f.s, f.ref(f.ids[1]!)).selection).toEqual(f.ref(f.ids[1]!));
    expect(sel.selectOnly(s, null).selected).toEqual([]);
    expect(sel.selectOnly(f.s, null)).toBe(f.s);
  });

  it('A2 toggles: add makes primary, remove promotes the last remaining, the last removal clears', () => {
    const f = fixture();
    let s = sel.toggleSelected(f.s, f.ref(f.ids[0]!));
    s = sel.toggleSelected(s, f.ref(f.ids[1]!));
    s = sel.toggleSelected(s, f.ref(f.ids[2]!));
    expect(s.selection).toEqual(f.ref(f.ids[2]!));
    s = sel.toggleSelected(s, f.ref(f.ids[2]!));
    expect(s.selected).toHaveLength(2);
    expect(s.selection).toEqual(f.ref(f.ids[1]!));
    s = sel.toggleSelected(s, f.ref(f.ids[0]!)); // removing a non-primary keeps the primary
    expect(s.selection).toEqual(f.ref(f.ids[1]!));
    s = sel.toggleSelected(s, f.ref(f.ids[1]!));
    expect(s.selection).toBeNull();
    invariant(s);
  });

  it('addSelected appends, last added is primary, stale refs are skipped', () => {
    const f = fixture();
    let s = sel.selectOnly(f.s, f.ref(f.ids[0]!));
    s = sel.addSelected(s, [f.ref(f.ids[1]!), { layerId: f.layerId, objectId: 9999 }, f.ref(f.ids[0]!)]);
    expect(s.selected).toEqual([f.ref(f.ids[1]!), f.ref(f.ids[0]!)]);
    expect(s.selection).toEqual(f.ref(f.ids[0]!));
    expect(sel.addSelected(s, [{ layerId: f.layerId, objectId: 9999 }])).toBe(s);
  });

  it('A3 selectInRect takes only fully enclosed objects, in all three modes', () => {
    const f = fixture();
    const [a, b, c] = f.ids.map(f.ref) as [ReturnType<typeof f.ref>, ReturnType<typeof f.ref>, ReturnType<typeof f.ref>];
    const rect = { x: 0, y: 0, width: 150, height: 250 };
    const tight = { x: 0, y: 0, width: 60, height: 250 }; // cuts c (x 0..100) in half
    expect(sel.selectInRect(f.s, [f.layerId], tight, 'replace').selected).toEqual([a]);
    expect(sel.selectInRect(f.s, [f.layerId], rect, 'replace').selected).toEqual([a, b, c]);
    const withB = sel.selectOnly(f.s, b);
    expect(sel.selectInRect(withB, [f.layerId], tight, 'add').selected).toEqual([b, a]);
    expect(sel.selectInRect(withB, [f.layerId], tight, 'add').selection).toEqual(a);
    const both = sel.selectInRect(f.s, [f.layerId], { x: 0, y: 0, width: 150, height: 150 }, 'replace');
    expect(both.selected).toEqual([a, b]);
    expect(sel.selectInRect(both, [f.layerId], tight, 'toggle').selected).toEqual([b]);
    expect(sel.selectInRect(both, [f.layerId], { x: 500, y: 500, width: 5, height: 5 }, 'add')).toBe(both);
    expect(sel.selectInRect(both, [f.layerId], { x: 500, y: 500, width: 5, height: 5 }, 'replace').selected).toEqual([]);
    expect(sel.selectInRect(f.s, [], rect, 'replace').selected).toEqual([]);
    expect(sel.selectInRect(f.s, [f.layerId], rect, 'replace', (r) => r.objectId !== c.objectId).selected).toEqual([a, b]);
  });

  it('selectAllInLayer selects every object, last is primary', () => {
    const f = fixture();
    const s = sel.selectAllInLayer(f.s, f.layerId);
    expect(s.selected).toEqual(f.ids.map(f.ref));
    expect(s.selection).toEqual(f.ref(f.ids[2]!));
    expect(sel.selectAllInLayer(f.s, 9999)).toBe(f.s);
    const tile = f.s.level.layers.find((l) => l.type === 'tilelayer');
    if (tile) expect(sel.selectAllInLayer(f.s, tile.id!)).toBe(f.s);
  });

  it('selectedObjects resolves refs and skips stale ones', () => {
    const f = fixture();
    const s = { ...sel.selectAllInLayer(f.s, f.layerId), selected: [...f.ids.map(f.ref), { layerId: f.layerId, objectId: 9999 }] };
    expect(sel.selectedObjects(s).map((x) => x.object.id)).toEqual(f.ids);
  });

  it('A4 moveObjects is one undo step and undo restores positions with the selection intact', () => {
    const f = fixture();
    let s = sel.selectAllInLayer(f.s, f.layerId);
    const before = positions(s, f.layerId);
    const n = s.past.length;
    s = sel.moveObjects(s, s.selected, 5, -3);
    expect(s.past.length).toBe(n + 1);
    expect(positions(s, f.layerId)).toEqual(before.map(([x, y]) => [x! + 5, y! - 3]));
    s = undo(s);
    expect(positions(s, f.layerId)).toEqual(before);
    expect(s.selected).toHaveLength(3);
    invariant(s);
    expect(sel.nudgeObjects).toBe(sel.moveObjects);
    expect(sel.moveObjects(s, s.selected, 0, 0)).toBe(s);
    expect(sel.moveObjects(s, s.selected, NaN, 1)).toBe(s);
  });

  it('a group drag inside a stroke folds into one step', () => {
    const f = fixture();
    let s = beginStroke(sel.selectAllInLayer(f.s, f.layerId));
    const n = s.past.length;
    s = sel.moveObjects(s, s.selected, 1, 0);
    s = sel.moveObjects(s, s.selected, 1, 0);
    s = endStroke(s);
    expect(s.past.length).toBe(n + 1);
  });

  it('A5 deleteObjects is one undo step, and undo brings both back with both selected', () => {
    const f = fixture();
    const [a, b, c] = f.ids.map(f.ref) as [ReturnType<typeof f.ref>, ReturnType<typeof f.ref>, ReturnType<typeof f.ref>];
    let s = sel.selectAllInLayer(f.s, f.layerId);
    const n = s.past.length;
    s = sel.deleteObjects(s, [a, b]);
    expect(s.past.length).toBe(n + 1);
    expect(s.selected).toEqual([c]);
    expect(s.selection).toEqual(c);
    invariant(s);
    s = undo(s);
    expect(s.level.layers.find((l) => l.id === f.layerId)!.objects).toHaveLength(3);
    expect(s.selected).toEqual([c]); // selection is kept as it was; deleting did not select a or b
    const all = sel.deleteObjects(sel.selectAllInLayer(f.s, f.layerId), [a, b, c]);
    expect(all.selected).toEqual([]);
    expect(all.selection).toBeNull();
    expect(undo(all).selected).toEqual([]);
    expect(sel.deleteObjects(f.s, [{ layerId: f.layerId, objectId: 9999 }])).toBe(f.s);
  });

  it('A6 redo drops a ref whose object it removed, and the invariant holds', () => {
    const f = fixture();
    const [a, b] = f.ids.map(f.ref) as [ReturnType<typeof f.ref>, ReturnType<typeof f.ref>];
    let s = sel.selectOnly(f.s, a);
    s = sel.deleteObjects(s, [b]);
    s = undo(s); // b is back; selecting is not an undo step, so the redo stack survives
    s = sel.addSelected(s, [b]);
    expect(s.selected).toEqual([a, b]);
    s = redo(s); // redo deletes b again
    expect(s.selected).toEqual([a]);
    expect(s.selection).toEqual(a);
    invariant(s);
  });

  it('single-object ops keep selected in step', () => {
    const f = fixture();
    let s = sel.selectAllInLayer(f.s, f.layerId);
    s = sel.deleteObject(s, f.ref(f.ids[2]!));
    expect(s.selected).toHaveLength(2);
    invariant(s);
    s = addObject(s, f.layerId, { type: 'prop', x: 1, y: 1 });
    expect(s.selected).toHaveLength(1);
    expect(s.selection).toEqual(s.selected[0]);
    s = setActiveLayer(s, f.layerId);
    expect(s.selected).toEqual([]);
    expect(s.selection).toBeNull();
  });
});

describe('applyAgentOps (Phase 138 Theme F)', () => {
  it('F1: three ops are one undo step, and undo reverts all three', () => {
    const state = createEditState(blank());
    const layerId = state.level.layers.find((l) => l.type === 'objectgroup')?.id;
    const seeded = addObject(state, layerId!, { type: 'enemy', x: 0, y: 0 });
    const id = seeded.level.layers.flatMap((l) => l.objects ?? [])[0]!.id;
    const before = seeded.level;
    const { state: next, result } = applyAgentOps(
      seeded,
      [
        { op: 'add', entity: { type: 'pickup', x: 8, y: 8 } },
        { op: 'update', id, set: { x: 40 } },
        { op: 'add', entity: { type: 'exit', x: 16, y: 16 } },
      ],
      { unit: 'px', entityTypes: ['pickup', 'exit', 'enemy'], select: true },
    );
    expect(result.ok).toBe(true);
    expect(next.past.length).toBe(seeded.past.length + 1);
    expect(next.selected).toHaveLength(3);
    expect(undo(next).level).toBe(before);
  });

  it('a failing batch returns the state untouched', () => {
    const state = createEditState(blank());
    const { state: next, result } = applyAgentOps(state, [{ op: 'delete', id: 404 }], { unit: 'px', entityTypes: [] });
    expect(result.ok).toBe(false);
    expect(next).toBe(state);
  });
});

describe('level environment and spawners', () => {
  const base = () => createEditState(blankLevel3d() as EditLevel);
  const prop = (s: ReturnType<typeof base>, n: string) => s.level.properties?.find((p) => p.name === n);

  it('B1: a time slider drag through 20 values is one undo step', () => {
    let s = beginStroke(base());
    for (let i = 1; i <= 20; i++) s = setMapProps(s, { 'midnite.timeOfDay': i * 0.25 });
    s = endStroke(s);
    expect(s.past).toHaveLength(1);
    expect(prop(s, 'midnite.timeOfDay')?.value).toBe(5);
    expect(prop(undo(s), 'midnite.timeOfDay')).toBeUndefined();
  });

  it('B2: clearing the sun props is one step and a no-op when they are already absent', () => {
    let s = setMapProps(base(), { 'midnite.sunAzimuth': 90, 'midnite.sunElevation': 30 });
    expect(prop(s, 'midnite.sunElevation')).toMatchObject({ type: 'float', value: 30 });
    const before = s.past.length;
    s = setMapProps(s, { 'midnite.sunAzimuth': null, 'midnite.sunElevation': null });
    expect(s.past.length).toBe(before + 1);
    expect(prop(s, 'midnite.sunAzimuth')).toBeUndefined();
    expect(setMapProps(s, { 'midnite.sunAzimuth': null })).toBe(s);
  });

  it('B3: reset removes every environment prop, the #1652 ones included, in one step', () => {
    let s = setLevelWeather(base(), 'rain');
    s = setLevelTimeOfDay(s, '18');
    s = setMapProps(s, { 'midnite.sky': 'dusk', 'midnite.fog': true, 'midnite.fogNear': 10, 'midnite.fogFar': 50, 'midnite.post': 'soft', 'midnite.sunAzimuth': 1, 'midnite.sunElevation': 2 });
    const before = s.past.length;
    const r = resetLevelEnvironment(s);
    expect(r.past.length).toBe(before + 1);
    expect((r.level.properties ?? []).filter((p) => p.name.startsWith('midnite.') && ['weather', 'timeOfDay', 'timeScale', 'sky', 'sunAzimuth', 'sunElevation', 'fog', 'fogNear', 'fogFar', 'post'].includes(p.name.slice(8)))).toEqual([]);
    expect(r.level.properties?.some((p) => p.name === 'midnite.dimension')).toBe(true);
  });

  it('sets weather and clears it on auto or empty, one undo step each', () => {
    let s = setLevelWeather(base(), 'rain');
    expect(prop(s, 'midnite.weather')).toMatchObject({ type: 'string', value: 'rain' });
    s = setLevelWeather(s, 'auto');
    expect(prop(s, 'midnite.weather')).toBeUndefined();
    expect(prop(undo(s), 'midnite.weather')?.value).toBe('rain');
  });

  it('sets time of day clamped to 0-24, clears on empty, ignores junk', () => {
    expect(prop(setLevelTimeOfDay(base(), '13.5'), 'midnite.timeOfDay')).toMatchObject({ type: 'float', value: 13.5 });
    expect(prop(setLevelTimeOfDay(base(), '30'), 'midnite.timeOfDay')?.value).toBe(24);
    expect(prop(setLevelTimeOfDay(base(), '-2'), 'midnite.timeOfDay')?.value).toBe(0);
    const set = setLevelTimeOfDay(base(), '6');
    expect(prop(setLevelTimeOfDay(set, ''), 'midnite.timeOfDay')).toBeUndefined();
    expect(setLevelTimeOfDay(set, 'abc')).toBe(set);
  });

  it('sets time scale, never negative, clears on empty', () => {
    expect(prop(setLevelTimeScale(base(), '2'), 'midnite.timeScale')?.value).toBe(2);
    expect(prop(setLevelTimeScale(base(), '-1'), 'midnite.timeScale')?.value).toBe(0);
    expect(prop(setLevelTimeScale(setLevelTimeScale(base(), '2'), ''), 'midnite.timeScale')).toBeUndefined();
  });

  it('addSpawner places a ten-tile rectangle with spawns and density defaults, selected', () => {
    const s0 = base();
    const s = addSpawner(s0, s0.level.layers[0]!.id!, { x: 10, y: 20 });
    const o = s.level.layers[0]!.objects!.at(-1)!;
    expect(o).toMatchObject({ type: 'spawner', x: 10, y: 20, width: s0.level.tilewidth * 10, height: s0.level.tileheight * 10 });
    expect(o.properties).toEqual([{ name: 'spawns', type: 'string', value: 'traffic' }, { name: 'density', type: 'float', value: 1 }]);
    expect(s.selection?.objectId).toBe(o.id);
  });
});

describe('floors (Phase 144 G2)', () => {
  const base = () => {
    let s = createEditState(blankLevel3d());
    s = { ...s, activeLayerId: s.level.layers.find((l) => l.type === 'objectgroup')!.id! };
    return s;
  };

  it('a level with no floors is on floor 0, ghosts nothing, and PageUp opens floor 1 in one undo step', () => {
    const s = base();
    expect(activeFloor(s)).toBe(0);
    expect(ghostedLayerIds(s).size).toBe(0);
    const up = stepActiveFloor(s, 1);
    expect(activeFloor(up)).toBe(1);
    const layer = up.level.layers.find((l) => l.id === up.activeLayerId)!;
    expect(layer.properties).toEqual([{ name: 'midnite.floor', type: 'int', value: 1 }]);
    expect(up.past).toHaveLength(s.past.length + 1);
    expect(undo(up).level).toBe(s.level);
  });

  it('PageDown and PageUp move between existing floors without adding layers, and new objects land on the active floor layer', () => {
    const up = stepActiveFloor(base(), 1);
    const down = stepActiveFloor(up, -1);
    expect(activeFloor(down)).toBe(0);
    expect(down.level.layers).toHaveLength(up.level.layers.length);
    expect(ghostedLayerIds(down)).toEqual(new Set([up.activeLayerId]));
    const again = stepActiveFloor(down, 1);
    expect(again.activeLayerId).toBe(up.activeLayerId);
    const placed = addObject(again, again.activeLayerId!, { type: 'prop', name: 'crate', x: 32, y: 32 });
    expect(placed.level.layers.find((l) => l.id === again.activeLayerId)!.objects).toHaveLength(1);
  });
});

describe('sections (Phase 144 H2)', () => {
  const withSection = (children: unknown[]) => {
    const s = createEditState(blankLevel3d());
    const layerId = s.level.layers.find((l) => l.type === 'objectgroup')!.id!;
    const placed = addObject(s, layerId, { type: 'prop', name: 'crate', x: 96, y: 64 });
    const group = { id: 90, name: 'Keep', type: 'group', properties: [{ name: 'midnite.section', type: 'bool', value: true }], layers: children };
    return { s: { ...placed, level: { ...placed.level, layers: [...placed.level.layers, group as never] }, saved: placed.level }, layerId, objectId: placed.selection!.objectId };
  };

  it('moves an object under the section group in one undo step, keeping it whole', () => {
    const { s, layerId, objectId } = withSection([{ id: 91, name: 'in', type: 'objectgroup', objects: [] }]);
    const moved = moveObjectToSection(s, { layerId, objectId }, 'Keep');
    expect(moved.level.layers.find((l) => l.id === layerId)!.objects?.some((o) => o.id === objectId)).toBe(false);
    const inner = (moved.level.layers.find((l) => l.id === 90) as unknown as { layers: Array<{ objects: Array<{ id: number; name: string }> }> }).layers[0]!;
    expect(inner.objects.map((o) => [o.id, o.name])).toEqual([[objectId, 'crate']]);
    expect(moved.selection).toBeNull();
    expect(moved.past).toHaveLength(s.past.length + 1);
    expect(undo(moved).level).toBe(s.level);
  });

  it('makes an object layer when the group has none, and ignores an unknown section or object', () => {
    const { s, layerId, objectId } = withSection([]);
    const moved = moveObjectToSection(s, { layerId, objectId }, 'Keep');
    const group = moved.level.layers.find((l) => l.id === 90) as unknown as { layers: Array<{ name: string; type: string; objects: unknown[] }> };
    expect(group.layers.map((l) => [l.name, l.type, l.objects.length])).toEqual([['Keep objects', 'objectgroup', 1]]);
    expect(moveObjectToSection(s, { layerId, objectId }, 'Nowhere')).toBe(s);
    expect(moveObjectToSection(s, { layerId, objectId: 9999 }, 'Keep')).toBe(s);
  });
});
