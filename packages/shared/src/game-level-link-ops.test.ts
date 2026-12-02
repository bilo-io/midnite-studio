import { describe, expect, it } from 'vitest';

import { applyLevelOps, LevelOpSchema, type LevelOp } from './game-level-ops';

// vitest: link and unlink ops (Phase 142 Theme H).
const obj = (id: number, type: string, properties?: unknown[]) => ({ id, name: '', type, x: id * 10, y: 10, width: 0, height: 0, rotation: 0, visible: true, point: true, ...(properties ? { properties } : {}) });
const level = (objects = [obj(1, 'switch'), obj(2, 'door')]) => ({
  type: 'map', orientation: 'orthogonal', infinite: false, width: 20, height: 10, tilewidth: 32, tileheight: 32, nextobjectid: 10,
  layers: [{ id: 1, type: 'objectgroup', name: 'Objects', objects }], tilesets: [],
});
const ctx = { unit: 'px' as const, entityTypes: ['switch', 'door'] };
const props = (r: ReturnType<typeof applyLevelOps>, id: number) => {
  if (!r.ok) throw new Error('failed');
  return ((r.level.layers as Array<{ objects: Array<{ id: number; properties?: unknown[] }> }>)[0]!.objects.find((o) => o.id === id)!.properties);
};

describe('link and unlink ops', () => {
  it('H2: add, add, then link by the returned ids', () => {
    const first = applyLevelOps(level([]), [
      { op: 'add', entity: { type: 'switch', x: 10, y: 10 }, ref: 's' },
      { op: 'add', entity: { type: 'door', x: 50, y: 10 }, ref: 'd' },
    ], ctx);
    expect(first.ok && first.refs).toEqual({ s: 10, d: 11 });
    const second = applyLevelOps(first.ok ? first.level : {}, [{ op: 'link', from: 10, field: 'opens', to: 11 }], ctx);
    expect(second.ok && second.updated).toEqual([10]);
    expect(props(second, 10)).toEqual([{ name: 'opens', type: 'object', value: 11 }]);
  });

  it('repoints an existing link of that name and keeps the rest', () => {
    const l = level([obj(1, 'switch', [{ name: 'opens', type: 'object', value: 9 }, { name: 'keep', type: 'int', value: 1 }]), obj(2, 'door')]);
    expect(props(applyLevelOps(l, [{ op: 'link', from: 1, field: 'opens', to: 2 }], ctx), 1)).toEqual([{ name: 'opens', type: 'object', value: 2 }, { name: 'keep', type: 'int', value: 1 }]);
  });

  it('refuses a missing object, a self-link and a reserved name, writing nothing', () => {
    const msg = (op: LevelOp) => {
      const r = applyLevelOps(level(), [op], ctx);
      return r.ok ? null : r.errors[0]!.message;
    };
    expect(msg({ op: 'link', from: 7, field: 'opens', to: 2 })).toMatch(/No object with id 7/);
    expect(msg({ op: 'link', from: 1, field: 'opens', to: 7 })).toMatch(/No object with id 7 to link to/);
    expect(msg({ op: 'link', from: 1, field: 'opens', to: 1 })).toMatch(/itself/);
    expect(LevelOpSchema.safeParse({ op: 'link', from: 1, field: 'midnite.sky', to: 2 }).success).toBe(false);
    expect(LevelOpSchema.safeParse({ op: 'link', from: 1, field: '__proto__', to: 2 }).success).toBe(false);
  });

  it('refuses to overwrite a property that holds another type, and a prototype-named field', () => {
    const l = level([obj(1, 'switch', [{ name: 'opens', type: 'string', value: 'x' }]), obj(2, 'door')]);
    const r = applyLevelOps(l, [{ op: 'link', from: 1, field: 'opens', to: 2 }], ctx);
    expect(!r.ok && r.errors[0]!.message).toMatch(/holds a string value/);
    expect(LevelOpSchema.safeParse({ op: 'link', from: 1, field: 'constructor', to: 2 }).success).toBe(false);
  });

  it('unlink removes the link and the empty property list; an absent link is an error', () => {
    const linked = level([obj(1, 'switch', [{ name: 'opens', type: 'object', value: 2 }]), obj(2, 'door')]);
    const r = applyLevelOps(linked, [{ op: 'unlink', from: 1, field: 'opens' }], ctx);
    expect(r.ok && r.updated).toEqual([1]);
    expect(props(r, 1)).toBeUndefined();
    const again = applyLevelOps(level(), [{ op: 'unlink', from: 1, field: 'opens' }], ctx);
    expect(again.ok).toBe(false);
  });

  it('is all-or-nothing in a batch and never mutates a frozen input', () => {
    const l = Object.freeze(level());
    const r = applyLevelOps(l, [{ op: 'link', from: 1, field: 'opens', to: 2 }, { op: 'link', from: 2, field: 'opens', to: 9 }], ctx);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(l)).toBe(JSON.stringify(level()));
  });
});
