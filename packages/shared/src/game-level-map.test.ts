import { describe, expect, it } from 'vitest';

import { GAME_LEVEL_PROPS, levelEnvironment, levelProperties } from './game-level';
import { applyLevelOps, type LevelOp } from './game-level-ops';

const level = (properties?: Array<{ name: string; type: string; value: unknown }>) => ({
  type: 'map',
  orientation: 'orthogonal',
  infinite: false,
  width: 4,
  height: 4,
  tilewidth: 16,
  tileheight: 16,
  layers: [{ type: 'objectgroup', name: 'objects', objects: [] }],
  tilesets: [],
  ...(properties ? { properties } : {}),
});
const run = (ops: LevelOp[], properties?: Array<{ name: string; type: string; value: unknown }>) => applyLevelOps(level(properties), ops, { unit: 'px', entityTypes: ['spawn'] });
const message = (ops: LevelOp[], properties?: Array<{ name: string; type: string; value: unknown }>) => {
  const result = run(ops, properties);
  return result.ok ? null : result.errors.map((e) => e.message).join('; ');
};

describe('map op (Phase 144 J)', () => {
  it('J1: timeOfDay 30 fails, 18 applies', () => {
    expect(message([{ op: 'map', set: { [GAME_LEVEL_PROPS.timeOfDay]: 30 } }])).toMatch(/midnite\.timeOfDay: 30 is outside 0 to 24/);
    const ok = run([{ op: 'map', set: { [GAME_LEVEL_PROPS.timeOfDay]: 18 } }]);
    expect(ok.ok && levelEnvironment(ok.level as never).timeOfDay).toBe(18);
    expect(ok.ok && (ok.level.properties as Array<{ type: string }>)[0]!.type).toBe('float');
  });

  it('sets, replaces and unsets in one op, leaving other properties alone', () => {
    const start = [{ name: 'midnite.sky', type: 'string', value: 'day' }, { name: 'custom', type: 'string', value: 'keep' }];
    const result = run([{ op: 'map', set: { 'midnite.sky': 'dusk', 'midnite.fog': true }, unset: ['custom'] }], start);
    expect(result.ok && levelProperties(result.level as never)).toEqual({ 'midnite.sky': 'dusk', 'midnite.fog': true });
  });

  it('validates each property against the environment ranges', () => {
    const bad: Array<Record<string, string | number | boolean>> = [
      { 'midnite.sky': 'plaid' },
      { 'midnite.post': 'noir' },
      { 'midnite.sunAzimuth': 361 },
      { 'midnite.sunElevation': -11 },
      { 'midnite.sunElevation': 91 },
      { 'midnite.fog': 'yes' },
      { 'midnite.fogNear': -1 },
      { 'midnite.timeScale': -1 },
      { 'midnite.floorHeight': 0 },
      { 'midnite.streamRadius': 0 },
      { 'midnite.streamHysteresis': -1 },
    ];
    for (const set of bad) {
      expect(message([{ op: 'map', set }]), JSON.stringify(set)).not.toBeNull();
    }
    const good: Array<Record<string, string | number | boolean>> = [{ 'midnite.sunElevation': -10 }, { 'midnite.sunAzimuth': 360 }, { 'midnite.timeOfDay': 0 }, { 'midnite.streamRadius': 40, 'midnite.streamHysteresis': 0 }, { 'midnite.floorHeight': 4 }];
    for (const set of good) {
      expect(message([{ op: 'map', set }]), JSON.stringify(set)).toBeNull();
    }
  });

  it('fogNear must stay below fogFar, counting what the level already holds', () => {
    expect(message([{ op: 'map', set: { 'midnite.fogNear': 50, 'midnite.fogFar': 40 } }])).toMatch(/fogNear \(50\) must be less than/);
    const held = [{ name: 'midnite.fogFar', type: 'float', value: 40 }];
    expect(message([{ op: 'map', set: { 'midnite.fogNear': 50 } }], held)).toMatch(/must be less than/);
    expect(message([{ op: 'map', set: { 'midnite.fogNear': 10 } }], held)).toBeNull();
  });

  it('refuses midnite.* names it does not own, an empty op and a name in set and unset', () => {
    expect(message([{ op: 'map', set: { 'midnite.dimension': '3d' } }])).toMatch(/not a map property/);
    expect(message([{ op: 'map', unset: ['midnite.terrain'] }])).toMatch(/not a map property/);
    expect(message([{ op: 'map' }])).toMatch(/needs `set` or `unset`/);
    expect(message([{ op: 'map', set: { 'midnite.sky': 'day' }, unset: ['midnite.sky'] }])).toMatch(/both/);
  });

  it('treats names like constructor and __proto__ as plain custom properties, and bounds the fog distances', () => {
    const result = run([{ op: 'map', set: { constructor: 1, toString: 'x' } }]);
    expect(result.ok && (result.level.properties as Array<{ name: string }>).map((p) => p.name)).toEqual(['constructor', 'toString']);
    const unparsed = JSON.parse('{"op":"map","set":{"__proto__":1}}') as LevelOp;
    expect(() => run([unparsed])).not.toThrow();
    expect(message([{ op: 'map', set: { 'midnite.fogFar': 1e300 } }])).toMatch(/outside 0 to/);
  });

  it('is all-or-nothing with the other ops in the batch', () => {
    const result = run([{ op: 'add', entity: { type: 'spawn', x: 1, y: 1 } }, { op: 'map', set: { 'midnite.timeOfDay': 30 } }]);
    expect(result.ok).toBe(false);
  });

  it('never mutates its input and drops an emptied properties list', () => {
    const start = level([{ name: 'midnite.sky', type: 'string', value: 'day' }]);
    const frozen = structuredClone(start);
    const result = applyLevelOps(start, [{ op: 'map', unset: ['midnite.sky'] }], { unit: 'px', entityTypes: [] });
    expect(start).toEqual(frozen);
    expect(result.ok && result.level.properties).toEqual([]);
  });
});
