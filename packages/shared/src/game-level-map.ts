import { z } from 'zod';

import {
  GAME_LEVEL_PROPS,
  LEVEL_POST_PRESETS,
  LEVEL_SKY_PRESETS,
  LEVEL_SUN_AZIMUTH_MAX,
  LEVEL_SUN_ELEVATION_MAX,
  LEVEL_SUN_ELEVATION_MIN,
  LEVEL_TIME_OF_DAY_MAX,
  levelProperties,
} from './game-level';
import { LevelPropertyValueSchema, type LevelPropertyValue } from './game-level-entity';

/**
 * Phase 144 Theme J: the `map` level op. It sets and unsets map properties in the batch's all-or-nothing, undoable
 * change, and is applied by `applyLevelOps` to the level it lands on (the open editor's state, or the file inside the
 * write queue), so it never writes a property block computed from an older read.
 *
 * Every `midnite.*` name a map holds is validated against the range the editor and the kit already enforce
 * (`LEVEL_*` constants in `game-level.ts`); a value out of range FAILS the op where the editor's popover would clamp.
 * A `midnite.*` name this op does not own (the dimension, the terrain, a layer's floor or section tag) is refused,
 * and any other name is a free-form custom property.
 */
export const MAP_PROP_NAME_MAX = 128;
export const MAP_OP_NAMES_MAX = 40;

const NameSchema = z.string().min(1).max(MAP_PROP_NAME_MAX);

export const MapOpSchema = z.object({
  op: z.literal('map'),
  /** Property name → value; a number is stored as a float (a whole custom number as an int). */
  set: z.record(NameSchema, LevelPropertyValueSchema).refine((o) => Object.keys(o).length <= MAP_OP_NAMES_MAX, `A map op sets at most ${MAP_OP_NAMES_MAX} properties.`).optional(),
  /** Property names to remove (a name that is absent is not an error). */
  unset: z.array(NameSchema).max(MAP_OP_NAMES_MAX).optional(),
});
export type MapOp = z.infer<typeof MapOpSchema>;

export const isMapOp = (op: { op: string }): op is MapOp => op.op === 'map';

type Rule = (value: LevelPropertyValue) => string | null;

const range = (min: number, max: number): Rule => (v) => (typeof v !== 'number' ? 'must be a number' : v < min || v > max ? `${v} is outside ${min} to ${max}` : null);
const atLeast = (min: number, exclusive = false): Rule => (v) =>
  typeof v !== 'number' ? 'must be a number' : (exclusive ? v <= min : v < min) ? `${v} must be ${exclusive ? 'above' : 'at least'} ${min}` : null;
const finiteNumber: Rule = (v) => (typeof v === 'number' ? null : 'must be a number');
const text: Rule = (v) => (typeof v === 'string' && v.trim() !== '' ? null : 'must be non-empty text');
const flag: Rule = (v) => (typeof v === 'boolean' ? null : 'must be true or false');
const preset = (list: readonly string[]): Rule => (v) => (typeof v === 'string' && list.includes(v) ? null : `${JSON.stringify(v)} is not one of ${list.join(', ')}`);

/** The map properties this op owns, each with its check: the same ranges `levelEnvironment` reads. */
const MAP_RULES: Readonly<Record<string, Rule>> = {
  [GAME_LEVEL_PROPS.weather]: text,
  [GAME_LEVEL_PROPS.weatherOptions]: text,
  [GAME_LEVEL_PROPS.timeOfDay]: range(0, LEVEL_TIME_OF_DAY_MAX),
  [GAME_LEVEL_PROPS.timeScale]: atLeast(0),
  [GAME_LEVEL_PROPS.sky]: preset(LEVEL_SKY_PRESETS),
  [GAME_LEVEL_PROPS.sunAzimuth]: range(0, LEVEL_SUN_AZIMUTH_MAX),
  [GAME_LEVEL_PROPS.sunElevation]: range(LEVEL_SUN_ELEVATION_MIN, LEVEL_SUN_ELEVATION_MAX),
  [GAME_LEVEL_PROPS.fog]: flag,
  [GAME_LEVEL_PROPS.fogNear]: range(0, Number.MAX_SAFE_INTEGER),
  [GAME_LEVEL_PROPS.fogFar]: range(0, Number.MAX_SAFE_INTEGER),
  [GAME_LEVEL_PROPS.post]: preset(LEVEL_POST_PRESETS),
  [GAME_LEVEL_PROPS.floorHeight]: atLeast(0, true),
  [GAME_LEVEL_PROPS.streamRadius]: atLeast(0, true),
  [GAME_LEVEL_PROPS.streamHysteresis]: atLeast(0),
  [GAME_LEVEL_PROPS.metresPerTile]: atLeast(0, true),
  [GAME_LEVEL_PROPS.groundY]: finiteNumber,
  [GAME_LEVEL_PROPS.originX]: finiteNumber,
  [GAME_LEVEL_PROPS.originY]: finiteNumber,
  'midnite.jumpTiles': atLeast(0),
};

/** The names the `set` of a map op may carry that start with `midnite.` and are owned by it. */
export const MAP_OP_PROPS: readonly string[] = Object.keys(MAP_RULES);

const owned = (name: string): boolean => Object.hasOwn(MAP_RULES, name);
const isReserved = (name: string): boolean => name.startsWith('midnite') && !owned(name);

type MapProperty = { name: string; type?: string; value?: unknown };

/**
 * Apply one `map` op to a level's `properties`. Returns the new list (`undefined` when it ends up empty and was empty
 * before) or `{ error }`; the input list is never mutated.
 */
export function applyMapOp(properties: readonly MapProperty[] | undefined, op: MapOp): { properties: MapProperty[] | undefined } | { error: string } {
  const set = Object.entries(op.set ?? {});
  const unset = op.unset ?? [];
  if (set.length === 0 && unset.length === 0) return { error: 'A map op needs `set` or `unset`.' };
  if (set.length > MAP_OP_NAMES_MAX) return { error: `A map op sets at most ${MAP_OP_NAMES_MAX} properties.` };
  for (const [name, value] of set) {
    if (isReserved(name)) return { error: `"${name}" is not a map property this op owns — midnite.* names it writes: ${MAP_OP_PROPS.join(', ')}.` };
    const problem = owned(name) ? MAP_RULES[name]!(value) : null;
    if (problem) return { error: `${name}: ${problem}.` };
    if (unset.includes(name)) return { error: `"${name}" is in both \`set\` and \`unset\`.` };
  }
  for (const name of unset) if (isReserved(name)) return { error: `"${name}" is not a map property this op owns — midnite.* names it removes: ${MAP_OP_PROPS.join(', ')}.` };

  let list: MapProperty[] = [...(properties ?? [])];
  for (const [name, value] of set) {
    const type = typeof value === 'boolean' ? 'bool' : typeof value === 'number' ? (owned(name) || !Number.isInteger(value) ? 'float' : 'int') : 'string';
    const at = list.findIndex((p) => p.name === name);
    if (at >= 0) list[at] = { ...list[at]!, type, value };
    else list.push({ name, type, value });
  }
  if (unset.length) list = list.filter((p) => !unset.includes(p.name));

  // The fog range is read as a pair: `fogNear` must stay below `fogFar` on the level as it will be.
  const after = levelProperties({ properties: list });
  const near = after[GAME_LEVEL_PROPS.fogNear];
  const far = after[GAME_LEVEL_PROPS.fogFar];
  if (typeof near === 'number' && typeof far === 'number' && near >= far && (op.set?.[GAME_LEVEL_PROPS.fogNear] !== undefined || op.set?.[GAME_LEVEL_PROPS.fogFar] !== undefined)) {
    return { error: `${GAME_LEVEL_PROPS.fogNear} (${near}) must be less than ${GAME_LEVEL_PROPS.fogFar} (${far}).` };
  }
  return { properties: list.length || properties ? list : undefined };
}
