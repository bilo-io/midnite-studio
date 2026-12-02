// @vitest-environment node
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

/**
 * Phase 144 Theme I: section streaming, from the kit's engine-free cores (`core/stream.js`, `core/level.js`), imported
 * straight from `templates/media-game/kit/core/` like `kit-level.test.ts`. The three.js half needs no browser capability
 * either, but `three` does not resolve from `templates/`, so the loader there is covered through these cores.
 */
const templates = resolve(__dirname, '../../../../../templates/media-game');
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped JS module
const load = async (file: string): Promise<any> => import(pathToFileURL(join(templates, 'kit/core', file)).href);

const prop = (name: string, value: unknown, type = 'string') => ({ name, type, value });
const obj = (id: number, x: number, y: number, w = 32, h = 32) => ({ id, name: `o${id}`, type: 'prop', x, y, width: w, height: h, properties: [] });
const mapOf = (layers: unknown[], props: unknown[] = []) => ({ type: 'map', width: 100, height: 100, tilewidth: 32, tileheight: 32, properties: props, layers });
const section = (id: number, name: string, objects: unknown[], extra: unknown[] = []) => ({
  id, type: 'group', name: `g${id}`, properties: [prop('midnite.section', name), ...extra],
  layers: [{ id: id + 100, type: 'objectgroup', name: `${name} objects`, objects }],
});

describe('createSectionStreamer', () => {
  const bounds = (minX: number, maxX: number) => ({ minX, minZ: 0, maxX, maxZ: 10 });

  it('I1: loads within the radius and unloads only beyond radius plus hysteresis, along a player path', async () => {
    const { createSectionStreamer } = await load('stream.js');
    const log: string[] = [];
    const s = createSectionStreamer({
      sections: [{ name: 'A', bounds: bounds(0, 10), data: 1 }, { name: 'B', bounds: bounds(100, 110), data: 2 }],
      radius: 20,
      hysteresis: 10,
      load: (x: { name: string }) => { log.push(`+${x.name}`); },
      unload: (x: { name: string }) => { log.push(`-${x.name}`); },
    });
    // Walk east along z=5: starts inside A, ends past B.
    const path = [5, 20, 30, 35, 40, 60, 79, 80, 85, 100, 120, 140];
    const seen: string[][] = [];
    for (const x of path) {
      await s.update(x, 5);
      seen.push(s.loadedNames());
    }
    expect(log).toEqual(['+A', '-A', '+B']);
    // A: distance 20 at x=30 (loaded), 25 at x=35 (inside the hysteresis band, stays), gone by x=60.
    expect(seen[3]).toEqual(['A']); // x=35, d=25: within radius+hysteresis, stays
    expect(seen[5]).toEqual([]); // x=60, d=50
    expect(seen[7]).toEqual(['B']); // x=80, d=20: loads
    // Back inside the band (x=135, d=25): B stays. Out past it (x=141, d=31): B goes.
    await s.update(135, 5);
    expect(s.loadedNames()).toEqual(['B']);
    await s.update(141, 5);
    expect(s.loadedNames()).toEqual([]);
    expect(log).toEqual(['+A', '-A', '+B', '-B']);
  });

  it('pacing the edge does not thrash: a section loaded at the radius stays through the band', async () => {
    const { createSectionStreamer } = await load('stream.js');
    let loads = 0;
    let unloads = 0;
    const s = createSectionStreamer({ sections: [{ name: 'A', bounds: bounds(0, 10), data: 0 }], radius: 20, hysteresis: 10, load: () => { loads += 1; }, unload: () => { unloads += 1; } });
    for (const x of [30, 31, 29, 38, 30, 39, 29]) await s.update(x, 5);
    expect([loads, unloads]).toEqual([1, 0]);
  });

  it('a section with no objects (no bounds) is never built, and dispose unloads what is built', async () => {
    const { createSectionStreamer } = await load('stream.js');
    const log: string[] = [];
    const s = createSectionStreamer({ sections: [{ name: 'empty', bounds: null, data: 0 }, { name: 'A', bounds: bounds(0, 10), data: 0 }], radius: 5, load: (x: { name: string }) => { log.push(`+${x.name}`); }, unload: (x: { name: string }) => { log.push(`-${x.name}`); } });
    await s.update(0, 0);
    s.dispose();
    expect(log).toEqual(['+A', '-A']);
  });

  it('a slow load that the player leaves is unloaded when it finishes', async () => {
    const { createSectionStreamer } = await load('stream.js');
    const log: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const s = createSectionStreamer({ sections: [{ name: 'A', bounds: bounds(0, 10), data: 0 }], radius: 5, hysteresis: 5, load: async () => { log.push('+A'); await gate; }, unload: () => { log.push('-A'); } });
    const first = s.update(0, 0);
    await s.update(500, 0);
    release();
    await first;
    expect(log).toEqual(['+A', '-A']);
    expect(s.loadedNames()).toEqual([]);
  });

  it('a load that throws is taken back out, reported once and not retried until the player leaves', async () => {
    const { createSectionStreamer } = await load('stream.js');
    const log: string[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const s = createSectionStreamer({ sections: [{ name: 'A', bounds: bounds(0, 10), data: 0 }], radius: 5, hysteresis: 5, load: () => { log.push('+A'); throw new Error('no model'); }, unload: () => { log.push('-A'); } });
    await s.update(0, 0);
    await s.update(1, 0);
    expect(log).toEqual(['+A', '-A']);
    expect(warn).toHaveBeenCalledTimes(1);
    await s.update(500, 0);
    await s.update(0, 0);
    expect(log).toEqual(['+A', '-A', '+A', '-A']);
    warn.mockRestore();
  });

  it('default hysteresis is a quarter of the radius, at least 1 m', async () => {
    const { defaultHysteresis, distanceToBounds } = await load('stream.js');
    expect(defaultHysteresis(100)).toBe(25);
    expect(defaultHysteresis(2)).toBe(1);
    expect(distanceToBounds(bounds(0, 10), 5, 5)).toBe(0);
    expect(distanceToBounds(bounds(0, 10), 13, 14)).toBe(5);
  });
});

describe('levelSectionEntities and levelStreamRadius', () => {
  it('reads each tagged group with its objects and their world bounds (metres, origin applied)', async () => {
    const { levelSectionEntities } = await load('level.js');
    const map = mapOf(
      [{ id: 1, type: 'objectgroup', name: 'objects', objects: [obj(1, 0, 0)] }, section(2, 'Keep', [obj(5, 64, 32), obj(6, 128, 64, 64, 32)])],
      [prop('midnite.metresPerTile', 2, 'float'), prop('midnite.originX', 10, 'float')],
    );
    const s = levelSectionEntities(map);
    expect(s).toHaveLength(1);
    expect(s[0].name).toBe('Keep');
    expect(s[0].entities.map((e: { id: number }) => e.id)).toEqual([5, 6]);
    expect(s[0].bounds).toEqual({ minX: 10 + 4, minZ: 2, maxX: 10 + 12, maxZ: 6 });
  });

  it('nested sections and floors; an empty section has null bounds; no tag means none', async () => {
    const { levelSectionEntities } = await load('level.js');
    const inner = section(3, 'Inner', [obj(9, 0, 0)], [prop('midnite.floor', 1, 'int')]);
    const outer = { id: 2, type: 'group', name: 'outer', properties: [prop('midnite.section', true, 'bool')], layers: [inner] };
    const s = levelSectionEntities(mapOf([outer, section(7, 'Empty', [])]));
    expect(s.map((x: { name: string }) => x.name)).toEqual(['outer', 'Inner', 'Empty']);
    expect(s[1].entities[0].floorOffset).toBe(3);
    expect(s[2].bounds).toBeNull();
    expect(levelSectionEntities(mapOf([{ id: 1, type: 'objectgroup', name: 'objects', objects: [obj(1, 0, 0)] }]))).toEqual([]);
  });

  it('I2: no streamRadius (absent, zero, negative, text) reads as null; levelEntities is unchanged', async () => {
    const { levelStreamRadius, levelEntities } = await load('level.js');
    expect(levelStreamRadius(mapOf([]))).toBeNull();
    for (const v of [0, -5, 'far']) expect(levelStreamRadius(mapOf([], [prop('midnite.streamRadius', v, 'float')]))).toBeNull();
    expect(levelStreamRadius(mapOf([], [prop('midnite.streamRadius', 40, 'float')]))).toBe(40);
    const map = mapOf([{ id: 1, type: 'objectgroup', name: 'objects', objects: [obj(1, 32, 64)] }]);
    expect(levelEntities(map).map((e: { id: number; x: number; y: number }) => [e.id, e.x, e.y])).toEqual([[1, 32, 64]]);
  });
});

describe('levelBuildPlan', () => {
  const objects = { id: 1, type: 'objectgroup', name: 'objects', objects: [obj(1, 0, 0), obj(2, 32, 0)] };

  it('I2: a level with no sections builds exactly the named layer, in order', async () => {
    const { levelBuildPlan, levelEntities } = await load('level.js');
    const map = mapOf([objects], [prop('midnite.streamRadius', 40, 'float')]);
    for (const m of [map, mapOf([objects])]) {
      expect(levelBuildPlan(m).entities).toEqual(levelEntities(m));
      expect(levelBuildPlan(m).sections).toEqual([]);
    }
  });

  it('I2: with no radius, an object moved into a section group is built at load, after the named layer', async () => {
    const { levelBuildPlan } = await load('level.js');
    const map = mapOf([objects, section(2, 'Keep', [obj(5, 64, 0)])]);
    const plan = levelBuildPlan(map);
    expect(plan.radius).toBeNull();
    expect(plan.entities.map((e: { id: number }) => e.id)).toEqual([1, 2, 5]);
  });

  it('a named layer that sits inside a section is listed once, not twice', async () => {
    const { levelBuildPlan } = await load('level.js');
    const inside = { id: 2, type: 'group', name: 'g', properties: [prop('midnite.section', 'Keep')], layers: [{ ...objects, id: 9 }] };
    expect(levelBuildPlan(mapOf([inside])).entities.map((e: { id: number }) => e.id)).toEqual([1, 2]);
  });

  it('a nested section\'s objects are listed once, with or without a radius', async () => {
    const { levelBuildPlan } = await load('level.js');
    const inner = section(3, 'Inner', [obj(9, 0, 0)]);
    const outer = { id: 2, type: 'group', name: 'outer', properties: [prop('midnite.section', 'Outer')], layers: [inner, { id: 8, type: 'objectgroup', name: 'o', objects: [obj(7, 0, 0)] }] };
    for (const props of [[], [prop('midnite.streamRadius', 40, 'float')]]) {
      expect(levelBuildPlan(mapOf([outer], props)).entities.map((e: { id: number }) => e.id).sort()).toEqual([7, 9]);
    }
  });

  it('with a radius, section entities are listed after the rest', async () => {
    const { levelBuildPlan } = await load('level.js');
    const map = mapOf([section(2, 'Keep', [obj(5, 64, 0)]), objects], [prop('midnite.streamRadius', 40, 'float')]);
    const plan = levelBuildPlan(map);
    expect(plan.radius).toBe(40);
    expect(plan.entities.map((e: { id: number }) => e.id)).toEqual([1, 2, 5]);
  });
});
