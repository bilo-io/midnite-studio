import { describe, expect, it } from 'vitest';

import { levelEntityToWorld, parseGameLevel } from './game-level';
import { isSectionLayer, levelFloorOf, levelFloors, levelSections, stepFloor } from './game-level-floors';

const prop = (name: string, value: unknown) => ({ name, type: typeof value === 'number' ? 'int' : 'string', value });
const obj = (id: number, x: number, y: number, extra: Record<string, unknown> = {}) => ({ id, x, y, width: 32, height: 32, ...extra });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const map = (layers: unknown[], properties: unknown[] = [prop('midnite.dimension', '3d')]): any => ({
  type: 'map', orientation: 'orthogonal', infinite: false, width: 10, height: 10, tilewidth: 32, tileheight: 32, tilesets: [], properties, layers,
});

/** A level saved before Phase 144 G: no floor tags, no groups. */
const OLD = map([
  { type: 'objectgroup', id: 1, name: 'objects', objects: [obj(1, 64, 96, { properties: [prop('elevation', 2)] }), obj(2, 0, 0)] },
  { type: 'tilelayer', id: 2, name: 'ground', data: new Array(100).fill(0), width: 10, height: 10 },
]);

describe('levelFloors', () => {
  it('reads an old level as one floor, 0, and places objects exactly as before', () => {
    expect(parseGameLevel(OLD).ok).toBe(true);
    const floors = levelFloors(OLD);
    expect(floors.map((f) => f.floor)).toEqual([0]);
    expect(floors[0]!.layers).toHaveLength(2);
    const layer = OLD.layers[0] as { objects: Array<Parameters<typeof levelEntityToWorld>[0]> };
    for (const o of layer.objects) {
      expect(levelEntityToWorld(o, OLD as never, levelFloorOf(OLD as never, OLD.layers[0] as never))).toEqual(levelEntityToWorld(o, OLD as never));
      expect('floorOffset' in levelEntityToWorld(o, OLD as never)).toBe(false);
    }
    expect(levelEntityToWorld(layer.objects[0]!, OLD as never).position[1]).toBe(2);
  });

  it('groups tagged and untagged layers, lowest floor first, and a group tag covers its layers', () => {
    const m = map([
      { type: 'objectgroup', id: 1, name: 'a', objects: [] },
      { type: 'objectgroup', id: 2, name: 'b', properties: [prop('midnite.floor', 1)], objects: [] },
      { type: 'group', id: 3, name: 'cellar', properties: [prop('midnite.floor', -1)], layers: [{ type: 'objectgroup', id: 4, name: 'c', objects: [] }, { type: 'objectgroup', id: 5, name: 'd', properties: [prop('midnite.floor', 2)], objects: [] }] },
    ]);
    const floors = levelFloors(m);
    expect(floors.map((f) => [f.floor, f.layers.map((l) => l.name)])).toEqual([[-1, ['c']], [0, ['a']], [1, ['b']], [2, ['d']]]);
    expect(stepFloor(floors, 0, 1)).toBe(1);
    expect(stepFloor(floors, 0, -1)).toBe(-1);
    expect(stepFloor(floors, 2, 1)).toBe(2);
  });

  it('adds floor × floorHeight to an elevated object and reports the offset for a grounded one', () => {
    const m = map([{ type: 'objectgroup', id: 1, name: 'up', properties: [prop('midnite.floor', 2), prop('midnite.floorHeight', 4)], objects: [] }]);
    const ref = levelFloorOf(m as never, m.layers[0] as never);
    expect(ref).toEqual({ floor: 2, floorHeight: 4 });
    const elevated = levelEntityToWorld({ x: 0, y: 0, properties: [prop('elevation', 1.5)] }, m as never, ref);
    expect(elevated.position[1]).toBe(9.5);
    const grounded = levelEntityToWorld({ x: 0, y: 0 }, m as never, ref);
    expect(grounded.position[1]).toBeNull();
    expect(grounded.floorOffset).toBe(8);
  });

  it('takes the map floorHeight, else 3, and ignores a non-positive one', () => {
    const layers = [{ type: 'objectgroup', id: 1, name: 'x', properties: [prop('midnite.floor', 1)], objects: [] }];
    expect(levelFloors(map(layers, [prop('midnite.floorHeight', 5)]))[0]!.floorHeight).toBe(5);
    expect(levelFloors(map(layers, [prop('midnite.floorHeight', -2)]))[0]!.floorHeight).toBe(3);
    expect(levelFloors(map(layers))[0]!.floorHeight).toBe(3);
  });

  it('survives junk', () => {
    expect(levelFloors({ layers: 'nope' })).toEqual([]);
    expect(levelFloors(map([null, 4, { type: 'group' }]) as never)).toEqual([]);
  });
});

describe('levelSections', () => {
  const m = map([
    { type: 'objectgroup', id: 1, name: 'loose', objects: [obj(1, 0, 0)] },
    { type: 'group', id: 2, name: 'Keep', properties: [prop('midnite.section', true)], layers: [{ type: 'objectgroup', id: 3, name: 'k', objects: [obj(2, 64, 64), obj(3, 160, 32)] }] },
    { type: 'group', id: 4, name: 'plain', layers: [{ type: 'group', id: 5, name: 'inner', properties: [prop('midnite.section', 'Dungeon')], layers: [{ type: 'objectgroup', id: 6, name: 'd', objects: [] }] }] },
  ], [prop('midnite.metresPerTile', 2), prop('midnite.originX', 10)]);

  it('returns names and computed bounds, nested groups included', () => {
    const s = levelSections(m as never);
    expect(s.map((x) => x.name)).toEqual(['Keep', 'Dungeon']);
    expect(s[0]!.bounds).toEqual({ minX: 64, minY: 32, maxX: 192, maxY: 96 });
    expect(s[0]!.worldBounds).toEqual({ minX: 10 + 4, minZ: 2, maxX: 10 + 12, maxZ: 6 });
    expect(s[0]!.objectCount).toBe(2);
    expect(s[1]!.bounds).toBeNull();
  });

  it('an old level has none, and isSectionLayer needs a tagged group', () => {
    expect(levelSections(OLD as never)).toEqual([]);
    expect(isSectionLayer({ type: 'objectgroup', properties: [prop('midnite.section', true)] })).toBe(false);
  });
});
