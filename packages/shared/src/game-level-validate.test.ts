import { describe, expect, it } from 'vitest';

import { LEVEL_ISSUES_MAX, validateLevel } from './game-level-validate';

const obj = (id: number, type: string, x = 10, y = 10, props: Array<{ name: string; type: string; value: unknown }> = []) => ({ id, name: '', type, x, y, width: 0, height: 0, rotation: 0, visible: true, properties: props });
const level = (objects: unknown[], props: unknown[] = []) => ({
  type: 'map', orientation: 'orthogonal', infinite: false, width: 10, height: 10, tilewidth: 32, tileheight: 32, nextobjectid: 100,
  layers: [{ id: 1, type: 'objectgroup', name: 'Objects', objects }], tilesets: [], properties: props,
});
const ctx = { entityTypes: ['spawn', 'coin', 'prop'], modelAssets: null };

describe('validateLevel', () => {
  const bad = level([obj(4, 'coin'), obj(4, 'coin'), obj(7, 'dragon')]);

  it('B1 no spawn, duplicate id, unknown type, in the documented order', () => {
    const issues = validateLevel(bad, ctx);
    expect(issues.map((i) => i.rule)).toEqual(['level/duplicate-id', 'level/no-spawn', 'level/unknown-type']);
    expect(issues.map((i) => i.severity)).toEqual(['error', 'error', 'warning']);
    expect(issues[0]!.objectId).toBe(4);
  });

  it('B2 is order independent', () => {
    const shuffled = level([obj(7, 'dragon'), obj(4, 'coin'), obj(4, 'coin')]);
    expect(validateLevel(shuffled, ctx)).toEqual(validateLevel(bad, ctx));
  });

  it('B3 missing-model only for 3D, only when assets are known', () => {
    const three = level([obj(1, 'spawn'), obj(2, 'prop', 10, 10, [{ name: 'model', type: 'string', value: 'barrel' }])], [{ name: 'midnite.dimension', type: 'string', value: '3d' }]);
    expect(validateLevel(three, ctx)).toEqual([]);
    const issues = validateLevel(three, { ...ctx, modelAssets: ['crate'] });
    expect(issues.map((i) => i.rule)).toEqual(['level/missing-model']);
    expect(validateLevel(three, { ...ctx, modelAssets: ['barrel.glb'] })).toEqual([]);
  });

  it('flags out-of-bounds and negative size', () => {
    const l = level([obj(1, 'spawn'), { ...obj(2, 'coin', 9999, 5), width: -4 }]);
    expect(validateLevel(l, ctx).map((i) => i.rule)).toEqual(['level/bad-size', 'level/out-of-bounds']);
  });

  it('a level that does not parse yields only level/parse', () => {
    const issues = validateLevel({ type: 'nope' }, ctx);
    expect(issues.length).toBeGreaterThan(0);
    expect(new Set(issues.map((i) => i.rule))).toEqual(new Set(['level/parse']));
  });

  it('B4 caps the output', () => {
    const many = level(Array.from({ length: LEVEL_ISSUES_MAX + 50 }, (_, i) => obj(i + 1, 'dragon')));
    expect(validateLevel(many, ctx)).toHaveLength(LEVEL_ISSUES_MAX);
  });
});

describe('gameplay rules (Phase 142 F)', () => {
  const p = (name: string, type: string, value: unknown) => ({ name, type, value });
  const gctx = { entityTypes: ['spawn', 'exit', 'enemy', 'trigger', 'gate'], modelAssets: null };
  const rules = (l: unknown, c = gctx) => validateLevel(l, c).filter((i) => i.rule !== 'level/no-spawn');
  const ids = (l: unknown, c = gctx) => rules(l, c).map((i) => `${i.rule}:${i.objectId ?? ''}`);

  it('F1 field-type: an out-of-range number warns, an in-range one does not', () => {
    expect(ids(level([obj(1, 'spawn'), obj(2, 'enemy', 10, 10, [p('hp', 'int', 0)])]))).toEqual(['level/field-type:2']);
    expect(ids(level([obj(1, 'spawn'), obj(2, 'enemy', 10, 10, [p('hp', 'int', 5), p('speed', 'float', 3)])]))).toEqual([]);
  });

  it('F1 required-field: a required field that is absent or empty is an error', () => {
    const schemas = [{ type: 'gate', dimension: 'both' as const, fields: [{ kind: 'string' as const, name: 'key', maxLength: 20, required: true }] }];
    const c = { ...gctx, schemas };
    expect(ids(level([obj(1, 'spawn'), obj(2, 'gate')]), c)).toEqual(['level/required-field:2']);
    expect(ids(level([obj(1, 'spawn'), obj(2, 'gate', 10, 10, [p('key', 'string', '')])]), c)).toEqual(['level/required-field:2']);
    expect(ids(level([obj(1, 'spawn'), obj(2, 'gate', 10, 10, [p('key', 'string', 'red')])]), c)).toEqual([]);
  });

  it('F1 dangling-link and link-target-type', () => {
    const schemas = [{ type: 'gate', dimension: 'both' as const, fields: [{ kind: 'link' as const, name: 'opens', targetTypes: ['exit'], required: false }] }];
    const c = { ...gctx, schemas };
    expect(ids(level([obj(1, 'spawn'), obj(2, 'gate', 10, 10, [p('opens', 'object', 99)])]), c)).toEqual(['level/dangling-link:2']);
    expect(ids(level([obj(1, 'spawn'), obj(2, 'gate', 10, 10, [p('opens', 'object', 1)])]), c)).toEqual(['level/link-target-type:2']);
    expect(ids(level([obj(1, 'spawn'), obj(3, 'exit'), obj(2, 'gate', 10, 10, [p('opens', 'object', 3)])]), c)).toEqual([]);
    expect(ids(level([obj(1, 'spawn'), obj(2, 'gate', 10, 10, [p('opens', 'object', 0)])]), c)).toEqual([]);
  });

  it('F2 a wall too high to jump flags the exit; lowering it clears the issue', () => {
    const tiles = (wallRows: number) => {
      const data = new Array(100).fill(0);
      for (let x = 0; x < 10; x++) data[9 * 10 + x] = 1;
      for (let i = 1; i <= wallRows; i++) data[(9 - i) * 10 + 5] = 1;
      return data;
    };
    const platformer = (rows: number) => ({
      ...level([obj(1, 'spawn', 15, 85), obj(2, 'exit', 95, 85)]),
      layers: [
        { id: 1, type: 'objectgroup', name: 'Objects', objects: [obj(1, 'spawn', 15, 85), obj(2, 'exit', 95, 85)] },
        { id: 2, type: 'tilelayer', name: 'collision', width: 10, height: 10, data: tiles(rows) },
      ],
      tilewidth: 10,
      tileheight: 10,
    });
    const c = { ...gctx, movement: 'platformer' as const };
    expect(ids(platformer(4), c)).toEqual(['level/unreachable-exit:2']);
    expect(ids(platformer(3), c)).toEqual([]);
    expect(validateLevel(platformer(4), c).find((i) => i.rule === 'level/unreachable-exit')!.severity).toBe('warning');
  });
});

describe('gameplay rules edge cases (review)', () => {
  const p = (name: string, type: string, value: unknown) => ({ name, type, value });
  const gctx = { entityTypes: ['spawn', 'exit', 'trigger'], modelAssets: null };

  it('a negative link id is one finding at most, and a string target says to relink', () => {
    const neg = validateLevel(level([obj(1, 'spawn'), obj(2, 'trigger', 10, 10, [p('target', 'object', -1)])]), gctx).map((i) => i.rule);
    expect(neg.filter((r) => r.startsWith('level/dangling') || r === 'level/field-type')).toEqual(['level/field-type']);
    const str = validateLevel(level([obj(1, 'spawn'), obj(2, 'trigger', 10, 10, [p('target', 'string', 'door1')])]), gctx);
    expect(str.find((i) => i.rule === 'level/field-type')!.message).toContain('is a name, not a link; relink it');
  });

  it('an isometric map reads object pixels in tileheight units on both axes', () => {
    const data = new Array(80).fill(0);
    for (let y = 0; y < 8; y++) data[y * 10 + 3] = y === 7 ? 0 : 1;
    const iso = {
      ...level([]),
      orientation: 'isometric', width: 10, height: 8, tilewidth: 64, tileheight: 32,
      layers: [
        { id: 1, type: 'objectgroup', name: 'Objects', objects: [obj(1, 'spawn', 144, 48), obj(2, 'exit', 272, 176)] },
        { id: 2, type: 'tilelayer', name: 'collision', width: 10, height: 8, data },
      ],
    };
    expect(validateLevel(iso, gctx).map((i) => i.rule)).toEqual([]);
  });

  it('a collision layer shorter than the map leaves the uncovered rows empty, not blocked', () => {
    const short = {
      ...level([]),
      layers: [
        { id: 1, type: 'objectgroup', name: 'Objects', objects: [obj(1, 'spawn', 15, 15), obj(2, 'exit', 15, 250)] },
        { id: 2, type: 'tilelayer', name: 'collision', width: 10, height: 5, data: new Array(50).fill(0) },
      ],
    };
    expect(validateLevel(short, gctx).map((i) => i.rule)).toEqual([]);
  });
});

describe('gameplay rules on the starters', () => {
  it('F1 fire on none of the shipped starter levels', async () => {
    const { readdirSync, readFileSync, existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = join(__dirname, '../../../templates/media-game');
    const files = ['bases', 'genres'].flatMap((d) => (existsSync(join(root, d)) ? readdirSync(join(root, d)).map((n) => join(root, d, n, 'levels/level.tmj')) : [])).filter(existsSync);
    expect(files.length).toBeGreaterThan(5);
    const gameplay = new Set(['level/required-field', 'level/field-type', 'level/dangling-link', 'level/link-target-type', 'level/unreachable-exit']);
    for (const f of files) {
      const issues = validateLevel(JSON.parse(readFileSync(f, 'utf8')), { entityTypes: ['spawn', 'exit', 'enemy', 'pickup', 'prop', 'light', 'checkpoint'], modelAssets: null, movement: 'platformer' });
      expect(issues.filter((i) => gameplay.has(i.rule)), f).toEqual([]);
    }
  });
});
