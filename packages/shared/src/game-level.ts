import { z } from 'zod';

import { GameIdRequest, GameSceneNameSchema, type GameManifestIssue } from './media-game';

/**
 * Game levels (Phase 132 Theme C): a level is a Tiled JSON map, one file per scene at `levels/<scene>.tmj` in
 * the game's own repo. This module is the app's side of the format — how a map is read loosely (a map saved by
 * Tiled carries fields this app never writes, and they must round-trip), the map properties that say which
 * dimension a level is, and the 3D plan-view mapping the editor's inspector shows and the kit builds from.
 *
 * `GameSceneNameSchema` and `GAME_LEVEL_PARAM` live in `media-game.ts` (the manifest and the runner need them);
 * both reach the shared barrel from there.
 */
export const GAME_LEVELS_DIR = 'levels';
export const GAME_LEVEL_EXT = '.tmj';
export const GAME_LEVEL_MAX_BYTES = 4 * 1024 * 1024;
/** Embedded tileset images a `levelGet` answers with are capped together at this. */
export const GAME_LEVEL_IMAGES_MAX_BYTES = 8 * 1024 * 1024;

/** The entity palette the editor offers; custom types are allowed in the file. */
export const GAME_LEVEL_ENTITY_TYPES_2D = ['spawn', 'exit', 'enemy', 'pickup', 'hazard', 'checkpoint', 'trigger', 'npc', 'spawner'] as const;
export const GAME_LEVEL_ENTITY_TYPES_3D = ['spawn', 'exit', 'prop', 'enemy', 'pickup', 'light', 'checkpoint', 'trigger', 'npc', 'path', 'spawner'] as const;

export type GameLevelDimension = '2d' | '3d';

/** Map property names. */
export const GAME_LEVEL_PROPS = {
  level: 'midnite.level',
  dimension: 'midnite.dimension',
  metresPerTile: 'midnite.metresPerTile',
  terrain: 'midnite.terrain',
  /** Further terrain packs round the primary one: a JSON array of `{ name, minX, minZ, maxX, maxZ }` (world metres), earlier first where they overlap. */
  terrainPacks: 'midnite.terrainPacks',
  groundY: 'midnite.groundY',
  /** World X (metres) of the map's top-left corner; default 0. */
  originX: 'midnite.originX',
  /** World Z (metres) of the map's top-left corner; default 0. */
  originY: 'midnite.originY',
  /** `auto` (the game decides) or one of the game's weather kinds; absent = `auto`. */
  weather: 'midnite.weather',
  /** Comma-separated weather kinds the game knows, for the editor's list. The editor never writes it. */
  weatherOptions: 'midnite.weatherOptions',
  /** Clock at level start, hours 0-24; absent = the game's default. */
  timeOfDay: 'midnite.timeOfDay',
  /** Game clock speed relative to the game's default (1 = default, 0 = frozen); absent = 1. */
  timeScale: 'midnite.timeScale',
  /** Sky preset name (`LEVEL_SKY_PRESETS`); absent = the game's own. Phase 144. */
  sky: 'midnite.sky',
  /** Sun azimuth in degrees, 0-360; absent = follow the time of day. */
  sunAzimuth: 'midnite.sunAzimuth',
  /** Sun elevation in degrees, -10 to 90; absent = follow the time of day. */
  sunElevation: 'midnite.sunElevation',
  /** Fog on or off; absent = the game's own. */
  fog: 'midnite.fog',
  /** Fog start and end in metres; absent = the game's own. */
  fogNear: 'midnite.fogNear',
  fogFar: 'midnite.fogFar',
  /** Post-processing preset (`LEVEL_POST_PRESETS`); absent = the game's own. */
  post: 'midnite.post',
  /** On a layer or group layer (Phase 144 G): the integer floor its objects stand on; absent = 0. */
  floor: 'midnite.floor',
  /** Metres between floors, on a layer or the map; absent = {@link LEVEL_FLOOR_HEIGHT_DEFAULT}. */
  floorHeight: 'midnite.floorHeight',
  /** On a Tiled group layer (Phase 144 H): the group is a named section of the level. */
  section: 'midnite.section',
  /** Phase 144 I: metres from a section's bounds within which the 3D kit builds it; absent = build everything at load. */
  streamRadius: 'midnite.streamRadius',
  /** Extra metres beyond the radius before a built section is disposed of; absent = a quarter of the radius, at least 1. */
  streamHysteresis: 'midnite.streamHysteresis',
} as const;

/** Metres between floors when neither the layer nor the map says. */
export const LEVEL_FLOOR_HEIGHT_DEFAULT = 3;

/** The weather value meaning "the game decides". */
export const LEVEL_WEATHER_AUTO = 'auto';
export const LEVEL_TIME_OF_DAY_MAX = 24;

/** The kit's `SKY_PRESETS` keys (`kit/core/sky.js`), pinned by `game-level-environment.test.ts`. */
export const LEVEL_SKY_PRESETS = ['day', 'dawn', 'dusk', 'night', 'overcast'] as const;
export const LEVEL_POST_PRESETS = ['none', 'soft', 'vivid', 'cinematic'] as const;
export type LevelSkyPreset = (typeof LEVEL_SKY_PRESETS)[number];
export type LevelPostPreset = (typeof LEVEL_POST_PRESETS)[number];
export const LEVEL_SUN_AZIMUTH_MAX = 360;
export const LEVEL_SUN_ELEVATION_MIN = -10;
export const LEVEL_SUN_ELEVATION_MAX = 90;

export type LevelEnvironment = {
  /** `auto` or a weather kind. */
  weather: string;
  /** `auto` first, then the game's kinds; just `['auto']` when the level names none (the editor then offers free text). */
  weatherOptions: string[];
  /** Hours 0-24, or `null` for the game's default. */
  timeOfDay: number | null;
  timeScale: number;
  /** Phase 144: `null` = not set, the game's own. */
  sky: LevelSkyPreset | null;
  /** Degrees 0-360. */
  sunAzimuth: number | null;
  /** Degrees -10 to 90. */
  sunElevation: number | null;
  fog: boolean | null;
  /** Metres; `fogNear < fogFar` or both read `null`. */
  fogNear: number | null;
  fogFar: number | null;
  post: LevelPostPreset | null;
};

const looseProperties = z.array(z.object({ name: z.string(), type: z.string().optional(), value: z.unknown() }).passthrough());

const LooseObject = z
  .object({
    id: z.number(),
    x: z.number(),
    y: z.number(),
    width: z.number().optional(),
    height: z.number().optional(),
    rotation: z.number().optional(),
    properties: looseProperties.optional(),
  })
  .passthrough();

/** A layer: tile layers carry `data`, object groups `objects`; any other kind is kept untouched. */
const LooseLayer = z
  .object({ type: z.string(), name: z.string().optional(), data: z.array(z.number()).optional(), objects: z.array(LooseObject).optional(), properties: looseProperties.optional() })
  .passthrough()
  .superRefine((layer, ctx) => {
    if (layer.type === 'tilelayer' && !layer.data) ctx.addIssue({ code: 'custom', message: `Tile layer "${layer.name ?? ''}" has no data.` });
    if (layer.type === 'objectgroup' && !layer.objects) ctx.addIssue({ code: 'custom', message: `Object layer "${layer.name ?? ''}" has no objects.` });
  });

const LooseTileset = z
  .object({ name: z.string().optional(), source: z.string().optional() })
  .passthrough()
  .superRefine((tileset, ctx) => {
    if (tileset.source !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `Tileset "${tileset.name ?? tileset.source}" is external. Embed it (Tiled ▸ Map ▸ Embed Tileset) and save again.`,
      });
    }
  });

/** A loose read of a Tiled map: `.passthrough()` everywhere so fields this app never writes survive a round trip. */
export const GameLevelSchema = z
  .object({
    type: z.literal('map'),
    orientation: z.enum(['orthogonal', 'isometric']),
    infinite: z
      .boolean()
      .refine((v) => !v, 'Infinite maps are not supported. Turn off “Infinite” in the map’s properties in Tiled and save again.'),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    tilewidth: z.number().int().positive(),
    tileheight: z.number().int().positive(),
    layers: z.array(LooseLayer),
    tilesets: z.array(LooseTileset),
    properties: looseProperties.optional(),
  })
  .passthrough();
export type GameLevel = z.infer<typeof GameLevelSchema>;

export type GameLevelParse =
  | { ok: true; level: GameLevel; dimension: GameLevelDimension }
  | { ok: false; issues: GameManifestIssue[] };

/** A Tiled `properties` array as a name → value record (the first of a repeated name wins). */
export function levelProperties(level: { properties?: ReadonlyArray<{ name: string; value?: unknown }> | undefined }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of level.properties ?? []) if (!(p.name in out)) out[p.name] = p.value;
  return out;
}

/** Never throws — a level may be hand-edited or saved by Tiled. */
export function parseGameLevel(value: unknown): GameLevelParse {
  const parsed = GameLevelSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.') || '(root)', message: issue.message })) };
  }
  const level = parsed.data;
  return { ok: true, level, dimension: levelProperties(level)[GAME_LEVEL_PROPS.dimension] === '3d' ? '3d' : '2d' };
}

const finite = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** `midnite.metresPerTile`, default 1; a non-positive value reads as 1. */
export function metresPerTile(level: { properties?: ReadonlyArray<{ name: string; value?: unknown }> | undefined }): number {
  const v = finite(levelProperties(level)[GAME_LEVEL_PROPS.metresPerTile], 1);
  return v > 0 ? v : 1;
}

type LevelScale = { tilewidth: number; tileheight: number; properties?: ReadonlyArray<{ name: string; value?: unknown }> | undefined };

/**
 * `midnite.originX` / `midnite.originY` (Phase 141): the world position, in metres, of the map's top-left corner.
 * Object pixels stay relative to that corner, so `world = origin + px / tilewidth × metresPerTile`. Both default
 * to 0, so a level without them sits at world 0..W as it always did. A non-number reads as 0.
 */
export function levelOrigin(level: { properties?: ReadonlyArray<{ name: string; value?: unknown }> | undefined }): { x: number; z: number } {
  const props = levelProperties(level);
  return { x: finite(props[GAME_LEVEL_PROPS.originX], 0), z: finite(props[GAME_LEVEL_PROPS.originY], 0) };
}

/** A map-pixel point (relative to the map's top-left corner) as world metres `[x, z]`, origin included. */
export function levelPixelsToWorld(level: LevelScale, px: number, py: number): [number, number] {
  const mpt = metresPerTile(level);
  const o = levelOrigin(level);
  return [o.x + (px / level.tilewidth) * mpt, o.z + (py / level.tileheight) * mpt];
}

/** The inverse of {@link levelPixelsToWorld}: world metres `x`, `z` as a map-pixel point. */
export function levelWorldToPixels(level: LevelScale, x: number, z: number): { x: number; y: number } {
  const mpt = metresPerTile(level);
  const o = levelOrigin(level);
  return { x: ((x - o.x) / mpt) * level.tilewidth, y: ((z - o.z) / mpt) * level.tileheight };
}

/** The raw Tiled object fields {@link levelEntityToWorld} reads. */
export type LevelEntityInput = {
  x: number;
  y: number;
  width?: number | undefined;
  height?: number | undefined;
  rotation?: number | undefined;
  properties?: ReadonlyArray<{ name: string; value?: unknown }> | undefined;
};

export type LevelWorldPlacement = {
  /** Metres. `y` is `null` when the entity has no `elevation`: snap to the terrain or `midnite.groundY`. */
  position: [number, number | null, number];
  /** Radians, three's `rotation.y`: Tiled's clockwise-from-above `rotation` negated. */
  yaw: number;
  /** Radians. */
  pitch: number;
  roll: number;
  scale: number;
  /** Metres: footprint x, `sizeY` (default 3), footprint z. A point has a zero footprint. */
  size: [number, number, number];
  /** Phase 144 G: metres the object's floor lifts it (`floor × floorHeight`), present only when non-zero. Already in `position[1]` when there is an `elevation`; add it to the ground height when `position[1]` is `null`. */
  floorOffset?: number;
};

const DEG = Math.PI / 180;

/** A layer's floor and the metres between floors, as {@link levelEntityToWorld} adds them. */
export type LevelFloorRef = { floor: number; floorHeight: number };

type PropHolder = { properties?: ReadonlyArray<{ name: string; value?: unknown }> | undefined };

/** The floor a layer's own properties name (`midnite.floor`, an integer) or `null` when untagged. */
export function layerOwnFloor(layer: PropHolder): number | null {
  const v = levelProperties(layer)[GAME_LEVEL_PROPS.floor];
  return typeof v === 'number' && Number.isInteger(v) ? v : null;
}

/** The metres between floors for a layer: its own `midnite.floorHeight`, else the map's, else the default. Non-positive reads as unset. */
export function layerFloorHeight(level: PropHolder, layer?: PropHolder): number {
  const pick = (h: PropHolder | undefined): number | null => {
    const v = h ? levelProperties(h)[GAME_LEVEL_PROPS.floorHeight] : undefined;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  };
  return pick(layer) ?? pick(level) ?? LEVEL_FLOOR_HEIGHT_DEFAULT;
}

/**
 * Decision 3's mapping from a plan-view Tiled object to world metres: `worldX = x / tilewidth × mpt`,
 * `worldZ = y / tileheight × mpt`, each plus the level's {@link levelOrigin} (0 unless `midnite.originX/Y` say so). A rectangle's position is its centre, computed with Tiled's rotation about
 * the object's own origin (clockwise on screen). `floor` (its layer's, from `levelFloorOf`) lifts it by `floor × floorHeight` (Phase 144 G). The kit's `toWorld3d` is the same function in JS;
 * `kit-level.test.ts` pins them together.
 */
export function levelEntityToWorld(entity: LevelEntityInput, level: { tilewidth: number; tileheight: number; properties?: ReadonlyArray<{ name: string; value?: unknown }> | undefined }, floor?: LevelFloorRef): LevelWorldPlacement {
  const mpt = metresPerTile(level);
  const props = levelProperties(entity);
  const origin = levelOrigin(level);
  const w = finite(entity.width, 0);
  const h = finite(entity.height, 0);
  const rotation = finite(entity.rotation, 0);
  const theta = rotation * DEG;
  const cx = entity.x + (w / 2) * Math.cos(theta) - (h / 2) * Math.sin(theta);
  const cy = entity.y + (w / 2) * Math.sin(theta) + (h / 2) * Math.cos(theta);
  const elevation = props.elevation;
  const floorOffset = floor ? floor.floor * floor.floorHeight : 0;
  return {
    position: [origin.x + (cx / level.tilewidth) * mpt, typeof elevation === 'number' && Number.isFinite(elevation) ? elevation + floorOffset : null, origin.z + (cy / level.tileheight) * mpt],
    yaw: -rotation * DEG,
    pitch: finite(props.pitch, 0) * DEG,
    roll: finite(props.roll, 0) * DEG,
    scale: finite(props.scale, 1),
    size: [(w / level.tilewidth) * mpt, finite(props.sizeY, 3), (h / level.tileheight) * mpt],
    ...(floorOffset !== 0 ? { floorOffset } : {}),
  };
}

// --- IPC ------------------------------------------------------------------------

const IssueSchema = z.object({ path: z.string(), message: z.string() });

export const GameLevelsRequestSchema = GameIdRequest;
export const GameLevelListEntrySchema = z.object({
  scene: z.string(),
  bytes: z.number().int().nonnegative(),
  dimension: z.enum(['2d', '3d']).nullable(),
  issue: z.string().nullable(),
});
export const GameLevelsResultSchema = z.object({
  scenes: z.array(GameLevelListEntrySchema),
  start: z.string().nullable(),
  readsLevels: z.boolean(),
});
export type GameLevelsResult = z.infer<typeof GameLevelsResultSchema>;

export const GameLevelGetRequestSchema = z.object({ gameId: z.string().min(1), scene: GameSceneNameSchema });
/** A 3D level's terrain, only as an extent: the pack's bounds in metres (X right, Z down) and its drape image when it carries one. */
/** The largest side of a height grid sent to the editor. */
export const GAME_LEVEL_HEIGHTS_MAX_SIDE = 257;
/**
 * Ground heights over an extent, as a `cols` × `rows` grid of vertices (row-major, Z down the rows, the first and
 * last on the extent's edges). `data` is base64 of little-endian uint16: a value `v` is `min + (v / 65535) × (max − min)` metres.
 */
export const GameLevelHeightsSchema = z.object({
  minX: z.number(),
  minZ: z.number(),
  maxX: z.number(),
  maxZ: z.number(),
  cols: z.number().int().min(2).max(GAME_LEVEL_HEIGHTS_MAX_SIDE),
  rows: z.number().int().min(2).max(GAME_LEVEL_HEIGHTS_MAX_SIDE),
  min: z.number(),
  max: z.number(),
  data: z.string(),
});
export type GameLevelHeights = z.infer<typeof GameLevelHeightsSchema>;

/**
 * The part of a terrain a level works in, in more detail than the whole-terrain preview can carry: a crop of the
 * drape at its own resolution, and the pack's roads and building footprints inside the area. Sent when the level is
 * much smaller than its terrain (a 1.6 km level on a 10 km terrain), where the preview is ~10 m to the pixel.
 * Roads and buildings are flat `[x, z, x, z, …]` runs in world metres, so the plan draws them sharp at any zoom.
 */
export const GameLevelTerrainDetailSchema = z.object({
  minX: z.number(),
  minZ: z.number(),
  maxX: z.number(),
  maxZ: z.number(),
  preview: z.string().nullable(),
  roads: z.array(z.object({ width: z.number(), points: z.array(z.number()) })),
  buildings: z.array(z.array(z.number())),
  /** Flat `[baseY, height, …]` metres, one pair per entry of `buildings`, when the pack states them. */
  buildingHeights: z.array(z.number()).optional(),
  /** The ground under this extent at the heightfield's own spacing, when the pack has one. */
  heights: GameLevelHeightsSchema.optional(),
});
export type GameLevelTerrainDetail = z.infer<typeof GameLevelTerrainDetailSchema>;

/** The most further packs a level may name. */
export const GAME_LEVEL_TERRAIN_PACKS_MAX = 8;

/** A further terrain pack as the level places it: its drape and coarse ground over the rectangle the level gives it. */
export const GameLevelTerrainPackSchema = z.object({
  name: z.string(),
  minX: z.number(),
  minZ: z.number(),
  maxX: z.number(),
  maxZ: z.number(),
  preview: z.string().nullable(),
  heights: GameLevelHeightsSchema.optional(),
});
export type GameLevelTerrainPack = z.infer<typeof GameLevelTerrainPackSchema>;

export const GameLevelTerrainSchema = z.object({
  name: z.string(),
  minX: z.number(),
  minZ: z.number(),
  maxX: z.number(),
  maxZ: z.number(),
  preview: z.string().nullable(),
  detail: GameLevelTerrainDetailSchema.optional(),
  /** The whole terrain's ground, coarse, when the pack has a heightfield: the 3D view's relief. */
  heights: GameLevelHeightsSchema.optional(),
  /** The packs `midnite.terrainPacks` places round this one, in the level's order: an earlier one lies over a later one, and this terrain over them all. */
  packs: z.array(GameLevelTerrainPackSchema).max(GAME_LEVEL_TERRAIN_PACKS_MAX).optional(),
});
export type GameLevelTerrain = z.infer<typeof GameLevelTerrainSchema>;

export type TerrainPlacement = { name: string; minX: number; minZ: number; maxX: number; maxZ: number };

/** `midnite.terrainPacks` as placements: bad JSON, a bad entry or an empty rectangle is left out, and only the first {@link GAME_LEVEL_TERRAIN_PACKS_MAX} count. */
export function terrainPlacements(value: unknown): TerrainPlacement[] {
  if (typeof value !== 'string' || value.trim() === '') return [];
  let list: unknown;
  try {
    list = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: TerrainPlacement[] = [];
  for (const e of list as Array<Record<string, unknown> | null>) {
    if (!e || typeof e.name !== 'string' || e.name === '') continue;
    const { minX, minZ, maxX, maxZ } = e;
    if (![minX, minZ, maxX, maxZ].every((n) => typeof n === 'number' && Number.isFinite(n))) continue;
    if (!((maxX as number) > (minX as number)) || !((maxZ as number) > (minZ as number))) continue;
    out.push({ name: e.name, minX: minX as number, minZ: minZ as number, maxX: maxX as number, maxZ: maxZ as number });
    if (out.length === GAME_LEVEL_TERRAIN_PACKS_MAX) break;
  }
  return out;
}

type TerrainRect = Pick<GameLevelTerrain, 'minX' | 'minZ' | 'maxX' | 'maxZ'>;

/** The rectangle round a terrain and every pack placed with it. */
export function terrainExtent(terrain: TerrainRect & { packs?: readonly TerrainRect[] | undefined }): { minX: number; minZ: number; maxX: number; maxZ: number } {
  const out = { minX: terrain.minX, minZ: terrain.minZ, maxX: terrain.maxX, maxZ: terrain.maxZ };
  for (const p of terrain.packs ?? []) {
    out.minX = Math.min(out.minX, p.minX); out.minZ = Math.min(out.minZ, p.minZ);
    out.maxX = Math.max(out.maxX, p.maxX); out.maxZ = Math.max(out.maxZ, p.maxZ);
  }
  return out;
}

export const GameLevelGetResultSchema = z.object({
  level: z.unknown(),
  issues: z.array(IssueSchema),
  images: z.array(z.object({ path: z.string(), dataUrl: z.string() })),
  /** Set for a 3D level whose `midnite.terrain` names a terrain pack that can be read (Phase 132 Theme E). */
  terrain: GameLevelTerrainSchema.nullable().optional(),
});
export type GameLevelGetResult = z.infer<typeof GameLevelGetResultSchema>;

/** The largest model the level editor's 3D view reads (Phase 136 Theme F). */
export const GAME_LEVEL_MODEL_MAX_BYTES = 64 * 1024 * 1024;
/** A game's `model` asset by name, for the level editor's 3D view. */
export const GameLevelModelRequestSchema = z.object({ gameId: z.string().min(1), name: z.string().min(1).max(200) });
/** The asset's `.glb` bytes, base64: the game folder is not always a registered repo, so no file URL can serve it. */
export const GameLevelModelResultSchema = z.object({ name: z.string(), bytes: z.number().int().nonnegative(), data: z.string() });
export type GameLevelModelResult = z.infer<typeof GameLevelModelResultSchema>;

/** The widest area (metres a side) whose terrain detail is read on request: past it the view is an overview and the whole-terrain drapes serve. */
export const GAME_LEVEL_TERRAIN_DETAIL_MAX_SIDE = 12_000;
/** The detail of the part of a level's terrain under `area` (world metres): what the editor asks for as the view moves over a level too large for one detail. */
export const GameLevelTerrainDetailRequestSchema = z.object({
  gameId: z.string().min(1),
  scene: GameSceneNameSchema,
  area: z.object({ minX: z.number().finite(), minZ: z.number().finite(), maxX: z.number().finite(), maxZ: z.number().finite() }),
});
/** `detail` is `null` when no pack lies under the area, the area is too wide, or the pack has nothing to add. */
export const GameLevelTerrainDetailResultSchema = z.object({ detail: GameLevelTerrainDetailSchema.nullable() });
export type GameLevelTerrainDetailResult = z.infer<typeof GameLevelTerrainDetailResultSchema>;

/** The largest source image an asset thumbnail reads (Phase 139 Theme A); a larger one shows its kind icon. */
export const GAME_LEVEL_THUMB_MAX_BYTES = 2 * 1024 * 1024;
/** An `image`, `sprite`, `tileset` or `background` asset by name; models keep `games.levels.model`. */
export const GameLevelAssetThumbRequestSchema = z.object({ gameId: z.string().min(1), name: z.string().min(1).max(200) });
/** The asset's image as a data URL (the renderer downscales it to 128 px and caches it) and its manifest `sha256`. */
export const GameLevelAssetThumbResultSchema = z.object({
  name: z.string(),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  dataUrl: z.string(),
  sha256: z.string(),
});
export type GameLevelAssetThumbResult = z.infer<typeof GameLevelAssetThumbResultSchema>;

export const GameLevelSetRequestSchema = z.object({
  gameId: z.string().min(1),
  scene: GameSceneNameSchema,
  level: z.unknown(),
  create: z.boolean().optional(),
});
/** The most commits one history page lists (Phase 145 Theme B). */
export const GAME_LEVEL_HISTORY_MAX = 200;
export const GAME_LEVEL_HISTORY_DEFAULT = 50;
const CommitShaSchema = z.string().regex(/^[0-9a-f]{7,40}$/i, 'Not a commit sha.');

export const GameLevelHistoryRequestSchema = z.object({
  gameId: z.string().min(1),
  scene: GameSceneNameSchema,
  /** Page size, 1-200; default 50. */
  limit: z.number().int().min(1).max(GAME_LEVEL_HISTORY_MAX).optional(),
  /** Page cursor: list only commits older than this one. */
  before: CommitShaSchema.optional(),
});
export const GameLevelHistoryCommitSchema = z.object({
  sha: z.string(),
  author: z.string(),
  email: z.string(),
  /** ISO 8601 author date. */
  date: z.string(),
  subject: z.string(),
});
export type GameLevelHistoryCommit = z.infer<typeof GameLevelHistoryCommitSchema>;
export const GameLevelHistoryResultSchema = z.object({ commits: z.array(GameLevelHistoryCommitSchema), more: z.boolean() });
export type GameLevelHistoryResult = z.infer<typeof GameLevelHistoryResultSchema>;

export const GameLevelAtRequestSchema = z.object({ gameId: z.string().min(1), scene: GameSceneNameSchema, sha: CommitShaSchema });
/** A level as an older commit had it: the parsed JSON (null when it is not JSON) and what parsing it as a level found wrong. */
export const GameLevelAtResultSchema = z.object({ sha: z.string(), level: z.unknown(), issues: z.array(IssueSchema) });
export type GameLevelAtResult = z.infer<typeof GameLevelAtResultSchema>;

export const GameLevelSetResultSchema = z.object({ sha: z.string().nullable() });
export type GameLevelSetResult = z.infer<typeof GameLevelSetResultSchema>;

/** Map asset folder name under `assets/map/<name>/map.tmj` (single path segment, no traversal). */
export const GameMapAssetNameSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'Not a valid map asset name.');

export const GameLevelMapAssetRequestSchema = z.object({
  gameId: z.string().min(1),
  assetName: GameMapAssetNameSchema,
});
export const GameLevelMapAssetResultSchema = z.object({
  level: z.unknown(),
  issues: z.array(IssueSchema),
});
export type GameLevelMapAssetResult = z.infer<typeof GameLevelMapAssetResultSchema>;

/**
 * Play from here (Phase 140 Theme B): run the editor's unsaved `level` for `scene` without committing it.
 * `spawn` is the kit's `midnite-spawn` shape: `{x, y}` pixels (2D), `{x, y}` = x,z metres or `{x, y, z}` = x,height,z
 * metres (3D); `null` keeps the scene's own spawn.
 */
export const GameLevelPreviewRequestSchema = z.object({
  gameId: z.string().min(1),
  scene: GameSceneNameSchema,
  level: z.unknown(),
  spawn: z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite().optional() }).nullable(),
});
export const GameLevelPreviewResultSchema = z.object({ url: z.string(), via: z.enum(['started', 'restarted']) });
export type GameLevelPreviewResult = z.infer<typeof GameLevelPreviewResultSchema>;
/** End a preview: the overlay is dropped (the running game keeps what it loaded). */
export const GameLevelPreviewEndRequestSchema = z.object({ gameId: z.string().min(1) });

export const GameGotoRequestSchema = z.object({ gameId: z.string().min(1), scene: GameSceneNameSchema });
export const GameGotoResultSchema = z.object({ via: z.enum(['hook', 'reload', 'next-run']) });
export type GameGotoResult = z.infer<typeof GameGotoResultSchema>;

type EnvLevel = { properties?: ReadonlyArray<{ name: string; value?: unknown }> | undefined };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const inRange = (n: number | null, min: number, max: number): number | null => (n !== null && n >= min && n <= max ? n : null);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | null => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null);

/** The Phase 144 values with their problems: a wrong type reads as absent (no issue), a bad value reads `null` with an issue. */
function readNewEnvironment(props: Record<string, unknown>): { env: Pick<LevelEnvironment, 'sky' | 'sunAzimuth' | 'sunElevation' | 'fog' | 'fogNear' | 'fogFar' | 'post'>; issues: string[] } {
  const issues: string[] = [];
  const sky = oneOf(props[GAME_LEVEL_PROPS.sky], LEVEL_SKY_PRESETS);
  if (typeof props[GAME_LEVEL_PROPS.sky] === 'string' && sky === null) issues.push(`${GAME_LEVEL_PROPS.sky}: "${String(props[GAME_LEVEL_PROPS.sky])}" is not one of ${LEVEL_SKY_PRESETS.join(', ')}`);
  const post = oneOf(props[GAME_LEVEL_PROPS.post], LEVEL_POST_PRESETS);
  if (typeof props[GAME_LEVEL_PROPS.post] === 'string' && post === null) issues.push(`${GAME_LEVEL_PROPS.post}: "${String(props[GAME_LEVEL_PROPS.post])}" is not one of ${LEVEL_POST_PRESETS.join(', ')}`);
  const ranged = (key: keyof typeof GAME_LEVEL_PROPS, min: number, max: number): number | null => {
    const raw = num(props[GAME_LEVEL_PROPS[key]]);
    const ok = inRange(raw, min, max);
    if (raw !== null && ok === null) issues.push(`${GAME_LEVEL_PROPS[key]}: ${raw} is outside ${min} to ${max}`);
    return ok;
  };
  const sunAzimuth = ranged('sunAzimuth', 0, LEVEL_SUN_AZIMUTH_MAX);
  const sunElevation = ranged('sunElevation', LEVEL_SUN_ELEVATION_MIN, LEVEL_SUN_ELEVATION_MAX);
  let fogNear = ranged('fogNear', 0, Number.MAX_SAFE_INTEGER);
  let fogFar = ranged('fogFar', 0, Number.MAX_SAFE_INTEGER);
  if (fogNear !== null && fogFar !== null && fogNear >= fogFar) {
    issues.push(`${GAME_LEVEL_PROPS.fogNear}: ${fogNear} must be less than ${GAME_LEVEL_PROPS.fogFar} (${fogFar})`);
    fogNear = null;
    fogFar = null;
  }
  const f = props[GAME_LEVEL_PROPS.fog];
  return { env: { sky, sunAzimuth, sunElevation, fog: typeof f === 'boolean' ? f : null, fogNear, fogFar, post }, issues };
}

/**
 * `midnite.weather`, `weatherOptions`, `timeOfDay` and `timeScale` as the editor and the game read them: weather
 * defaults to `auto`, time of day to `null` (the game's default) and is clamped to 0-24, time scale defaults to 1 and
 * is never negative. A property of the wrong type reads as absent. Phase 144 adds `sky`, `sunAzimuth`, `sunElevation`,
 * `fog`, `fogNear`, `fogFar` and `post`: each is `null` when absent, of the wrong type or out of range (the range
 * problems are listed by {@link levelEnvironmentIssues}). `kit/core/level.js` carries the JS twin.
 */
export function levelEnvironment(level: EnvLevel): LevelEnvironment {
  const props = levelProperties(level);
  const w = props[GAME_LEVEL_PROPS.weather];
  const weather = typeof w === 'string' && w.trim() ? w.trim() : LEVEL_WEATHER_AUTO;
  const o = props[GAME_LEVEL_PROPS.weatherOptions];
  const kinds = typeof o === 'string' ? o.split(',').map((k) => k.trim()).filter((k) => k && k !== LEVEL_WEATHER_AUTO) : [];
  const t = props[GAME_LEVEL_PROPS.timeOfDay];
  const s = props[GAME_LEVEL_PROPS.timeScale];
  return {
    weather,
    weatherOptions: [LEVEL_WEATHER_AUTO, ...new Set(kinds)],
    timeOfDay: typeof t === 'number' && Number.isFinite(t) ? Math.min(LEVEL_TIME_OF_DAY_MAX, Math.max(0, t)) : null,
    timeScale: typeof s === 'number' && Number.isFinite(s) ? Math.max(0, s) : 1,
    ...readNewEnvironment(props).env,
  };
}

/** One line per Phase 144 environment property that is out of range or not a known preset; empty when the level is fine. */
export function levelEnvironmentIssues(level: EnvLevel): string[] {
  return readNewEnvironment(levelProperties(level)).issues;
}

/** Every map property the Environment popover owns: its Reset removes them all. */
export const LEVEL_ENVIRONMENT_PROPS: readonly string[] = [
  GAME_LEVEL_PROPS.weather,
  GAME_LEVEL_PROPS.timeOfDay,
  GAME_LEVEL_PROPS.timeScale,
  GAME_LEVEL_PROPS.sky,
  GAME_LEVEL_PROPS.sunAzimuth,
  GAME_LEVEL_PROPS.sunElevation,
  GAME_LEVEL_PROPS.fog,
  GAME_LEVEL_PROPS.fogNear,
  GAME_LEVEL_PROPS.fogFar,
  GAME_LEVEL_PROPS.post,
];
