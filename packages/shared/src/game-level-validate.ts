import { entityTypesFor, GAME_ENTITY_DEFAULT_SCHEMAS, type GameEntityField, type GameEntityType } from './game-entity-types';
import { GAME_LEVEL_PROPS, levelProperties, parseGameLevel, type GameLevel } from './game-level';
import type { GameManifest } from './media-game';
import { collisionGridOf, exitReachable, REACH_DEFAULT_JUMP_TILES, type ReachMovement } from './game-level-reach';

/**
 * The level validator (Phase 138 Theme B): deterministic problems an agent (or the editor) should know about.
 * Rules are a registry, {@link LEVEL_RULES}; Phase 142 appends to it (and widens {@link LevelRuleId}).
 * Output order is fixed (severity, rule id, object id, message), so the same level always yields the same list.
 */

export type LevelIssueSeverity = 'error' | 'warning' | 'info';
export type LevelRuleId =
  | 'level/parse'
  | 'level/no-spawn'
  | 'level/duplicate-id'
  | 'level/unknown-type'
  | 'level/out-of-bounds'
  | 'level/bad-size'
  | 'level/missing-model'
  | 'level/required-field'
  | 'level/field-type'
  | 'level/dangling-link'
  | 'level/link-target-type'
  | 'level/unreachable-exit';
export type LevelIssue = { rule: LevelRuleId; severity: LevelIssueSeverity; message: string; objectId?: number; layerId?: number };
export type LevelValidateContext = {
  /** Types the level accepts (`levelEntityTypes`, widened by Phase 142). */
  entityTypes: readonly string[];
  /** Names of the game's `model` assets; `null` means not checked. */
  modelAssets: readonly string[] | null;
  /** The typed schemas the gameplay rules check fields and links against (`entityTypesFor`); default `GAME_ENTITY_DEFAULT_SCHEMAS`. */
  schemas?: readonly GameEntityType[];
  /** How a 2D player moves, for `level/unreachable-exit`; default `top-down` (the permissive fill). */
  movement?: ReachMovement;
};
export type LevelRule = { id: LevelRuleId; run: (level: GameLevel, ctx: LevelValidateContext) => LevelIssue[] };

/** The most issues one run returns. */
export const LEVEL_ISSUES_MAX = 500;

type Obj = { id: number; x: number; y: number; width?: number; height?: number; type?: unknown; class?: unknown; properties?: Array<{ name: string; value?: unknown }> };

type Placed = { object: Obj; layerId: number; type: string };

const PLACED = new WeakMap<GameLevel, Placed[]>();

function placed(level: GameLevel): Placed[] {
  const cached = PLACED.get(level);
  if (cached) return cached;
  const out: Placed[] = [];
  level.layers.forEach((layer, i) => {
    if (layer.type !== 'objectgroup') return;
    for (const raw of layer.objects ?? []) {
      const object = raw as Obj;
      const type = typeof object.type === 'string' && object.type ? object.type : typeof object.class === 'string' ? object.class : '';
      out.push({ object, layerId: typeof (layer as { id?: unknown }).id === 'number' ? (layer as unknown as { id: number }).id : i + 1, type });
    }
  });
  PLACED.set(level, out);
  return out;
}

const label = (p: Placed): string => `Object ${p.object.id}${p.type ? ` (${p.type})` : ''}`;

const CORE_RULES: readonly LevelRule[] = [
  {
    id: 'level/no-spawn',
    run: (level) =>
      placed(level).some((p) => p.type === 'spawn')
        ? []
        : [{ rule: 'level/no-spawn', severity: 'error', message: 'The level has no spawn object, so a player has nowhere to start.' }],
  },
  {
    id: 'level/duplicate-id',
    run: (level) => {
      const counts = new Map<number, number>();
      for (const p of placed(level)) counts.set(p.object.id, (counts.get(p.object.id) ?? 0) + 1);
      return [...counts]
        .filter(([, n]) => n > 1)
        .map(([id, n]): LevelIssue => ({ rule: 'level/duplicate-id', severity: 'error', message: `Object id ${id} is used by ${n} objects.`, objectId: id }));
    },
  },
  {
    id: 'level/unknown-type',
    run: (level, ctx) =>
      placed(level)
        .filter((p) => !ctx.entityTypes.includes(p.type))
        .map((p): LevelIssue => ({
          rule: 'level/unknown-type',
          severity: 'warning',
          message: `${label(p)} has ${p.type ? `unknown type "${p.type}"` : 'no type'}; allowed types are ${ctx.entityTypes.join(', ')}.`,
          objectId: p.object.id,
          layerId: p.layerId,
        })),
  },
  {
    id: 'level/out-of-bounds',
    run: (level) => {
      const w = level.width * level.tilewidth;
      const h = level.height * level.tileheight;
      return placed(level)
        .filter(({ object: o }) => {
          const cx = o.x + (o.width ?? 0) / 2;
          const cy = o.y + (o.height ?? 0) / 2;
          return cx < 0 || cx > w || cy < 0 || cy > h;
        })
        .map((p): LevelIssue => ({ rule: 'level/out-of-bounds', severity: 'warning', message: `${label(p)} is outside the level.`, objectId: p.object.id, layerId: p.layerId }));
    },
  },
  {
    id: 'level/bad-size',
    run: (level) =>
      placed(level)
        .filter(({ object: o }) => [o.width, o.height].some((v) => v !== undefined && (!Number.isFinite(v) || v < 0)))
        .map((p): LevelIssue => ({ rule: 'level/bad-size', severity: 'error', message: `${label(p)} has a negative or invalid size.`, objectId: p.object.id, layerId: p.layerId })),
  },
  {
    id: 'level/missing-model',
    run: (level, ctx) => {
      if (ctx.modelAssets === null || levelProperties(level)[GAME_LEVEL_PROPS.dimension] !== '3d') return [];
      const known = new Set(ctx.modelAssets.flatMap((a) => [a, a.replace(/\.[^./]+$/, '')]));
      const issues: LevelIssue[] = [];
      for (const p of placed(level)) {
        const model = levelProperties(p.object).model;
        if (typeof model === 'string' && model !== '' && !known.has(model)) {
          issues.push({ rule: 'level/missing-model', severity: 'error', message: `${label(p)} uses model "${model}", which is not a model asset.`, objectId: p.object.id, layerId: p.layerId });
        }
      }
      return issues;
    },
  },
];

const BY_ID = (ps: readonly Placed[]): Map<number, Placed> => new Map(ps.map((p) => [p.object.id, p]));

/** The schema for a placed object's type, within the level's dimension; an undeclared type has none (it is untyped, not wrong). */
function schemaOf(ctx: LevelValidateContext, level: GameLevel, type: string): GameEntityType | undefined {
  const dim = levelProperties(level)[GAME_LEVEL_PROPS.dimension] === '3d' ? '3d' : '2d';
  return (ctx.schemas ?? GAME_ENTITY_DEFAULT_SCHEMAS).find((t) => t.type === type && (t.dimension === 'both' || t.dimension === dim));
}

const blank = (v: unknown): boolean => v === undefined || v === null || v === '' || (typeof v === 'number' && Number.isNaN(v));

/** Why `value` does not fit `field`, or `null` when it does (or when the field is unset: that is `required-field`'s job). */
function fieldMisfit(field: GameEntityField, value: unknown): string | null {
  if (blank(value)) return null;
  switch (field.kind) {
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'is not a number';
      if (field.integer && !Number.isInteger(value)) return 'is not a whole number';
      if (field.min !== undefined && value < field.min) return `is below ${field.min}`;
      if (field.max !== undefined && value > field.max) return `is above ${field.max}`;
      return null;
    case 'bool':
      return typeof value === 'boolean' ? null : 'is not true or false';
    case 'enum':
      return typeof value === 'string' && field.options.includes(value) ? null : `is not one of ${field.options.join(', ')}`;
    case 'string':
      if (typeof value !== 'string') return 'is not text';
      return value.length > field.maxLength ? `is longer than ${field.maxLength} characters` : null;
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? null : 'is not a #rrggbb colour';
    case 'asset':
      return typeof value === 'string' ? null : 'is not an asset name';
    case 'link':
      if (typeof value === 'string') return 'is a name, not a link; relink it';
      return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? null : 'is not an object id';
  }
}

const requiredOf = (f: GameEntityField): boolean => 'required' in f && f.required === true;

/** Every link an object carries: its schema's `link` fields plus any Tiled `object` property, as `[field, targetId]`. */
function linksOf(p: Placed, schema: GameEntityType | undefined): Array<[string, number]> {
  const names = new Set<string>(schema?.fields.filter((f) => f.kind === 'link').map((f) => f.name) ?? []);
  for (const prop of p.object.properties ?? []) if ((prop as { type?: unknown }).type === 'object') names.add(prop.name);
  const props = levelProperties(p.object);
  return [...names].flatMap((n): Array<[string, number]> => (typeof props[n] === 'number' && props[n] > 0 ? [[n, props[n] as number]] : []));
}

const GAMEPLAY_RULES: readonly LevelRule[] = [
  {
    id: 'level/required-field',
    run: (level, ctx) =>
      placed(level).flatMap((p) => {
        const props = levelProperties(p.object);
        return (schemaOf(ctx, level, p.type)?.fields ?? [])
          .filter((f) => requiredOf(f) && blank(props[f.name]))
          .map((f): LevelIssue => ({ rule: 'level/required-field', severity: 'error', message: `${label(p)} needs "${f.name}", which is required.`, objectId: p.object.id, layerId: p.layerId }));
      }),
  },
  {
    id: 'level/field-type',
    run: (level, ctx) =>
      placed(level).flatMap((p) => {
        const props = levelProperties(p.object);
        return (schemaOf(ctx, level, p.type)?.fields ?? []).flatMap((f): LevelIssue[] => {
          const why = fieldMisfit(f, props[f.name]);
          return why ? [{ rule: 'level/field-type', severity: 'warning', message: `${label(p)} field "${f.name}" ${why}.`, objectId: p.object.id, layerId: p.layerId }] : [];
        });
      }),
  },
  {
    id: 'level/dangling-link',
    run: (level, ctx) => {
      const ps = placed(level);
      const ids = BY_ID(ps);
      return ps.flatMap((p) =>
        linksOf(p, schemaOf(ctx, level, p.type))
          .filter(([, to]) => !ids.has(to))
          .map(([field, to]): LevelIssue => ({ rule: 'level/dangling-link', severity: 'error', message: `${label(p)} field "${field}" links to object ${to}, which does not exist.`, objectId: p.object.id, layerId: p.layerId })),
      );
    },
  },
  {
    id: 'level/link-target-type',
    run: (level, ctx) => {
      const ps = placed(level);
      const ids = BY_ID(ps);
      return ps.flatMap((p) => {
        const schema = schemaOf(ctx, level, p.type);
        return (schema?.fields ?? []).flatMap((f): LevelIssue[] => {
          if (f.kind !== 'link' || !f.targetTypes?.length) return [];
          const to = levelProperties(p.object)[f.name];
          const target = typeof to === 'number' && to > 0 ? ids.get(to) : undefined;
          if (!target || f.targetTypes.includes(target.type)) return [];
          return [{ rule: 'level/link-target-type', severity: 'warning', message: `${label(p)} field "${f.name}" links to ${label(target)}; expected ${f.targetTypes.join(' or ')}.`, objectId: p.object.id, layerId: p.layerId }];
        });
      });
    },
  },
  {
    id: 'level/unreachable-exit',
    run: (level, ctx) => {
      if (levelProperties(level)[GAME_LEVEL_PROPS.dimension] === '3d') return [];
      const ps = placed(level);
      const spawn = ps.find((p) => p.type === 'spawn');
      const exits = ps.filter((p) => p.type === 'exit');
      const grid = collisionGridOf(level);
      if (!spawn || exits.length === 0 || !grid) return [];
      const jump = levelProperties(level)['midnite.jumpTiles'];
      const centre = (p: Placed) => ({ x: p.object.x + (p.object.width ?? 0) / 2, y: p.object.y + (p.object.height ?? 0) / 2 });
      if (level.orientation !== 'orthogonal' && level.orientation !== 'isometric') return [];
      // Tiled isometric object coordinates are in tileheight units on both axes (the kit's isometric base does the same).
      const tw = level.orientation === 'isometric' ? level.tileheight : level.tilewidth;
      const result = exitReachable(grid, { w: tw, h: level.tileheight }, centre(spawn), exits.map(centre), {
        movement: ctx.movement ?? 'top-down',
        jumpTiles: typeof jump === 'number' && jump >= 0 ? jump : REACH_DEFAULT_JUMP_TILES,
      });
      if (result === 'too-large') return [{ rule: 'level/unreachable-exit', severity: 'info', message: 'Level too large to check reachability.' }];
      if (result !== 'unreachable') return [];
      return [{ rule: 'level/unreachable-exit', severity: 'warning', message: 'No walkable path from the spawn to any exit.', objectId: exits[0]!.object.id, layerId: exits[0]!.layerId }];
    },
  },
];

/** Phase 138 B's rules, then Phase 142 F's gameplay rules appended; order only matters for ids, output is sorted. */
export const LEVEL_RULES: readonly LevelRule[] = [...CORE_RULES, ...GAMEPLAY_RULES];

const SEVERITY_ORDER: Record<LevelIssueSeverity, number> = { error: 0, warning: 1, info: 2 };
const cmp = (a: string | number, b: string | number): number => (a < b ? -1 : a > b ? 1 : 0);

/** Never throws. Sorted by severity, rule id, object id (ascending, none first), message; capped at {@link LEVEL_ISSUES_MAX}. */
export function validateLevel(level: unknown, ctx: LevelValidateContext): LevelIssue[] {
  const parsed = parseGameLevel(level);
  const issues: LevelIssue[] = parsed.ok
    ? LEVEL_RULES.flatMap((rule) => rule.run(parsed.level, ctx))
    : parsed.issues.map((i): LevelIssue => ({ rule: 'level/parse', severity: 'error', message: `The level does not parse: ${i.path}: ${i.message}` }));
  return issues
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        cmp(a.rule, b.rule) ||
        cmp(a.objectId ?? -1, b.objectId ?? -1) ||
        cmp(a.message, b.message) ||
        cmp(a.layerId ?? -1, b.layerId ?? -1),
    )
    .slice(0, LEVEL_ISSUES_MAX);
}

/** The validator context a game's manifest implies: its typed entity schemas and how a 2D player moves. */
export function levelValidateContext(
  manifest: Pick<GameManifest, 'entityTypes' | 'perspective'> | null | undefined,
  level: unknown,
  modelAssets: readonly string[] | null,
  entityTypes: readonly string[],
): LevelValidateContext {
  const dim = parseGameLevel(level);
  return {
    entityTypes,
    modelAssets,
    schemas: entityTypesFor(manifest, dim.ok ? dim.dimension : '2d'),
    movement: manifest?.perspective === 'platformer' ? 'platformer' : 'top-down',
  };
}
