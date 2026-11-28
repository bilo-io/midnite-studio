// vitest/node: Phase 142 Themes B and C — typed field validation, shared values, links, delete and paste.
import { describe, expect, it } from 'vitest';

import { copySelection, pasteClipboard } from './level-clipboard';
import { addLayer, addObject, addSelected, createEditState, deleteObjects, selectOnly, setPropertyOn, undo, type EditState, type LevelObject } from './level-edit-model';
import { fieldIssue, propertyFor, sharedValue } from './level-fields-model';
import { levelLinks, linkDrop, setLink } from './level-links';
import { buildBlankLevel } from './new-scene-model';

const num = { kind: 'number', name: 'speed', min: 0, max: 20, integer: false, required: false } as const;

const fixture = (types: string[]): { s: EditState; layerId: number; ids: number[] } => {
  let s = createEditState(buildBlankLevel({ width: 20, height: 20, tilewidth: 32, tileheight: 32, orientation: 'orthogonal', baseLayer: null }));
  s = addLayer(s, 'object', 'o');
  const layerId = s.activeLayerId!;
  types.forEach((type, i) => (s = addObject(s, layerId, { type, x: i * 40, y: 0 })));
  return { s, layerId, ids: s.level.layers.find((l) => l.id === layerId)!.objects!.map((o) => o.id) };
};
const objs = (s: EditState, layerId: number): LevelObject[] => s.level.layers.find((l) => l.id === layerId)!.objects!;

describe('typed fields', () => {
  it('B2: an out-of-range value is flagged, not refused', () => {
    expect(fieldIssue(num, 25)).toBe('speed must be at most 20');
    expect(fieldIssue(num, 5)).toBeNull();
    expect(propertyFor(num, '25')).toEqual({ name: 'speed', type: 'float', value: 25 });
  });
  it('B3: a link writes an object property', () => {
    expect(propertyFor({ kind: 'link', name: 'patrol', required: false }, '12')).toEqual({ name: 'patrol', type: 'object', value: 12 });
  });
  it('B5: differing values are mixed; one write is one undo step', () => {
    const f = fixture(['enemy', 'enemy']);
    const { layerId, ids } = f;
    let s = f.s;
    const refs = ids.map((objectId) => ({ layerId, objectId }));
    s = setPropertyOn(s, [refs[0]!], 'speed', { name: 'speed', type: 'float', value: 3 });
    expect(sharedValue(objs(s, layerId), num).mixed).toBe(true);
    const before = s.past.length;
    s = setPropertyOn(s, refs, 'speed', { name: 'speed', type: 'float', value: 7 });
    expect(s.past.length).toBe(before + 1);
    expect(sharedValue(objs(s, layerId), num)).toEqual({ mixed: false, value: 7 });
    expect(sharedValue(objs(undo(s).level.layers.find((l) => l.id === layerId) ? undo(s) : s, layerId), num).mixed).toBe(true);
  });
});

describe('links', () => {
  it('C1: levelLinks lists object properties and ignores 0', () => {
    const f = fixture(['trigger', 'door', 'door']);
    const { layerId, ids } = f;
    let s = f.s;
    s = setPropertyOn(s, [{ layerId, objectId: ids[0]! }], 'target', { name: 'target', type: 'object', value: ids[1]! });
    s = setPropertyOn(s, [{ layerId, objectId: ids[2]! }], 'target', { name: 'target', type: 'object', value: 0 });
    expect(levelLinks(s.level)).toEqual([{ from: { layerId, objectId: ids[0] }, field: 'target', to: ids[1] }]);
  });
  it('C2/C3: a drop sets one field, none notifies', () => {
    const { s, layerId, ids } = fixture(['trigger', 'door', 'npc']);
    const ref = (i: number) => ({ layerId, objectId: ids[i]! });
    const drop = linkDrop(null, s.level, ref(0), ref(1));
    expect(drop).toEqual({ kind: 'set', field: 'target' });
    const linked = setLink(s, ref(0), 'target', ids[1]!);
    expect(linked.past.length).toBe(s.past.length + 1);
    expect(linkDrop(null, s.level, ref(1), ref(2)).kind).toBe('none');
  });
  it('C3: two matching fields open a menu', () => {
    const { s, layerId, ids } = fixture(['gate', 'door']);
    const manifest = { entityTypes: [{ type: 'gate', dimension: 'both', fields: [{ kind: 'link', name: 'a', required: false }, { kind: 'link', name: 'b', required: false }] }] } as never;
    expect(linkDrop(manifest, s.level, { layerId, objectId: ids[0]! }, { layerId, objectId: ids[1]! })).toEqual({ kind: 'choose', fields: ['a', 'b'] });
  });
  it('C4: deleting a target clears links to it in the same undo step', () => {
    const f = fixture(['trigger', 'door']);
    const { layerId, ids } = f;
    let s = f.s;
    s = setLink(s, { layerId, objectId: ids[0]! }, 'target', ids[1]!);
    const before = s.past.length;
    s = deleteObjects(s, [{ layerId, objectId: ids[1]! }]);
    expect(s.past.length).toBe(before + 1);
    expect(levelLinks(s.level)).toEqual([]);
    expect(objs(s, layerId)[0]!.properties).toEqual([]);
  });
  it('C5: pasting a linked pair links the copies to each other', () => {
    const f = fixture(['trigger', 'door']);
    const { layerId, ids } = f;
    let s = f.s;
    s = setLink(s, { layerId, objectId: ids[0]! }, 'target', ids[1]!);
    s = addSelected(selectOnly(s, { layerId, objectId: ids[0]! }), [{ layerId, objectId: ids[1]! }]);
    const pasted = pasteClipboard(s, copySelection(s)!, layerId, { x: 300, y: 300 });
    const [a, b] = objs(pasted, layerId).slice(2);
    expect(a!.properties).toEqual([{ name: 'target', type: 'object', value: b!.id }]);
    expect(levelLinks(pasted.level)).toHaveLength(2);
  });
});
