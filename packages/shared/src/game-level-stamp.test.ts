import { describe, expect, it } from 'vitest';
import { GID_FLIP_D, GID_FLIP_H, GID_FLIP_V, stampFromLayer, transformGid, transformStamp, type Stamp } from './game-level-stamp';

// Tiled's own table (Cell::rotateRight): index = H(4) | V(2) | D(1), value = the flags after a right rotation.
const ROTATE_RIGHT = [5, 4, 1, 0, 7, 6, 3, 2];
const bits = (g: number) => ((g & GID_FLIP_H ? 4 : 0) | (g & GID_FLIP_V ? 2 : 0) | (g & GID_FLIP_D ? 1 : 0));
const flagsOf = (mask: number) => ((mask & 4 ? GID_FLIP_H : 0) | (mask & 2 ? GID_FLIP_V : 0) | (mask & 1 ? GID_FLIP_D : 0)) >>> 0;

describe('transformGid (D1)', () => {
  it('matches Tiled rotateRight for every flag combination', () => {
    for (let mask = 0; mask < 8; mask++) {
      expect(bits(transformGid((flagsOf(mask) | 7) >>> 0, 'rotateCW'))).toBe(ROTATE_RIGHT[mask]);
    }
  });
  it('four rotations are the identity; two flips are the identity', () => {
    for (let mask = 0; mask < 8; mask++) {
      const g = (flagsOf(mask) | 9) >>> 0;
      expect(transformGid(transformGid(transformGid(transformGid(g, 'rotateCW'), 'rotateCW'), 'rotateCW'), 'rotateCW')).toBe(g);
      expect(transformGid(transformGid(g, 'flipX'), 'flipX')).toBe(g);
      expect(transformGid(transformGid(g, 'flipY'), 'flipY')).toBe(g);
    }
  });
  it('flips toggle the output bit, keep the tile id, and leave 0 transparent', () => {
    expect(transformGid(7, 'flipX')).toBe((7 | GID_FLIP_H) >>> 0);
    expect(transformGid(7, 'flipY')).toBe((7 | GID_FLIP_V) >>> 0);
    expect(transformGid(7, 'rotateCW')).toBe((7 | GID_FLIP_H | GID_FLIP_D) >>> 0);
    expect(transformGid(0, 'rotateCW')).toBe(0);
  });
});

describe('transformStamp', () => {
  const s: Stamp = { width: 2, height: 2, cells: [1, 2, 3, 4] };
  it('rotates cells clockwise', () => {
    const r = transformStamp(s, 'rotateCW');
    expect(r.cells.map((c) => c & 0x1fffffff)).toEqual([3, 1, 4, 2]);
  });
  it('four rotations return the stamp; a rectangle swaps its size', () => {
    let r = s;
    for (let i = 0; i < 4; i++) r = transformStamp(r, 'rotateCW');
    expect(r).toEqual(s);
    expect(transformStamp({ width: 3, height: 1, cells: [1, 2, 3] }, 'rotateCW')).toMatchObject({ width: 1, height: 3 });
  });
  it('flipX twice is the identity and moves cells', () => {
    const f = transformStamp(s, 'flipX');
    expect(f.cells.map((c) => c & 0x1fffffff)).toEqual([2, 1, 4, 3]);
    expect(transformStamp(f, 'flipX')).toEqual(s);
  });
});

describe('stampFromLayer', () => {
  it('takes a clipped rectangle and refuses an empty one', () => {
    const data = [0, 0, 0, 0, 5, 6, 0, 7, 8];
    expect(stampFromLayer(data, 3, 3, { x: 2, y: 2 }, { x: 1, y: 1 })).toEqual({ width: 2, height: 2, cells: [5, 6, 7, 8] });
    expect(stampFromLayer(data, 3, 3, { x: 0, y: 0 }, { x: 2, y: 0 })).toBeNull();
  });
});

describe('old fixtures', () => {
  it('a level saved before wangsets and flip bits parses, and a flagged gid round-trips byte-identical', async () => {
    const { GameLevelSchema } = await import('./game-level');
    const { readWangSets } = await import('./game-level-wang');
    const old = { type: 'map', infinite: false, orientation: 'orthogonal', width: 2, height: 1, tilewidth: 16, tileheight: 16, layers: [{ type: 'tilelayer', name: 'g', data: [1, 2] }], tilesets: [{ firstgid: 1, name: 't', image: 't.png' }] };
    const parsed = GameLevelSchema.parse(old);
    expect(readWangSets(parsed.tilesets[0])).toEqual([]);
    const flagged = { ...old, layers: [{ type: 'tilelayer', name: 'g', data: [(1 | GID_FLIP_H) >>> 0, 2] }] };
    expect(JSON.parse(JSON.stringify(GameLevelSchema.parse(flagged)))).toMatchObject(flagged);
  });
});
