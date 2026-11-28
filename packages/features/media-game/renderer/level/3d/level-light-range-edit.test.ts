// Phase 144 Theme D1: a range-handle drag (begin, many moves, end) is one undo step.
import { describe, expect, it } from 'vitest';

import { addObject, beginStroke, createEditState, endStroke, setOptionalNumber, undo } from '../level-edit-model';
import { blankLevel3d } from '../test-helpers';
import { levelWorldItems } from './level-world';

describe('light range drag', () => {
  it('D1 5 m to 8 m writes range 8 in one undo step', () => {
    let s = createEditState(blankLevel3d());
    const layer = s.level.layers.find((l) => l.type === 'objectgroup')!.id!;
    s = addObject(s, layer, { type: 'light', x: 64, y: 64 });
    const sel = s.selection!;
    s = setOptionalNumber(s, sel, 'range', '5');
    const before = s.past.length;
    s = beginStroke(s);
    for (const r of ['6', '7', '7.5', '8']) s = setOptionalNumber(s, sel, 'range', r);
    s = endStroke(s);
    expect(levelWorldItems(s.level).find((i) => i.type === 'light')!.light!.range).toBe(8);
    expect(s.past.length).toBe(before + 1);
    expect(levelWorldItems(undo(s).level).find((i) => i.type === 'light')!.light!.range).toBe(5);
  });
});
