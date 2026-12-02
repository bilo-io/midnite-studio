import { describe, expect, it } from 'vitest';

import { diffLevels } from './game-level-diff';
import { diffOverlayItems, OVERLAY_DASH, overlayDrawList } from './game-level-history-overlay';

const lvl = (objects: Array<Record<string, unknown>>) => ({ width: 4, height: 4, layers: [{ type: 'objectgroup', name: 'objects', objects }] });
const o = (id: number, x: number, y: number, extra: Record<string, unknown> = {}) => ({ id, name: `o${id}`, type: 'enemy', x, y, ...extra });

describe('history overlay', () => {
  const diff = diffLevels(lvl([o(1, 0, 0), o(2, 5, 5), o(3, 9, 9, { name: 'a' })]), lvl([o(1, 0, 0), o(2, 8, 8), o(3, 9, 9, { name: 'b' }), o(4, 1, 1)]));
  it('C1: items match diffLevels, one per changed object', () => {
    const items = diffOverlayItems(diff);
    expect(items.map((i) => `${i.kind}:${i.id}`).sort()).toEqual(['added:4', 'changed:3', 'moved:2']);
    expect(items.find((i) => i.kind === 'moved')?.from).toEqual({ x: 5, y: 5 });
  });
  it('removed objects are drawn at their old place', () => {
    const items = diffOverlayItems(diffLevels(lvl([o(1, 3, 4)]), lvl([])));
    expect(items).toEqual([{ kind: 'removed', id: 1, label: 'o1', x: 3, y: 4 }]);
  });
  it('C4: each kind has its own dash pattern and a moved one gets an arrow', () => {
    const dashes = Object.values(OVERLAY_DASH).map((d) => d.join(','));
    expect(new Set(dashes).size).toBe(4);
    const ops = overlayDrawList(diffOverlayItems(diff));
    expect(ops.filter((p) => p.shape === 'arrow')).toEqual([expect.objectContaining({ kind: 'moved', x: 5, y: 5, toX: 8, toY: 8 })]);
    for (const op of ops) expect(op.dash).toEqual(OVERLAY_DASH[op.kind]);
  });
});
