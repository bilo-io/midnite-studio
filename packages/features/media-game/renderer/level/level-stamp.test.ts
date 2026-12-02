// vitest: pure edit-model transitions for the stamp brush (Phase 143 Theme D); no browser capability needed.
import { describe, expect, it } from 'vitest';

import { GID_FLIP_H } from '@midnite/studio-shared';

import { beginStroke, createEditState, endStroke, paintStamp, takeStamp, undo, type EditLevel } from './level-edit-model';
import { buildBlankLevel } from './new-scene-model';

const level = (): EditLevel => {
  const base = buildBlankLevel({ width: 5, height: 4, tilewidth: 16, tileheight: 16, orientation: 'orthogonal', baseLayer: 'ground' });
  return { ...base, layers: base.layers.map((l) => (l.type === 'tilelayer' ? { ...l, data: new Array(20).fill(9) } : l)) };
};
const layerId = (s: ReturnType<typeof createEditState>) => s.level.layers.find((l) => l.type === 'tilelayer')!.id!;

describe('stamp brush', () => {
  it('D2: a 2x2 stamp is one undo step, and a transparent cell keeps what was there', () => {
    const s0 = createEditState(level());
    const id = layerId(s0);
    const s1 = paintStamp(s0, id, { x: 1, y: 1 }, { width: 2, height: 2, cells: [1, 0, 3, 4] });
    const d = s1.level.layers.find((l) => l.id === id)!.data!;
    expect([d[6], d[7], d[11], d[12]]).toEqual([1, 9, 3, 4]);
    expect(s1.past.length).toBe(s0.past.length + 1);
    expect(undo(s1).level).toBe(s0.level);
  });

  it('clips at the map edge, keeps flip bits, and an empty or unknown paint changes nothing', () => {
    const s0 = createEditState(level());
    const id = layerId(s0);
    const flipped = (5 | GID_FLIP_H) >>> 0;
    const s1 = paintStamp(s0, id, { x: 4, y: 3 }, { width: 2, height: 2, cells: [flipped, 2, 3, 4] });
    expect(s1.level.layers.find((l) => l.id === id)!.data![19]).toBe(flipped);
    expect(paintStamp(s0, id, { x: 0, y: 0 }, { width: 1, height: 1, cells: [0] })).toBe(s0);
    expect(paintStamp(s0, 999, { x: 0, y: 0 }, { width: 1, height: 1, cells: [1] })).toBe(s0);
  });

  it('a stamp painted inside a stroke joins the stroke, and takeStamp reads a rectangle back', () => {
    const s0 = createEditState(level());
    const id = layerId(s0);
    let s = beginStroke(s0);
    s = paintStamp(s, id, { x: 0, y: 0 }, { width: 1, height: 1, cells: [2] });
    s = paintStamp(s, id, { x: 1, y: 0 }, { width: 1, height: 1, cells: [3] });
    s = endStroke(s);
    expect(s.past.length).toBe(s0.past.length + 1);
    expect(takeStamp(s, id, { x: 1, y: 0 }, { x: 0, y: 1 })).toEqual({ width: 2, height: 2, cells: [2, 3, 9, 9] });
  });
});
