// vitest: a 2D-context spy is enough for the flip maths; no real canvas needed.
import { describe, expect, it, vi } from 'vitest';

import { GID_FLIP_D, GID_FLIP_H, GID_FLIP_V } from '@midnite/studio-shared';

import { drawTile } from './level-tile-draw';

const spy = () => ({ drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), transform: vi.fn() });
const src = { x: 16, y: 0, w: 16, h: 16 }, dst = { x: 32, y: 48, w: 16, h: 16 };
const image = {} as CanvasImageSource;

describe('drawTile (D3)', () => {
  it('an unflagged gid is the one plain drawImage it always was', () => {
    const c = spy();
    drawTile(c, image, src, dst, 5);
    expect(c.drawImage).toHaveBeenCalledOnce();
    expect(c.drawImage).toHaveBeenCalledWith(image, 16, 0, 16, 16, 32, 48, 16, 16);
    expect(c.scale).not.toHaveBeenCalled();
    expect(c.save).not.toHaveBeenCalled();
  });
  it('a horizontally flipped gid draws with a negative x scale about the tile centre', () => {
    const c = spy();
    drawTile(c, image, src, dst, (5 | GID_FLIP_H) >>> 0);
    expect(c.translate).toHaveBeenCalledWith(40, 56);
    expect(c.scale).toHaveBeenCalledWith(-1, 1);
    expect(c.drawImage).toHaveBeenCalledWith(image, 16, 0, 16, 16, -8, -8, 16, 16);
    expect(c.restore).toHaveBeenCalledOnce();
  });
  it('a vertical flip scales y, and a diagonal flip transposes', () => {
    const v = spy();
    drawTile(v, image, src, dst, (5 | GID_FLIP_V) >>> 0);
    expect(v.scale).toHaveBeenCalledWith(1, -1);
    const d = spy();
    drawTile(d, image, src, dst, (5 | GID_FLIP_D | GID_FLIP_H) >>> 0);
    expect(d.transform).toHaveBeenCalledWith(0, 1, -1, 0, 0, 0);
  });
});
