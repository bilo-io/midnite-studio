// vitest: Tiled tile animations (Phase 143 Theme F); pure, no browser capability needed.
import { describe, expect, it } from 'vitest';

import { animatedGid, animationSignature, collectAnimations, frameIndexAt, tileFrames, withTileAnimation } from './game-level-animation';

const FLIP_H = 0x80000000;
const frames = [{ tileid: 4, duration: 100 }, { tileid: 5, duration: 200 }, { tileid: 6, duration: 100 }];
const tilesets = [{ firstgid: 1, tiles: [{ id: 0, animation: frames }, { id: 2, properties: [{ name: 'a', value: 1 }] }] }];

describe('tile animation', () => {
  it('F1: frame selection at t = 0, mid-frame and wrap-around', () => {
    expect(frameIndexAt(frames, 0)).toBe(0);
    expect(frameIndexAt(frames, 99)).toBe(0);
    expect(frameIndexAt(frames, 100)).toBe(1);
    expect(frameIndexAt(frames, 250)).toBe(1);
    expect(frameIndexAt(frames, 300)).toBe(2);
    expect(frameIndexAt(frames, 400)).toBe(0); // wrapped
    expect(frameIndexAt(frames, 1450)).toBe(1);
    expect(frameIndexAt(frames, -5)).toBe(0);
    expect(frameIndexAt([], 50)).toBe(0);
  });

  it('swaps in the current frame, keeps flip bits, and leaves a plain tile alone', () => {
    const anims = collectAnimations(tilesets);
    expect(animatedGid(1, anims, 150)).toBe(1 + 5);
    expect(animatedGid((1 | FLIP_H) >>> 0, anims, 150)).toBe((6 | FLIP_H) >>> 0);
    expect(animatedGid(2, anims, 150)).toBe(2);
    expect(animatedGid(1, collectAnimations([{ firstgid: 1 }]), 150)).toBe(1);
    expect(animationSignature(anims, 0)).not.toBe(animationSignature(anims, 150));
  });

  it('reads leniently: bad frames are skipped', () => {
    expect(tileFrames({ tiles: [{ id: 1, animation: [{ tileid: -1, duration: 5 }, { tileid: 2, duration: 0 }, { tileid: 3, duration: 40 }, 'x'] }] }, 1)).toEqual([{ tileid: 3, duration: 40 }]);
    expect(tileFrames(undefined, 0)).toEqual([]);
  });

  it('F3: writes Tiled\'s animation array shape and keeps the rest of the tile entry', () => {
    const next = withTileAnimation(tilesets[0]!.tiles, 2, [{ tileid: 7, duration: 80 }]);
    expect(next).toEqual([{ id: 0, animation: frames }, { id: 2, properties: [{ name: 'a', value: 1 }], animation: [{ tileid: 7, duration: 80 }] }]);
    expect(withTileAnimation(next, 2, [])).toEqual([{ id: 0, animation: frames }, { id: 2, properties: [{ name: 'a', value: 1 }] }]);
    expect(withTileAnimation(next, 0, [])).toEqual([{ id: 2, properties: [{ name: 'a', value: 1 }], animation: [{ tileid: 7, duration: 80 }] }]);
    expect(withTileAnimation(undefined, 3, [{ tileid: 3, duration: 100 }])).toEqual([{ id: 3, animation: [{ tileid: 3, duration: 100 }] }]);
  });
});
