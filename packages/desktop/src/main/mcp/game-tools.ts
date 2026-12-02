import { GAMES_OFF_MESSAGE, type McpToolInput, type McpToolOutput } from '@midnite/studio-shared';

import type { GameMcpTools } from '@midnite/studio-feature-media-game/main';
import { McpToolError } from './errors';
import { getMcpAllowGames } from './ui-gate';

/**
 * The `game_*` tools as the app's global MCP server answers them (Phase 107
 * Theme D): the implementations in the games feature's `game-mcp.ts`, wrapped in the consent
 * model every other state-changing tool has. The tools that create a game, run
 * its code, edit its manifest or drive it refuse with a named reason while
 * `Settings ▸ MCP ▸ Let agents run and edit games` is off; the read tools
 * (list, manifest, logs, screenshot, state) answer whenever the server is on.
 *
 * Bound at startup (`setGameTools`, from `main/index.ts`, where the game
 * service lives); until then a call is answered, not thrown, with a plain error.
 */

let bound: GameMcpTools | null = null;

export function setGameTools(tools: GameMcpTools | null): void {
  bound = tools;
}

function tools(): GameMcpTools {
  if (!bound) throw new McpToolError('error', 'Media ▸ Games is not ready yet.');
  return bound;
}

function allowed(): void {
  if (!getMcpAllowGames()) throw new McpToolError('refused', GAMES_OFF_MESSAGE);
}

export const gameList = async (input: McpToolInput<'game_list'>): Promise<McpToolOutput<'game_list'>> => tools().game_list(input);
export const gameGetManifest = async (input: McpToolInput<'game_get_manifest'>): Promise<McpToolOutput<'game_get_manifest'>> =>
  tools().game_get_manifest(input);
export const gameScreenshot = async (input: McpToolInput<'game_screenshot'>): Promise<McpToolOutput<'game_screenshot'>> =>
  tools().game_screenshot(input);
export const gameLogs = async (input: McpToolInput<'game_logs'>): Promise<McpToolOutput<'game_logs'>> => tools().game_logs(input);
export const gameState = async (input: McpToolInput<'game_state'>): Promise<McpToolOutput<'game_state'>> => tools().game_state(input);

export const gameLevelList = async (input: McpToolInput<'game_level_list'>): Promise<McpToolOutput<'game_level_list'>> =>
  tools().game_level_list(input);
export const gameDoctor = async (input: McpToolInput<'game_doctor'>): Promise<McpToolOutput<'game_doctor'>> => tools().game_doctor(input);
export const gameDoctorFix = async (input: McpToolInput<'game_doctor_fix'>): Promise<McpToolOutput<'game_doctor_fix'>> => {
  allowed();
  return tools().game_doctor_fix(input);
};
export const gameAssetsList = async (input: McpToolInput<'game_assets_list'>): Promise<McpToolOutput<'game_assets_list'>> =>
  tools().game_assets_list(input);
export const gamePrefabList = async (input: McpToolInput<'game_prefab_list'>): Promise<McpToolOutput<'game_prefab_list'>> =>
  tools().game_prefab_list(input);
export const gameTerrainHeight = async (input: McpToolInput<'game_terrain_height'>): Promise<McpToolOutput<'game_terrain_height'>> =>
  tools().game_terrain_height(input);
export const gamePrefabSave = async (input: McpToolInput<'game_prefab_save'>): Promise<McpToolOutput<'game_prefab_save'>> => {
  allowed();
  return tools().game_prefab_save(input);
};
export const gameLevelScatter = async (input: McpToolInput<'game_level_scatter'>): Promise<McpToolOutput<'game_level_scatter'>> => {
  allowed();
  return tools().game_level_scatter(input);
};
export const gameLevelHistory = async (input: McpToolInput<'game_level_history'>): Promise<McpToolOutput<'game_level_history'>> =>
  tools().game_level_history(input);
export const gameLevelDiff = async (input: McpToolInput<'game_level_diff'>): Promise<McpToolOutput<'game_level_diff'>> =>
  tools().game_level_diff(input);
/** Listing pins is a read and answers with the edit switch off; any write field makes it a write, refused while it is off. */
export const gameLevelPins = async (input: McpToolInput<'game_level_pins'>): Promise<McpToolOutput<'game_level_pins'>> => {
  if (input.add || input.resolve || input.unresolve || input.remove) allowed();
  return tools().game_level_pins(input);
};
export const gameTilesPaint = async (input: McpToolInput<'game_tiles_paint'>): Promise<McpToolOutput<'game_tiles_paint'>> => {
  allowed();
  return tools().game_tiles_paint(input);
};
export const gameTilesFill = async (input: McpToolInput<'game_tiles_fill'>): Promise<McpToolOutput<'game_tiles_fill'>> => {
  allowed();
  return tools().game_tiles_fill(input);
};
export const gameTilesAutotile = async (input: McpToolInput<'game_tiles_autotile'>): Promise<McpToolOutput<'game_tiles_autotile'>> => {
  allowed();
  return tools().game_tiles_autotile(input);
};
export const gameLevelEnvironment = async (input: McpToolInput<'game_level_environment'>): Promise<McpToolOutput<'game_level_environment'>> => {
  if (input.set && Object.values(input.set).some((v) => v !== undefined)) allowed();
  return tools().game_level_environment(input);
};
export const gameEntityTypes = async (input: McpToolInput<'game_entity_types'>): Promise<McpToolOutput<'game_entity_types'>> =>
  tools().game_entity_types(input);
export const gameEntityTypesSet = async (input: McpToolInput<'game_entity_types_set'>): Promise<McpToolOutput<'game_entity_types_set'>> => {
  allowed();
  return tools().game_entity_types_set(input);
};
export const gameLevelGet = async (input: McpToolInput<'game_level_get'>): Promise<McpToolOutput<'game_level_get'>> =>
  tools().game_level_get(input);
export const gameLevelSet = async (input: McpToolInput<'game_level_set'>): Promise<McpToolOutput<'game_level_set'>> => {
  allowed();
  return tools().game_level_set(input);
};
export const gameLevelQuery = async (input: McpToolInput<'game_level_query'>): Promise<McpToolOutput<'game_level_query'>> =>
  tools().game_level_query(input);
export const gameLevelValidate = async (input: McpToolInput<'game_level_validate'>): Promise<McpToolOutput<'game_level_validate'>> =>
  tools().game_level_validate(input);
export const gameEntityBatch = async (input: McpToolInput<'game_entity_batch'>): Promise<McpToolOutput<'game_entity_batch'>> => {
  allowed();
  return tools().game_entity_batch(input);
};
export const gameEntityAdd = async (input: McpToolInput<'game_entity_add'>): Promise<McpToolOutput<'game_entity_add'>> => {
  allowed();
  return tools().game_entity_add(input);
};
export const gameEntityUpdate = async (input: McpToolInput<'game_entity_update'>): Promise<McpToolOutput<'game_entity_update'>> => {
  allowed();
  return tools().game_entity_update(input);
};
export const gameEntityDelete = async (input: McpToolInput<'game_entity_delete'>): Promise<McpToolOutput<'game_entity_delete'>> => {
  allowed();
  return tools().game_entity_delete(input);
};
export const gameLevelSelect = async (input: McpToolInput<'game_level_select'>): Promise<McpToolOutput<'game_level_select'>> => {
  allowed();
  return tools().game_level_select(input);
};
export const gameLevelFrame = async (input: McpToolInput<'game_level_frame'>): Promise<McpToolOutput<'game_level_frame'>> => {
  allowed();
  return tools().game_level_frame(input);
};
export const gameLevelView = async (input: McpToolInput<'game_level_view'>): Promise<McpToolOutput<'game_level_view'>> =>
  tools().game_level_view(input);
export const gamePlayFrom = async (input: McpToolInput<'game_play_from'>): Promise<McpToolOutput<'game_play_from'>> => {
  allowed();
  return tools().game_play_from(input);
};
export const gameEntities = async (input: McpToolInput<'game_entities'>): Promise<McpToolOutput<'game_entities'>> =>
  tools().game_entities(input);
export const gameDebugOverlay = async (input: McpToolInput<'game_debug_overlay'>): Promise<McpToolOutput<'game_debug_overlay'>> => {
  allowed();
  return tools().game_debug_overlay(input);
};
export const gameGoto = async (input: McpToolInput<'game_goto'>): Promise<McpToolOutput<'game_goto'>> => {
  allowed();
  return tools().game_goto(input);
};

export const gameCreate = async (input: McpToolInput<'game_create'>): Promise<McpToolOutput<'game_create'>> => {
  allowed();
  return tools().game_create(input);
};
export const gameOpen = async (input: McpToolInput<'game_open'>): Promise<McpToolOutput<'game_open'>> => {
  allowed();
  return tools().game_open(input);
};
export const gameSetManifest = async (input: McpToolInput<'game_set_manifest'>): Promise<McpToolOutput<'game_set_manifest'>> => {
  allowed();
  return tools().game_set_manifest(input);
};
export const gameRun = async (input: McpToolInput<'game_run'>): Promise<McpToolOutput<'game_run'>> => {
  allowed();
  return tools().game_run(input);
};
export const gameStop = async (input: McpToolInput<'game_stop'>): Promise<McpToolOutput<'game_stop'>> => {
  allowed();
  return tools().game_stop(input);
};
export const gameReload = async (input: McpToolInput<'game_reload'>): Promise<McpToolOutput<'game_reload'>> => {
  allowed();
  return tools().game_reload(input);
};
export const gameInput = async (input: McpToolInput<'game_input'>): Promise<McpToolOutput<'game_input'>> => {
  allowed();
  return tools().game_input(input);
};
export const gameImportAsset = async (input: McpToolInput<'game_import_asset'>): Promise<McpToolOutput<'game_import_asset'>> => {
  allowed();
  return tools().game_import_asset(input);
};
export const gameReplayRecord = async (input: McpToolInput<'game_replay_record'>): Promise<McpToolOutput<'game_replay_record'>> => {
  allowed();
  return tools().game_replay_record(input);
};
export const gameReplayPlay = async (input: McpToolInput<'game_replay_play'>): Promise<McpToolOutput<'game_replay_play'>> => {
  allowed();
  return tools().game_replay_play(input);
};
export const gameAssertState = async (input: McpToolInput<'game_assert_state'>): Promise<McpToolOutput<'game_assert_state'>> => {
  allowed();
  return tools().game_assert_state(input);
};
export const gameAssertFrame = async (input: McpToolInput<'game_assert_frame'>): Promise<McpToolOutput<'game_assert_frame'>> => {
  allowed();
  return tools().game_assert_frame(input);
};
export const gamePlaytest = async (input: McpToolInput<'game_playtest'>): Promise<McpToolOutput<'game_playtest'>> => {
  allowed();
  return tools().game_playtest(input);
};
