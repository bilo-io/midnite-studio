// @vitest-environment node
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

/** Phase 143 Theme G: the tile-animation scheduler, engine-free, driven by a fake clock. */
const templates = resolve(__dirname, '../../../../../templates/media-game');
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped JS module
const load = async (): Promise<any> => import(pathToFileURL(join(templates, 'kit/core/tile-anim.js')).href);

const map = {
  tilesets: [
    {
      firstgid: 1,
      tiles: [
        { id: 0, animation: [{ tileid: 0, duration: 100 }, { tileid: 1, duration: 300 }, { tileid: 2, duration: 100 }] },
        { id: 5, type: 'solid' },
      ],
    },
    { firstgid: 100, tiles: [{ id: 3, animation: [{ tileid: 3, duration: 50 }, { tileid: 4, duration: 50 }] }] },
  ],
};

describe('tile animations', () => {
  it('G1: reads animations per tileset, keyed by global id', async () => {
    const { tileAnimations } = await load();
    const anims = tileAnimations(map);
    expect([...anims.keys()]).toEqual([1, 103]);
    expect(anims.get(1).frames.map((f: { gid: number }) => f.gid)).toEqual([1, 2, 3]);
    expect(anims.get(1).total).toBe(500);
    expect(anims.get(103).frames.map((f: { gid: number }) => f.gid)).toEqual([103, 104]);
  });

  it('G1: advances frames on the documented durations with a fake clock, and loops', async () => {
    const { tileAnimations, createTileAnimator } = await load();
    const a = createTileAnimator(tileAnimations(map));
    const at = () => [a.current(1), a.current(103)];
    expect(at()).toEqual([1, 103]);
    a.advance(99); // t=99
    expect(at(99)).toEqual([1, 104]);
    a.advance(1); // t=100: tile 1 -> frame 2 (300 ms), tile 103 loops
    expect(at(100)).toEqual([2, 103]);
    a.advance(299); // t=399: still frame 2
    expect(a.current(1)).toBe(2);
    a.advance(1); // t=400: frame 3 (100 ms)
    expect(a.current(1)).toBe(3);
    a.advance(100); // t=500: wraps to frame 1
    expect(a.current(1)).toBe(1);
  });

  it('G1: reports only the tiles whose frame changed', async () => {
    const { tileAnimations, createTileAnimator } = await load();
    const a = createTileAnimator(tileAnimations(map));
    expect(a.advance(49)).toEqual([]);
    expect(a.advance(1)).toEqual([[103, 104]]); // t=50
    expect(a.advance(50)).toEqual([[1, 2], [103, 103]]); // t=100
    expect(a.advance(0)).toEqual([]);
  });

  it('G1: wraps at the cycle length and tolerates one huge step', async () => {
    const { tileAnimations, createTileAnimator } = await load();
    const a = createTileAnimator(tileAnimations(map));
    a.advance(100_000 + 120); // 500 divides 100000; 120 ms in -> frame 1 of tile 1
    expect(a.current(1)).toBe(2);
    expect(a.current(7)).toBe(7);
  });

  it('G1: a 0 ms duration cannot stall the cycle', async () => {
    const { tileAnimations, createTileAnimator } = await load();
    const a = createTileAnimator(tileAnimations({ tilesets: [{ firstgid: 1, tiles: [{ id: 0, animation: [{ tileid: 0, duration: 0 }, { tileid: 1, duration: 0 }] }] }] }));
    expect(a.advance(1)).toEqual([[1, 2]]); // each frame floored to 1 ms
    expect(a.advance(1)).toEqual([[1, 1]]);
  });

  it('G1: a map with no animations has nothing to advance', async () => {
    const { tileAnimations, createTileAnimator } = await load();
    const a = createTileAnimator(tileAnimations({ tilesets: [{ firstgid: 1, tiles: [{ id: 0 }] }] }));
    expect(a.size).toBe(0);
    expect(a.advance(1000)).toEqual([]);
    expect(createTileAnimator(tileAnimations({})).size).toBe(0);
  });
});
