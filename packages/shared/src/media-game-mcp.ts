/**
 * Media ▸ Games over MCP (Phase 107 Theme D) — the `game_*` tools an agent uses
 * to see and play the game it is writing: create, open, run, screenshot, read
 * logs, send input and read the kit's state. Registered inline in `MCP_TOOLS`
 * (`mcp.ts`) like the `model_*` family; this file holds the ids, the zod
 * schemas those entries reuse and the exact refusal message.
 *
 * File edits are deliberately **not** tools: the agent edits the repo with its
 * own file tools, and these tools only see, play and configure.
 *
 * Connecting a session of your own: enable Settings ▸ MCP, turn on "Let agents
 * run and edit games", then `claude mcp add midnite -- node <shim path>`.
 */
import { z } from 'zod';

import { LEVEL_OPS_MAX, LevelEntityFieldsSchema, LevelOpSchema, LevelOpSnapSchema, LevelQuerySchema } from './game-level-ops';
import { GameEntityTypeSchema } from './game-entity-types';
import { GamePrefabNameSchema, GamePrefabWriteResultSchema, GamePrefabsResultSchema } from './game-level-prefab';
import { GAME_PIN_TEXT_MAX, LevelPinSchema } from './game-level-notes';
import { GAME_TILES_PAINT_MAX } from './game-level-tiles';
import { ScatterOptionsSchema } from './game-level-scatter';

import {
  GAME_ASSET_KINDS,
  GameAgentEngineSchema,
  GameAssetNameSchema,
  GameAssetSourceSchema,
  GameImportAssetResultSchema,
  GameCreateRequestSchema,
  GameLogEntrySchema,
  GameManifestSchema,
  GameSummarySchema,
  GAME_LOG_LEVELS,
  GameStateSchema,
  GamePlaytestNameSchema,
  GamePlaytestSchema,
  GameReplaySchema,
  GameStateAssertOpSchema,
  GAME_REPLAY_MAX_FRAMES,
  GameSceneNameSchema,
  GameDiagnosisSchema,
  GameFixResultSchema,
  GameGenreSchema,
  GameEntitiesResultSchema,
  GameDebugOptionsSchema,
} from './media-game';
import { GameFixIdSchema } from './game-standard';
import { LevelViewCameraSchema } from './game-level-editor-bridge';
import { GAME_LEVEL_HISTORY_MAX, LEVEL_POST_PRESETS, LEVEL_SKY_PRESETS, GameGotoResultSchema, GameLevelHistoryResultSchema, GameLevelsResultSchema } from './game-level';

/** Ids of the tools, in the order an agent meets them. Themes N and O append their own. */
export const GAME_MCP_TOOL_IDS = [
  'game_list',
  'game_create',
  'game_open',
  'game_get_manifest',
  'game_set_manifest',
  'game_run',
  'game_stop',
  'game_reload',
  'game_screenshot',
  'game_logs',
  'game_input',
  'game_state',
  'game_import_asset',
  'game_replay_record',
  'game_replay_play',
  'game_assert_state',
  'game_assert_frame',
  'game_playtest',
  'game_level_list',
  'game_level_get',
  'game_level_set',
  // Phase 138 Theme D.
  'game_level_query',
  'game_level_validate',
  // Phase 138 Theme E.
  'game_entity_batch',
  'game_entity_add',
  'game_entity_update',
  'game_entity_delete',
  // Phase 138 Theme G, H.
  'game_level_select',
  'game_level_frame',
  'game_level_view',
  'game_goto',
  // Phase 140 Theme H.
  'game_play_from',
  'game_entities',
  'game_debug_overlay',
  // Phase 149 Theme C.
  'game_doctor',
  // Phase 149 Theme D.
  'game_doctor_fix',
  // Phase 139 Theme I.
  'game_assets_list',
  'game_prefab_list',
  'game_prefab_save',
  'game_level_scatter',
  // Phase 141 Theme F.
  'game_terrain_height',
  // Phase 145 Theme H.
  'game_level_history',
  'game_level_diff',
  'game_level_pins',
  // Phase 143 Theme J.
  'game_tiles_paint',
  'game_tiles_fill',
  'game_tiles_autotile',
  // Phase 144 Theme J.
  'game_level_environment',
  // Phase 142 Theme H.
  'game_entity_types',
  'game_entity_types_set',
] as const;
export type GameMcpToolId = (typeof GAME_MCP_TOOL_IDS)[number];
export const isGameMcpToolId = (value: string): value is GameMcpToolId =>
  (GAME_MCP_TOOL_IDS as readonly string[]).includes(value);

/**
 * The tools a game agent run's **private** server answers (Phase 107 Theme M): everything but creating or
 * opening another game. The contract between that server (`createGameAgentDispatch`) and the per-run shim
 * GameDev ships, which lists exactly these and forwards nothing else.
 */
export const GAME_AGENT_TOOL_IDS: readonly GameMcpToolId[] = GAME_MCP_TOOL_IDS.filter((id) => id !== 'game_create' && id !== 'game_open');

/**
 * Tools that only read: they answer whenever the MCP server is on. Every other id is a write.
 * `game_level_pins` is both: a read with no write field, a write with one, so the desktop gate checks its input.
 */
export const GAME_MCP_READ_TOOL_IDS: readonly GameMcpToolId[] = [
  'game_list',
  'game_get_manifest',
  'game_logs',
  'game_screenshot',
  'game_state',
  'game_level_list',
  'game_level_get',
  'game_level_query',
  'game_level_validate',
  'game_level_view',
  'game_entities',
  'game_doctor',
  'game_assets_list',
  'game_entity_types',
  'game_prefab_list',
  'game_terrain_height',
  'game_level_history',
  'game_level_diff',
];

/** Tools that outlast the shim's default 60 s call timeout (a run boots a renderer, a burst waits between frames). */
export const GAME_SLOW_TOOL_IDS: readonly string[] = [
  'game_create',
  'game_run',
  'game_play_from',
  'game_screenshot',
  'game_input',
  'game_replay_play',
  'game_playtest',
  'game_import_asset',
];
export const isGameSlowToolId = (value: string): boolean => GAME_SLOW_TOOL_IDS.includes(value);

/** What the shim allows a slow `game_*` call before giving up. */
export const GAME_CALL_TIMEOUT_MS = 120_000;

/** The exact refusal the write tools answer with while `McpSettings.allowGames` is off. */
export const GAMES_OFF_MESSAGE = 'Game running and editing is off — Settings ▸ MCP ▸ Let agents run and edit games';

/** Which game a call is about: a `gameId` from `game_list`, or the game repo's absolute path. */
export const GameToolTargetSchema = z.object({ game: z.string().min(1) });

export const GameCreateInputSchema = GameCreateRequestSchema.omit({ folder: true }).extend({
  /**
   * The engine that will write the game (Theme M), when the caller knows it. Naming an
   * Ollama engine creates the game all the same, and adds `GAMES_OLLAMA_WARNING` to `warnings`.
   */
  writer: GameAgentEngineSchema.optional(),
});

export const GameSetManifestInputSchema = GameToolTargetSchema.extend({
  /** Merged over the stored manifest and re-validated; `vendored` and `kitVersion` cannot change this way. */
  patch: z.record(z.string(), z.unknown()),
});

export const GAME_SCREENSHOT_COUNT_MAX = 16;
export const GameScreenshotInputSchema = GameToolTargetSchema.extend({
  count: z.number().int().min(1).max(GAME_SCREENSHOT_COUNT_MAX).default(1),
  intervalMs: z.number().int().min(50).max(2000).default(250),
  scale: z.number().min(0.25).max(1).default(0.5),
});

export const GAME_LOGS_LIMIT_MAX = 500;
export const GameLogsInputSchema = GameToolTargetSchema.extend({
  /** Cursor: the `next` of the previous call. */
  since: z.number().int().nonnegative().optional(),
  levels: z.array(z.enum(GAME_LOG_LEVELS)).optional(),
  limit: z.number().int().min(1).max(GAME_LOGS_LIMIT_MAX).default(200),
});

export const GAME_INPUT_MAX_EVENTS = 500;
export const GAME_INPUT_MAX_T_MS = 60_000;
const inputTime = z.number().min(0).max(GAME_INPUT_MAX_T_MS);
export const GameInputEventSchema = z.discriminatedUnion('type', [
  z.object({ t: inputTime, type: z.enum(['keyDown', 'keyUp']), key: z.string().min(1).max(32) }),
  z.object({
    t: inputTime,
    type: z.enum(['mouseMove', 'mouseDown', 'mouseUp']),
    x: z.number(),
    y: z.number(),
    button: z.enum(['left', 'right']).optional(),
  }),
  z.object({ t: inputTime, type: z.literal('gamepad'), button: z.number().int().min(0).max(16), pressed: z.boolean() }),
]);
export type GameInputEvent = z.infer<typeof GameInputEventSchema>;
export const GameImportAssetInputSchema = GameToolTargetSchema.extend({
  /** An item in a registered repo's media store, or a pack folder under a registered repo or the games location. */
  source: GameAssetSourceSchema,
  name: GameAssetNameSchema.optional(),
});

export const GameInputInputSchema = GameToolTargetSchema.extend({
  events: z.array(GameInputEventSchema).max(GAME_INPUT_MAX_EVENTS),
});

// --- outputs ---------------------------------------------------------------------

export const GameListOutputSchema = z.object({ games: z.array(GameSummarySchema) });
export const GameCreateOutputSchema = z.object({ path: z.string(), gameId: z.string(), warnings: z.array(z.string()) });
export const GameOpenOutputSchema = z.object({ opened: z.literal(true), gameId: z.string() });
export const GameGetManifestOutputSchema = z.object({
  gameId: z.string(),
  manifest: GameManifestSchema.nullable(),
  issues: z.array(z.object({ path: z.string(), message: z.string() })),
});
export const GameOkOutputSchema = z.object({ ok: z.literal(true), gameId: z.string() });
export const GameRunOutputSchema = z.object({ gameId: z.string(), runId: z.string() });
export const GameLogsOutputSchema = z.object({ entries: z.array(GameLogEntrySchema), next: z.number().int().nonnegative() });
export const GameInputOutputSchema = z.object({ sent: z.number().int().nonnegative() });
export const GameStateOutputSchema = z.object({ state: GameStateSchema });
export const GameImportAssetOutputSchema = GameImportAssetResultSchema.extend({ gameId: z.string() });

// --- play-test depth (Theme O) ----------------------------------------------------

/**
 * `start` restarts the game in deterministic mode (paused at its first step), starts the kit's
 * recorder and resumes, so a human plays from a known state; `stop` writes
 * `playtests/replays/<name>.replay.json`.
 */
export const GameReplayRecordInputSchema = GameToolTargetSchema.extend({
  action: z.enum(['start', 'stop']),
  /** Required on `stop`: the replay's file name, without `.replay.json`. */
  name: GamePlaytestNameSchema.optional(),
  /** `start` only; default 1. */
  seed: z.number().int().optional(),
});
export const GameReplayRecordOutputSchema = z.object({
  gameId: z.string(),
  recording: z.boolean(),
  seed: z.number().int().optional(),
  /** `stop`: where the replay was written, relative to the repo. */
  path: z.string().optional(),
  frames: z.number().int().nonnegative().optional(),
  events: z.number().int().nonnegative().optional(),
});

export const GameReplaySpeedSchema = z.union([z.literal(1), z.literal('max')]);
export const GameReplayPlayInputSchema = GameToolTargetSchema.extend({
  /** A path relative to the repo (`playtests/replays/walk.replay.json`), or a replay inline. */
  replay: z.union([z.string().min(1).max(256), GameReplaySchema]),
  /** `1` plays in real time (watchable); `max` steps as fast as the page can. */
  speed: GameReplaySpeedSchema.default('max'),
});
export const GameReplayPlayOutputSchema = z.object({
  gameId: z.string(),
  frames: z.number().int().nonnegative(),
  state: GameStateSchema,
});

/**
 * A state expectation at frame `frame` of the current run. The game is paused and stepped
 * forward to that frame (with the loaded replay's input, if any); a frame already passed is an
 * error — re-run with `game_replay_play` or `game_playtest` to go back.
 */
export const GameAssertStateInputSchema = GameToolTargetSchema.extend({
  frame: z.number().int().nonnegative().max(GAME_REPLAY_MAX_FRAMES),
  path: z.string().min(1).max(256),
  op: GameStateAssertOpSchema,
  value: z.unknown().optional(),
  epsilon: z.number().nonnegative().optional(),
});
export const GameAssertStateOutputSchema = z.object({
  gameId: z.string(),
  ok: z.boolean(),
  status: z.enum(['pass', 'fail', 'error']),
  message: z.string(),
  actual: z.unknown().optional(),
});

/** Compare frame `frame` with `playtests/baselines/<name>@<frame>.png`; a missing baseline is written. */
export const GameAssertFrameInputSchema = GameToolTargetSchema.extend({
  frame: z.number().int().nonnegative().max(GAME_REPLAY_MAX_FRAMES),
  name: GamePlaytestNameSchema,
  tolerance: z.number().min(0).max(1).default(0.01),
});

/** Run play-tests: a name in `playtests/`, an inline play-test, or every one when neither is given. */
export const GamePlaytestInputSchema = GameToolTargetSchema.extend({
  name: GamePlaytestNameSchema.optional(),
  playtest: GamePlaytestSchema.optional(),
});

// --- level tools (Phase 132 Theme G) ------------------------------------------------

export const GameLevelGetInputSchema = GameToolTargetSchema.extend({ scene: GameSceneNameSchema });
/** `level` is the Tiled JSON as stored (no images); `issues` is empty when it parses as a Midnite level. */
export const GameLevelGetOutputSchema = z.object({
  level: z.unknown(),
  issues: z.array(z.object({ path: z.string(), message: z.string() })),
});
export const GameLevelSetInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  /** The whole Tiled JSON map, validated like the editor's save; it replaces the file. */
  level: z.unknown(),
  /** Required to write a scene that has no file yet. */
  create: z.boolean().optional(),
});
export const GameLevelSetOutputSchema = z.object({ ok: z.literal(true), gameId: z.string(), sha: z.string().nullable() });
// --- level query and validate (Phase 138 Theme D) --------------------------------------

export const LevelObjectSummarySchema = z.object({
  id: z.number().int(),
  layerId: z.number().int(),
  layer: z.string(),
  type: z.string(),
  name: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number().optional(),
  height: z.number().optional(),
  rotation: z.number().optional(),
  point: z.boolean().optional(),
  properties: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  world: z.object({ x: z.number(), y: z.number(), z: z.number() }).optional(),
});
export const LevelIssueSchema = z.object({
  rule: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  objectId: z.number().int().optional(),
  layerId: z.number().int().optional(),
});
/** `source` says where the level came from: the open editor (unsaved edits included) or the committed file. */
export const GameLevelSourceSchema = z.enum(['editor', 'file']);
export const GameLevelQueryInputSchema = GameToolTargetSchema.extend({ scene: GameSceneNameSchema }).merge(LevelQuerySchema);
export const GameLevelQueryOutputSchema = z.object({
  source: GameLevelSourceSchema,
  dirty: z.boolean(),
  total: z.number().int(),
  truncated: z.boolean(),
  objects: z.array(LevelObjectSummarySchema),
});
export const GameLevelValidateInputSchema = GameToolTargetSchema.extend({ scene: GameSceneNameSchema });
export const GameLevelValidateOutputSchema = z.object({
  source: GameLevelSourceSchema,
  counts: z.object({ error: z.number().int(), warning: z.number().int(), info: z.number().int() }),
  issues: z.array(LevelIssueSchema),
});
// --- entity write tools (Phase 138 Theme E) ---------------------------------------------

const LevelWriteOptions = {
  unit: z.enum(['px', 'm']).default('px'),
  label: z.string().min(1).max(80).optional(),
  /** Save the open editor's level to disk after applying. Unset: the caller's default (the agent run saves, the global server does not). */
  save: z.boolean().optional(),
  select: z.boolean().default(true),
};
export const GameEntityBatchInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  ops: z.array(LevelOpSchema).min(1).max(LEVEL_OPS_MAX),
  ...LevelWriteOptions,
});
export const GameEntityAddInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  entities: z.array(LevelEntityFieldsSchema).min(1).max(200),
  layer: z.union([z.number().int(), z.string().min(1)]).optional(),
  /** Phase 141 Theme G: put every added object on the terrain. */
  snap: LevelOpSnapSchema.optional(),
  ...LevelWriteOptions,
});
export const GameEntityUpdateInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  updates: z
    .array(
      z.object({
        id: z.number().int().positive(),
        set: LevelEntityFieldsSchema.partial().default({}),
        unset: z.array(z.string()).max(64).optional(),
        snap: LevelOpSnapSchema.optional(),
      }),
    )
    .min(1)
    .max(LEVEL_OPS_MAX),
  ...LevelWriteOptions,
});
export const GameEntityDeleteInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  ids: z.array(z.number().int().positive()).min(1).max(LEVEL_OPS_MAX),
  ...LevelWriteOptions,
});
/** `applied` says where the change landed: the open editor (one undoable change set) or the file (one commit). */
export const GameEntityWriteOutputSchema = z.object({
  applied: GameLevelSourceSchema,
  changeSetId: z.string().nullable(),
  added: z.array(z.number()),
  updated: z.array(z.number()),
  deleted: z.array(z.number()),
  refs: z.record(z.string(), z.number()),
  saved: z.boolean(),
  sha: z.string().nullable(),
  issues: z.array(LevelIssueSchema).max(50),
  /** Cells a tile op changed (Phase 143 Theme J); absent for a batch with none. */
  tilesChanged: z.number().int().nonnegative().optional(),
});

/** `game_level_scatter`: the batch result plus how many points the sampler drew and whether the batch cap cut them short. */
export const GameLevelScatterOutputSchema = GameEntityWriteOutputSchema.extend({
  points: z.number().int().nonnegative(),
  capped: z.boolean(),
});
export type GameEntityWriteOutput = z.infer<typeof GameEntityWriteOutputSchema>;
/** The renderer's answer to an `apply` request. */
export const LevelApplyValueSchema = z.object({
  changeSetId: z.string(),
  added: z.array(z.number()),
  updated: z.array(z.number()),
  deleted: z.array(z.number()),
  refs: z.record(z.string(), z.number()),
  tilesChanged: z.number().int().nonnegative().optional(),
});
export type LevelApplyValue = z.infer<typeof LevelApplyValueSchema>;
// --- select, frame and view tools (Phase 138 Themes G, H) -------------------------------
export const GameLevelSelectInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  ids: z.array(z.number().int()).max(1000),
  frame: z.boolean().default(true),
});
export const GameLevelSelectOutputSchema = z.object({ selected: z.array(z.number()), missing: z.array(z.number()) });
export type GameLevelSelectOutput = z.infer<typeof GameLevelSelectOutputSchema>;
export const GameLevelFrameInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  ids: z.array(z.number().int()).max(1000).optional(),
  region: LevelQuerySchema.shape.region,
});
export const GameLevelFrameOutputSchema = z.object({ framed: z.literal(true), view: z.enum(['plan', '3d']) });
export type GameLevelFrameOutput = z.infer<typeof GameLevelFrameOutputSchema>;
export const GameLevelViewInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  view: z.enum(['plan', '3d', 'current']).default('current'),
  camera: LevelViewCameraSchema.extend({ fov: z.number().min(20).max(90).default(50) }).optional(),
  preset: z.enum(['top', 'iso', 'selection', 'current']).default('current'),
  width: z.number().int().min(256).max(1600).default(960),
  height: z.number().int().min(256).max(1200).default(600),
});
/** The renderer's answer to a `view` request: a base64 PNG and what it shows. */
export const LevelViewValueSchema = z.object({
  png: z.string().min(1),
  view: z.enum(['plan', '3d']),
  width: z.number().int(),
  height: z.number().int(),
  camera: LevelViewCameraSchema.nullable(),
  objects: z.number().int(),
});
export type LevelViewValue = z.infer<typeof LevelViewValueSchema>;
/** The renderer's answers to `select` and `frame`. */
export const LevelFrameValueSchema = z.object({ view: z.enum(['plan', '3d']) });
export type LevelFrameValue = z.infer<typeof LevelFrameValueSchema>;
// --- play from here, live entities and debug draw (Phase 140 Theme H) -------------------
export const GamePlayFromInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  /** Where to start: `x`, `y` the plan position, `z` the height above ground (3D only). Left out: the scene's own spawn. */
  at: z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite().optional() }).optional(),
  /** Start at this object's position; wins over `at`. */
  objectId: z.number().int().optional(),
  unit: z.enum(['px', 'm']).default('px'),
  /** Play the open editor's unsaved level when there is one, else the file. */
  useEditor: z.boolean().default(true),
});
export const GamePlayFromOutputSchema = z.object({ url: z.string(), via: z.enum(['started', 'restarted']), source: z.enum(['editor', 'file']) });
export type GamePlayFromOutput = z.infer<typeof GamePlayFromOutputSchema>;
export const GameEntitiesInputSchema = GameToolTargetSchema.extend({
  types: z.array(z.string().min(1).max(64)).max(50).optional(),
  limit: z.number().int().min(1).max(500).default(100),
});
export const GameEntitiesOutputSchema = GameEntitiesResultSchema;
export const GameDebugOverlayInputSchema = GameToolTargetSchema.extend({
  colliders: z.boolean().optional(),
  triggers: z.boolean().optional(),
  nav: z.boolean().optional(),
});
export const GameDebugOverlayOutputSchema = z.object({ applied: GameDebugOptionsSchema });
export const GameGotoInputSchema = GameToolTargetSchema.extend({ scene: GameSceneNameSchema });
export const GameGotoOutputSchema = GameGotoResultSchema.extend({ gameId: z.string() });
export const GameLevelListOutputSchema = GameLevelsResultSchema;
/** `game_doctor` (Phase 149 Theme C): the game's diagnosis against the Midnite game standard. */
export const GameDoctorOutputSchema = GameDiagnosisSchema;
/** `game_doctor_fix` (Phase 149 Theme D): apply one named safe fix; `genre` is for `set-genre`, `build` for `add-build`. */
export const GameDoctorFixInputSchema = GameToolTargetSchema.extend({
  fixId: GameFixIdSchema,
  genre: GameGenreSchema.nullable().optional(),
  build: z.object({ command: z.string().min(1).max(500), out: z.string().min(1) }).optional(),
});
export const GameDoctorFixOutputSchema = GameFixResultSchema;

// --- assets, prefabs and scatter (Phase 139 Theme I) ------------------------------------

/** The asset kinds a level can place or preview; audio, animation, terrain and map are listed but never placeable. */
export const GAME_PLACEABLE_ASSET_KINDS = ['model', 'sprite', 'image', 'tileset', 'background'] as const;
export const GameAssetsListInputSchema = GameToolTargetSchema.extend({ kinds: z.array(z.enum(GAME_ASSET_KINDS)).max(GAME_ASSET_KINDS.length).optional() });
export const GameAssetsListOutputSchema = z.object({
  assets: z.array(z.object({ name: z.string(), kind: z.enum(GAME_ASSET_KINDS), path: z.string(), placeable: z.boolean() })),
});
export const GamePrefabListOutputSchema = GamePrefabsResultSchema;
export const GamePrefabSaveInputSchema = GameToolTargetSchema.extend({
  name: GamePrefabNameSchema,
  dimension: z.enum(['2d', '3d']),
  /** Level px positions; the prefab's pivot is the centre of their bounds and the file stores offsets from it. */
  objects: z.array(LevelEntityFieldsSchema).min(1).max(500),
  description: z.string().max(400).optional(),
});
export const GamePrefabSaveOutputSchema = GamePrefabWriteResultSchema;
/** `game_level_scatter`: a circle or a rectangle, in level pixels. */
export const GameScatterAreaSchema = z.union([
  z.object({ cx: z.number().finite(), cy: z.number().finite(), radius: z.number().positive().max(100_000) }),
  z.object({ x: z.number().finite(), y: z.number().finite(), width: z.number().positive().max(100_000), height: z.number().positive().max(100_000) }),
]);
export const GameLevelScatterInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  area: GameScatterAreaSchema,
  /** `seed` unset picks a random one; set it and a re-run on the same level gives the same points. */
  options: ScatterOptionsSchema.extend({ seed: z.number().int().nonnegative().optional() }),
  layer: z.union([z.number().int(), z.string().min(1)]).optional(),
  /** Phase 141 Theme G: put every scattered object on the terrain. */
  snap: LevelOpSnapSchema.optional(),
  label: LevelWriteOptions.label,
  save: LevelWriteOptions.save,
  select: z.boolean().default(false),
});

/** `game_terrain_height` (Phase 141 Theme F): up to 1,000 x/z points of a 3D level, world metres (origin included). */
export const GAME_TERRAIN_HEIGHT_MAX_POINTS = 1000;
export const GameTerrainHeightInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  points: z.array(z.object({ x: z.number().finite(), z: z.number().finite() })).min(1).max(GAME_TERRAIN_HEIGHT_MAX_POINTS),
  normals: z.boolean().default(false),
});
export const GameTerrainHeightOutputSchema = z.object({
  terrain: z.string(),
  heights: z.array(z.number()),
  normals: z.array(z.tuple([z.number(), z.number(), z.number()])).optional(),
  /** Indexes of points off the terrain and every pack: each was clamped to the terrain's edge. */
  outside: z.array(z.number().int()),
});

/** `game_assert_frame` and `game_playtest` answer a JSON text block, then any diff or failure images. */
export const GameContentOutputSchema = z.object({ _content: z.array(z.unknown()) });

// --- history, diff and pins (Phase 145 Theme H) -----------------------------------------

const CommitRefSchema = z.string().regex(/^[0-9a-f]{7,40}$/i, 'Not a commit sha.');

/** `game_level_history`: the commits that touched a scene's level file, newest first. */
export const GameLevelHistoryInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  limit: z.number().int().min(1).max(GAME_LEVEL_HISTORY_MAX).optional(),
  before: CommitRefSchema.optional(),
});
export const GameLevelHistoryOutputSchema = GameLevelHistoryResultSchema;

/**
 * `game_level_diff`: what changed from `from` to `to`. A side is a commit sha, `saved` (the level file as committed)
 * or `current` (the open editor's level, unsaved edits included, else the file). Defaults: `from` is `saved`, `to` is `current`.
 */
export const GameLevelDiffSideSchema = z.union([CommitRefSchema, z.enum(['saved', 'current'])]);
export const GameLevelDiffInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  from: GameLevelDiffSideSchema.default('saved'),
  to: GameLevelDiffSideSchema.default('current'),
});
const DiffObjectsSchema = z.array(z.record(z.string(), z.unknown()));
export const GameLevelDiffOutputSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** Where the `current` side was read from, when a side was `current`. */
  source: z.enum(['editor', 'file']).optional(),
  summary: z.string(),
  objects: z.object({ added: DiffObjectsSchema, removed: DiffObjectsSchema, moved: DiffObjectsSchema, changed: DiffObjectsSchema }),
  tiles: z.array(z.record(z.string(), z.unknown())),
  layers: z.object({ added: z.array(z.string()), removed: z.array(z.string()) }),
  properties: z.array(z.record(z.string(), z.unknown())),
  links: z.array(z.record(z.string(), z.unknown())),
});

/** `game_level_pins` is a read or a write depending on its input, so it is not in `GAME_MCP_READ_TOOL_IDS`: the desktop gate checks the write fields. List a scene's comment pins; `add`, `resolve`, `unresolve` and `remove` write them (the edit switch). */
export const GAME_PIN_BATCH_MAX = 50;
export const GameLevelPinsInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  showResolved: z.boolean().default(true),
  add: z
    .array(z.object({ x: z.number().finite(), y: z.number().finite(), text: z.string().min(1).max(GAME_PIN_TEXT_MAX), objectId: z.number().int().optional() }))
    .min(1)
    .max(GAME_PIN_BATCH_MAX)
    .optional(),
  resolve: z.array(z.string().min(1)).min(1).max(GAME_PIN_BATCH_MAX).optional(),
  unresolve: z.array(z.string().min(1)).min(1).max(GAME_PIN_BATCH_MAX).optional(),
  remove: z.array(z.string().min(1)).min(1).max(GAME_PIN_BATCH_MAX).optional(),
});
export const GameLevelPinsOutputSchema = z.object({ pins: z.array(LevelPinSchema), sha: z.string().nullable().optional() });

// --- tile tools (Phase 143 Theme J) ------------------------------------------------------

const TileLayerRefSchema = z.union([z.number().int(), z.string().min(1)]);
const TileFlipsSchema = { flipX: z.boolean().optional(), flipY: z.boolean().optional(), rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional() };
const GameTilesWriteOptions = { label: LevelWriteOptions.label, save: LevelWriteOptions.save };

/** `game_tiles_paint`: `tile` is the tileset-local id, `null` erases; `rotate` is clockwise degrees, applied before the flips. */
export const GameTilesPaintInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  layer: TileLayerRefSchema,
  cells: z.array(z.object({ x: z.number().int(), y: z.number().int(), tile: z.number().int().nonnegative().nullable(), ...TileFlipsSchema })).min(1).max(GAME_TILES_PAINT_MAX),
  tileset: z.string().min(1).optional(),
  ...GameTilesWriteOptions,
});
export const GameTilesFillInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  layer: TileLayerRefSchema,
  at: z.object({ x: z.number().int(), y: z.number().int() }),
  tile: z.number().int().nonnegative().nullable(),
  ...TileFlipsSchema,
  tileset: z.string().min(1).optional(),
  mode: z.enum(['contiguous', 'global']).default('contiguous'),
  ...GameTilesWriteOptions,
});
export const GameTilesAutotileInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  layer: TileLayerRefSchema,
  tileset: z.string().min(1).optional(),
  wangset: z.string().min(1),
  color: z.string().min(1),
  cells: z.array(z.object({ x: z.number().int(), y: z.number().int() })).min(1).max(GAME_TILES_PAINT_MAX).optional(),
  rect: z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().min(1), height: z.number().int().min(1) }).optional(),
  ...GameTilesWriteOptions,
});
/** The batch result plus how many cells actually changed (a repeat of the same paint changes none). */
export const GameTilesWriteOutputSchema = GameEntityWriteOutputSchema.extend({ tilesChanged: z.number().int().nonnegative() });

// --- environment tool (Phase 144 Theme J) --------------------------------------------------

/** The `set` of `game_level_environment`: a value sets the property, `null` removes it (the game's own again). Ranges are checked where the op lands. */
export const GameLevelEnvironmentSetSchema = z
  .object({
    weather: z.string().min(1).max(64).nullable().optional(),
    timeOfDay: z.number().finite().nullable().optional(),
    timeScale: z.number().finite().nullable().optional(),
    sky: z.enum(LEVEL_SKY_PRESETS).nullable().optional(),
    sunAzimuth: z.number().finite().nullable().optional(),
    sunElevation: z.number().finite().nullable().optional(),
    fog: z.boolean().nullable().optional(),
    fogNear: z.number().finite().nullable().optional(),
    fogFar: z.number().finite().nullable().optional(),
    post: z.enum(LEVEL_POST_PRESETS).nullable().optional(),
  })
  .strict();
export type GameLevelEnvironmentSet = z.infer<typeof GameLevelEnvironmentSetSchema>;

export const GameLevelEnvironmentInputSchema = GameToolTargetSchema.extend({
  scene: GameSceneNameSchema,
  set: GameLevelEnvironmentSetSchema.optional(),
  label: LevelWriteOptions.label,
  save: LevelWriteOptions.save,
});
export const GameLevelEnvironmentOutputSchema = z.object({
  environment: z.object({
    weather: z.string(),
    weatherOptions: z.array(z.string()),
    timeOfDay: z.number().nullable(),
    timeScale: z.number(),
    sky: z.enum(LEVEL_SKY_PRESETS).nullable(),
    sunAzimuth: z.number().nullable(),
    sunElevation: z.number().nullable(),
    fog: z.boolean().nullable(),
    fogNear: z.number().nullable(),
    fogFar: z.number().nullable(),
    post: z.enum(LEVEL_POST_PRESETS).nullable(),
  }),
  /** Properties the level holds that are out of range or not a preset. */
  issues: z.array(z.string()).max(50),
  source: z.enum(['editor', 'file']),
  dirty: z.boolean(),
  /** After a `set`: where it landed and whether it was saved. */
  applied: z.enum(['editor', 'file']).optional(),
  changeSetId: z.string().nullable().optional(),
  saved: z.boolean().optional(),
  sha: z.string().nullable().optional(),
});

// --- entity type tools (Phase 142 Theme H) ---------------------------------------------------

/** Most entity types a manifest may declare (the manifest's own cap). */
export const GAME_ENTITY_TYPES_MAX = 64;

export const GameEntityTypesInputSchema = GameToolTargetSchema.extend({
  /** Only the types that apply to this dimension (`both` types always do); default all. */
  dimension: z.enum(['2d', '3d']).optional(),
});
/** `source` says where a type's schema comes from: `default` is built in, `manifest` is the game's own (or its override of a default). */
export const GameEntityTypeEntrySchema = GameEntityTypeSchema.extend({ source: z.enum(['default', 'manifest']) });
export const GameEntityTypesOutputSchema = z.object({ gameId: z.string(), types: z.array(GameEntityTypeEntrySchema) });

export const GameEntityTypesSetInputSchema = GameToolTargetSchema.extend({
  /** Added to the manifest's `entityTypes`, or replacing the entry of the same `type` (a default is overridden by name). */
  types: z.array(GameEntityTypeSchema).max(GAME_ENTITY_TYPES_MAX).optional(),
  /** Manifest entries to delete by `type`; a default it overrode applies again. Built-in types that the manifest does not declare cannot be removed. */
  remove: z.array(z.string().min(1).max(32)).max(GAME_ENTITY_TYPES_MAX).optional(),
});
export const GameEntityTypesSetOutputSchema = z.object({
  gameId: z.string(),
  /** The types the manifest declares now. */
  declared: z.array(z.string()),
  added: z.array(z.string()),
  replaced: z.array(z.string()),
  removed: z.array(z.string()),
});
