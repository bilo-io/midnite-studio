import { diffLevels } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { copyCandidates, copyFromHistory } from './level-history-model';
import { createEditState, undo, type EditLevel } from './level-edit-model';

const obj = (id: number, x: number, y: number, extra: Record<string, unknown> = {}) => ({ id, name: `o${id}`, type: 'enemy', x, y, width: 0, height: 0, rotation: 0, visible: true, ...extra });
const level = (objects: ReturnType<typeof obj>[]): EditLevel =>
  ({ orientation: 'orthogonal', width: 4, height: 4, tilewidth: 32, tileheight: 32, tilesets: [], nextobjectid: 10, layers: [{ id: 1, type: 'objectgroup', name: 'objects', objects }] }) as unknown as EditLevel;

describe('History copy (Phase 145 Theme C3)', () => {
  const old = level([obj(1, 0, 0), obj(2, 5, 5), obj(3, 7, 7)]);
  const now = level([obj(1, 0, 0), obj(2, 9, 9)]);
  it('lists what was removed, moved or changed since', () => {
    expect(copyCandidates(diffLevels(old, now)).map((c) => `${c.kind}:${c.id}`)).toEqual(['removed:3', 'moved:2']);
  });
  it('copies the chosen objects into the open level at their old positions as one undo step', () => {
    const state = createEditState(now);
    const next = copyFromHistory(state, old, [3, 2], 1);
    const objects = next.level.layers[0]!.objects!;
    expect(objects).toHaveLength(4);
    expect(objects.slice(2).map((o) => [o.x, o.y]).sort()).toEqual([[5, 5], [7, 7]]);
    expect(new Set(objects.map((o) => o.id)).size).toBe(4);
    expect(undo(next).level.layers[0]!.objects).toHaveLength(2);
  });
  it('copies nothing for an unknown id', () => {
    const state = createEditState(now);
    expect(copyFromHistory(state, old, [99], 1)).toBe(state);
  });
});
