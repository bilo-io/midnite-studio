import { z } from 'zod';

import {
  ChecksVerdictSchema,
  FileDiffSchema,
  ForgePullsResultSchema,
  ForgeRunsResultSchema,
  GraphRowSchema,
  RefSchema,
  RepoDescriptorSchema,
  SETTINGS_PAGE_IDS,
  StatusResultSchema,
  VIEW_IDS,
  WindowRoleSchema,
} from './domain';
import {
  CompanionAgentGetOutputSchema,
  CompanionAgentSetInputSchema,
  CompanionAgentSetOutputSchema,
  CompanionModelsListInputSchema,
  CompanionModelsListOutputSchema,
  CompanionProfileListOutputSchema,
  CompanionProfileNameInputSchema,
  CompanionProfileOpOutputSchema,
  CompanionSettingsGetOutputSchema,
  CompanionSettingsSetInputSchema,
  CompanionSettingsSetOutputSchema,
  CompanionVoicesListOutputSchema,
} from './companion-mcp';
import { ResourceKindSchema, ResourceRefSchema } from './domain/resource-ref';
import {
  SettingsGetInputSchema,
  SettingsGetOutputSchema,
  SettingsListInputSchema,
  SettingsListOutputSchema,
  SettingsResetInputSchema,
  SettingsSetInputSchema,
  SettingsSetOutputSchema,
} from './settings-mcp';
import { isCommandId } from './keybindings';
import {
  KnowledgeFindInputSchema,
  KnowledgeFindOutputSchema,
  KnowledgeNeighboursInputSchema,
  KnowledgeNeighboursOutputSchema,
} from './knowledge-mcp';
import {
  GameCreateInputSchema,
  GameCreateOutputSchema,
  GameGetManifestOutputSchema,
  GameImportAssetInputSchema,
  GameImportAssetOutputSchema,
  GameInputInputSchema,
  GameInputOutputSchema,
  GameListOutputSchema,
  GameLogsInputSchema,
  GameLogsOutputSchema,
  GameOkOutputSchema,
  GameOpenOutputSchema,
  GameRunOutputSchema,
  GameScreenshotInputSchema,
  GameSetManifestInputSchema,
  GameStateOutputSchema,
  GameLevelGetInputSchema,
  GameLevelGetOutputSchema,
  GameLevelListOutputSchema,
  GameLevelSetInputSchema,
  GameLevelSetOutputSchema,
  GameLevelQueryInputSchema,
  GameLevelQueryOutputSchema,
  GameLevelValidateInputSchema,
  GameLevelValidateOutputSchema,
  GameEntityBatchInputSchema,
  GameAssetsListInputSchema,
  GameAssetsListOutputSchema,
  GamePrefabListOutputSchema,
  GamePrefabSaveInputSchema,
  GamePrefabSaveOutputSchema,
  GameLevelScatterInputSchema,
  GameLevelHistoryInputSchema,
  GameLevelHistoryOutputSchema,
  GameLevelDiffInputSchema,
  GameLevelDiffOutputSchema,
  GameLevelPinsInputSchema,
  GameLevelPinsOutputSchema,
  GameTilesPaintInputSchema,
  GameTilesFillInputSchema,
  GameTilesAutotileInputSchema,
  GameTilesWriteOutputSchema,
  GameLevelEnvironmentInputSchema,
  GameLevelEnvironmentOutputSchema,
  GameEntityTypesInputSchema,
  GameEntityTypesOutputSchema,
  GameEntityTypesSetInputSchema,
  GameEntityTypesSetOutputSchema,
  GameTerrainHeightInputSchema,
  GameTerrainHeightOutputSchema,
  GameEntityAddInputSchema,
  GameEntityUpdateInputSchema,
  GameEntityDeleteInputSchema,
  GameEntityWriteOutputSchema,
  GameLevelScatterOutputSchema,
  GameLevelSelectInputSchema,
  GameLevelSelectOutputSchema,
  GameLevelFrameInputSchema,
  GameLevelFrameOutputSchema,
  GameLevelViewInputSchema,
  GamePlayFromInputSchema,
  GamePlayFromOutputSchema,
  GameEntitiesInputSchema,
  GameEntitiesOutputSchema,
  GameDebugOverlayInputSchema,
  GameDebugOverlayOutputSchema,
  GameGotoInputSchema,
  GameGotoOutputSchema,
  GameDoctorOutputSchema,
  GameDoctorFixInputSchema,
  GameDoctorFixOutputSchema,
  GameToolTargetSchema,
  GameAssertFrameInputSchema,
  GameAssertStateInputSchema,
  GameAssertStateOutputSchema,
  GameContentOutputSchema,
  GamePlaytestInputSchema,
  GameReplayPlayInputSchema,
  GameReplayPlayOutputSchema,
  GameReplayRecordInputSchema,
  GameReplayRecordOutputSchema,
} from './media-game-mcp';
import {
  ModelAutoRigInputSchema,
  ModelBakeInputSchema,
  ModelDecimateInputSchema,
  ModelExportInputSchema,
  ModelLayerAddInputSchema,
  ModelLayerListInputSchema,
  ModelSetReferenceViewsInputSchema,
  ModelCompareReferenceInputSchema,
  ModelLayerListResultSchema,
  ModelLayerRemoveInputSchema,
  ModelLayerUpdateInputSchema,
  ModelMaterialSetInputSchema,
  ModelPaintStrokeInputSchema,
  ModelLandmarksResultSchema,
  ModelMaskInputSchema,
  ModelRemeshInputSchema,
  ModelRetopoInputSchema,
  ModelSculptStrokeInputSchema,
  ModelSculptUndoInputSchema,
  ModelSubdivideInputSchema,
  ModelUnwrapInputSchema,
  ModelEditResultSchema,
  ModelGetRigResultSchema,
  ModelListInputSchema,
  ModelPatchAnimationsInputSchema,
  ModelPatchPartsInputSchema,
  ModelPatchRigInputSchema,
  ModelRenderPreviewInputSchema,
  ModelRetargetInputSchema,
  ModelConvertToMeshInputSchema,
  ModelSdfBakeInputSchema,
  ModelSdfPatchInputSchema,
  ModelSdfSetInputSchema,
  ModelSetSpecInputSchema,
  ModelToolTargetSchema,
  ModelGenerateSf3dInputSchema,
  ModelGenerateSf3dResultSchema,
  ModelSf3dStatusInputSchema,
  ModelSf3dStatusResultSchema,
} from './media-model-mcp';
import { SfxMcpGenerateInputSchema, SfxMcpGenerateResultSchema, SfxMcpStatusInputSchema, SfxMcpStatusResultSchema } from './media-sfx-mcp';
import {
  TerrainMcpBuildResultSchema,
  TerrainEditResultSchema,
  TerrainExportInputSchema,
  TerrainExportOutputSchema,
  TerrainGetSpecResultSchema,
  TerrainGetStatsResultSchema,
  TerrainListInputSchema,
  TerrainListResultSchema,
  TerrainOpenResultSchema,
  TerrainRenderPreviewInputSchema,
  TerrainSetInputInputSchema,
  TerrainMcpSetInputResultSchema,
  TerrainSetSpecInputSchema,
  TerrainToolTargetSchema,
} from './media-terrain-mcp';
import {
  MapGenerateInputSchema,
  MapGetResultSchema,
  MapPatchInputSchema,
  MapPatchResultSchema,
  SpriteCancelOutputSchema,
  SpriteEditResultSchema,
  SpriteExportInputSchema,
  SpriteExportOutputSchema,
  SpriteGenerateInputSchema,
  SpriteGetReportResultSchema,
  SpriteGetSpecResultSchema,
  SpriteJobInputSchema,
  SpriteJobStartedSchema,
  SpriteJobStatusOutputSchema,
  SpriteListInputSchema,
  SpriteListResultSchema,
  SpriteOpenResultSchema,
  SpritePatchFramesInputSchema,
  SpritePatchFramesOutputSchema,
  SpriteRecommendInputSchema,
  SpriteRecommendResultSchema,
  SpriteRegenerateFramesInputSchema,
  SpriteRenderPreviewInputSchema,
  SpriteSetSpecInputSchema,
  SpriteToolTargetOrSpecSchema,
  SpriteToolTargetSchema,
} from './media-sprite-mcp';
import {
  MapCaptureTerrainInputSchema,
  MapCaptureTerrainResultSchema,
  MapGotoInputSchema,
  MapGotoResultSchema,
  MapListInputSchema,
  MapListResultSchema,
  MapMeasureInputSchema,
  MapMeasureResultSchema,
} from './media-map-mcp';
import {
  MusicAddCcInputSchema,
  MusicAddNotesInputSchema,
  MusicAddPitchbendsInputSchema,
  MusicAddTrackInputSchema,
  MusicEditResultSchema,
  MusicGetInfoInputSchema,
  MusicGetNotesInputSchema,
  MusicGetNotesResultSchema,
  MusicGetTrackInputSchema,
  MusicGetTrackResultSchema,
  MusicGetTracksInputSchema,
  MusicGetTracksResultSchema,
  MusicInfoResultSchema,
  MusicToolListInputSchema,
  MusicToolListResultSchema,
  MusicOpenInputSchema,
  MusicOpenResultSchema,
  MusicRemoveNotesInputSchema,
  MusicRenderPreviewInputSchema,
  MusicRenderPreviewResultSchema,
  MusicSaveInputSchema,
  MusicSaveResultSchema,
  MusicSetTempoInputSchema,
} from './media-music-mcp';
import type { ContentProvenance } from './provenance';
import {
  StartupMilestonesInputSchema,
  StartupMilestonesResultSchema,
  StartupProjectionInputSchema,
  StartupProjectionResultSchema,
  StartupProjectionsInputSchema,
  StartupProjectionsResultSchema,
  StartupRunwayInputSchema,
  StartupRunwayResultSchema,
  StartupSendProjectionInputSchema,
  StartupSummaryInputSchema,
  StartupSummaryResultSchema,
  StartupUpsertMilestoneInputSchema,
  StartupUpsertProjectionInputSchema,
  StartupWriteResultSchema,
} from './startup-mcp';
import { WorkflowGateDecisionSchema } from './workflow';

/**
 * Midnite Studio speaks MCP (Phase 57).
 *
 * `MCP_TOOLS` is the single source of truth for every tool this app's MCP
 * server answers — id, the one-line description a model reads to decide
 * whether to call it, and its zod input/output schemas — in the house style
 * of `COMMANDS` (`keybindings.ts`): `McpToolId` and `MCP_TOOL_IDS` are derived
 * from it, never hand-maintained separately.
 *
 * **Inputs are new schemas keyed by filesystem path, not reused `RepoId`
 * extensions.** Nearly every request schema in `ipc/schemas.ts` extends
 * `RepoId` (`StatusGetRequest = RepoId.extend({ worktreePath: z.string().optional() })`),
 * and a repo *id* is the one thing an agent in a shell cannot know — it knows
 * its own `cwd`. `McpRepoTarget` is the one new input primitive every tool
 * builds on.
 *
 * **Outputs are reused, verbatim.** Every tool's `output` is an existing
 * export from `domain/` — `StatusResultSchema`, `GraphRowSchema`, `RefSchema`,
 * `FileDiffSchema`, the forge result schemas — never a re-typed copy. Where a
 * tool needs a shape those don't already have on their own (`repo.resolve`'s
 * paired branch name, `forge.checks`'s verdict), the existing schema is
 * extended with a plain field rather than rebuilt.
 */

/**
 * Every tool call is scoped to a repository the caller names by path — an
 * agent knows its `cwd`, never Midnite Studio's internal `repoId`. Every
 * tool's dispatcher resolves this to a registered repository via
 * `resolveRepoRoot` + the repo registry before touching git (Phase 57 Theme D)
 * rather than trusting it outright.
 */
export const McpRepoTarget = z.object({ repoPath: z.string().min(1) });

/** Every entry's shape. `input`/`output` stay `z.ZodTypeAny` so each tool keeps its own literal schema type under `satisfies` rather than being widened. */
type McpToolEntry = {
  id:
    | 'repo.list'
    | 'repo.resolve'
    | 'status.get'
    | 'graph.log'
    | 'diff.file'
    | 'branch.list'
    | 'forge.pulls'
    | 'forge.checks'
    | 'knowledge.find'
    | 'knowledge.neighbours'
    | 'ui.state'
    | 'ui.navigate'
    | 'ui.command'
    | 'ui.reveal'
    | 'ui.find'
    | 'workflow_gates_list'
    | 'workflow_gate_decide'
    | 'model_list'
    | 'model_open'
    | 'model_get_spec'
    | 'model_set_spec'
    | 'model_patch_parts'
    | 'model_render_preview'
    | 'model_get_reference_image'
    | 'model_set_reference_views'
    | 'model_compare_reference'
    | 'model_get_rig'
    | 'model_auto_rig'
    | 'model_patch_rig'
    | 'model_patch_animations'
    | 'model_retarget'
    | 'model_convert_to_mesh'
    | 'model_sdf_set'
    | 'model_sdf_patch'
    | 'model_sdf_bake'
    | 'model_get_landmarks'
    | 'model_sculpt_stroke'
    | 'model_mask'
    | 'model_subdivide'
    | 'model_remesh'
    | 'model_sculpt_undo'
    | 'model_decimate'
    | 'model_retopo'
    | 'model_unwrap'
    | 'model_bake'
    | 'model_export'
    | 'model_layer_list'
    | 'model_material_set'
    | 'model_layer_add'
    | 'model_layer_update'
    | 'model_layer_remove'
    | 'model_paint_stroke'
    | 'model_save'
    | 'model_sf3d_status'
    | 'model_generate_sf3d'
    | 'game_list'
    | 'game_create'
    | 'game_open'
    | 'game_get_manifest'
    | 'game_set_manifest'
    | 'game_run'
    | 'game_stop'
    | 'game_reload'
    | 'game_screenshot'
    | 'game_logs'
    | 'game_input'
    | 'game_state'
    | 'game_import_asset'
    | 'game_replay_record'
    | 'game_replay_play'
    | 'game_assert_state'
    | 'game_assert_frame'
    | 'game_playtest'
    | 'game_level_list'
    | 'game_level_get'
    | 'game_level_set'
    | 'game_level_query'
    | 'game_level_validate'
    | 'game_entity_batch'
    | 'game_entity_add'
    | 'game_entity_update'
    | 'game_entity_delete'
    | 'game_level_select'
    | 'game_level_frame'
    | 'game_level_view'
    | 'game_goto'
    | 'game_play_from'
    | 'game_entities'
    | 'game_debug_overlay'
    | 'game_doctor'
    | 'game_doctor_fix'
    | 'game_assets_list'
    | 'game_prefab_list'
    | 'game_prefab_save'
    | 'game_level_scatter'
    | 'game_level_history'
    | 'game_level_diff'
    | 'game_level_pins'
    | 'game_tiles_paint'
    | 'game_tiles_fill'
    | 'game_tiles_autotile'
    | 'game_level_environment'
    | 'game_entity_types'
    | 'game_entity_types_set'
    | 'game_terrain_height'
    | 'terrain_list'
    | 'terrain_open'
    | 'terrain_get_spec'
    | 'terrain_set_spec'
    | 'terrain_set_input'
    | 'terrain_build'
    | 'terrain_render_preview'
    | 'terrain_get_stats'
    | 'terrain_export'
    | 'sprite_list'
    | 'sprite_open'
    | 'sprite_get_spec'
    | 'sprite_set_spec'
    | 'sprite_recommend_method'
    | 'sprite_generate'
    | 'sprite_regenerate_frames'
    | 'sprite_patch_frames'
    | 'sprite_render_preview'
    | 'sprite_get_report'
    | 'sprite_job_status'
    | 'sprite_cancel'
    | 'tileset_generate'
    | 'background_generate'
    | 'map_generate'
    | 'map_get'
    | 'map_patch'
    | 'sprite_export'
    | 'map_list'
    | 'map_measure'
    | 'map_goto'
    | 'map_capture_terrain'
    | 'music_list'
    | 'music_open'
    | 'music_get_info'
    | 'music_set_tempo'
    | 'music_get_tracks'
    | 'music_get_track'
    | 'music_get_notes'
    | 'music_add_notes'
    | 'music_remove_notes'
    | 'music_add_cc'
    | 'music_add_pitchbends'
    | 'music_add_track'
    | 'music_save'
    | 'music_render_preview'
    | 'sfx_status'
    | 'sfx_generate'
    | 'companion_settings_get'
    | 'companion_settings_set'
    | 'companion_voices_list'
    | 'companion_profile_list'
    | 'companion_profile_save'
    | 'companion_profile_switch'
    | 'companion_profile_delete'
    | 'companion_agent_get'
    | 'companion_agent_set'
    | 'companion_models_list'
    | 'settings_list'
    | 'settings_get'
    | 'settings_set'
    | 'settings_reset'
    | 'startup_summary'
    | 'startup_runway'
    | 'startup_milestones'
    | 'startup_projections'
    | 'startup_projection'
    | 'startup_upsert_milestone'
    | 'startup_upsert_projection'
    | 'startup_send_projection_to_runway';
  title: string;
  /**
   * The text a model actually reads to decide whether to call this tool.
   * Rule, not aspiration: at most 220 characters, one sentence, starting with
   * a verb, naming the shell command it replaces — asserted in `mcp.test.ts`.
   */
  description: string;
  input: z.ZodTypeAny;
  output: z.ZodTypeAny;
  /**
   * `false` marks a tool that changes what the app shows. No tool changes a
   * repository — that is still Phase 57 Decision 5's deferred follow-up.
   * The eight repo-reading tools above are all `true`; Phase 81 Theme F's
   * `ui.navigate`/`ui.command` are the first two to say `false`.
   */
  readOnly: boolean;
};

export const MCP_TOOLS = {
  'repo.list': {
    id: 'repo.list',
    title: 'List open repositories',
    description:
      'Lists every repository Midnite Studio has open — use instead of `find ~ -name .git -type d` to discover checkouts; each entry carries its path, name and current branch.',
    input: z.object({}),
    output: z.array(RepoDescriptorSchema),
    readOnly: true,
  },
  'repo.resolve': {
    id: 'repo.resolve',
    title: 'Resolve a path to its repository',
    description:
      'Resolves a filesystem path to its registered repository and current branch — use instead of `git rev-parse --show-toplevel` plus `git branch --show-current`.',
    input: McpRepoTarget,
    output: z.object({
      repo: RepoDescriptorSchema,
      /** The branch checked out at `repoPath` specifically — may differ from `repo.headRef` when `repoPath` is a linked worktree. */
      branch: z.string().nullable(),
    }),
    readOnly: true,
  },
  'status.get': {
    id: 'status.get',
    title: 'Get working tree status',
    description:
      'Returns the parsed working tree (staged, unstaged, untracked, conflicted) for a repository — use instead of `git status --porcelain`; conflict states are already classified.',
    input: McpRepoTarget,
    output: StatusResultSchema,
    readOnly: true,
  },
  'graph.log': {
    id: 'graph.log',
    title: 'Get the laid-out commit graph',
    description:
      'Returns laid-out commit graph rows, lanes and edges included, for a repository — use instead of `git log --graph`; lane layout is not something a shell can reproduce cheaply.',
    input: McpRepoTarget.extend({
      /** Default 50, hard maximum 200 — clamped server-side, never trusted from the caller (Decision 3). */
      limit: z.number().int().min(1).max(200).optional(),
    }),
    output: z.array(GraphRowSchema),
    readOnly: true,
  },
  'diff.file': {
    id: 'diff.file',
    title: 'Get one file’s diff',
    description:
      'Returns a parsed unified diff for one file in a repository — use instead of `git diff -- <path>`; a binary or over-cap diff is refused rather than truncated.',
    input: McpRepoTarget.extend({
      path: z.string().min(1),
      staged: z.boolean().optional(),
      context: z.number().int().min(0).max(1000).optional(),
    }),
    output: FileDiffSchema,
    readOnly: true,
  },
  'branch.list': {
    id: 'branch.list',
    title: 'List branches',
    description:
      'Lists local and remote branches with ahead/behind counts — use instead of `git for-each-ref refs/heads refs/remotes`; tracking info is already resolved.',
    input: McpRepoTarget,
    output: z.array(RefSchema),
    readOnly: true,
  },
  'forge.pulls': {
    id: 'forge.pulls',
    title: 'List pull requests',
    description:
      'Lists a repository’s pull requests through the user’s own `gh` CLI — use instead of `gh pr list`; review decision and checks rollup are already parsed.',
    input: McpRepoTarget.extend({
      limit: z.number().int().min(1).max(100).optional(),
      state: z.enum(['open', 'closed', 'merged', 'all']).optional(),
    }),
    output: ForgePullsResultSchema,
    readOnly: true,
  },
  'forge.checks': {
    id: 'forge.checks',
    title: 'Get CI runs and their verdict',
    description:
      'Lists recent CI runs and a pass/fail verdict for a branch — use instead of `gh run list` plus eyeballing conclusions; the verdict is computed from the same runs.',
    input: McpRepoTarget.extend({
      limit: z.number().int().min(1).max(100).optional(),
      /** Defaults to the branch checked out at `repoPath`. */
      branch: z.string().optional(),
    }),
    output: ForgeRunsResultSchema.extend({
      /** `null` when there is nothing to say — see `checksVerdict` in `domain/checks-verdict.ts`. */
      verdict: ChecksVerdictSchema.nullable(),
    }),
    readOnly: true,
  },
  /*
   * Phase 94 Theme G — the repo's graphify knowledge graph, read for an agent. Same rules as the
   * repo reads above (explicit `repoPath`, clamped limits, no switch); `knowledge-mcp.ts` has why,
   * and why `source_location` is here when the canvas projection drops it.
   */
  'knowledge.find': {
    id: 'knowledge.find',
    title: 'Find knowledge-graph nodes',
    description:
      'Finds knowledge-graph nodes whose label, id or file contains the text, with `file:line` and staleness — plain substring matching, unranked, so not a stand-in for `graphify query`.',
    input: KnowledgeFindInputSchema,
    output: KnowledgeFindOutputSchema,
    readOnly: true,
  },
  'knowledge.neighbours': {
    id: 'knowledge.neighbours',
    title: 'Get a node’s neighbourhood',
    description:
      'Returns the nodes and links within two hops of a knowledge-graph node, breadth-first and capped — use instead of reading `graphify-out/graph.json`; unranked, unlike `graphify query`.',
    input: KnowledgeNeighboursInputSchema,
    output: KnowledgeNeighboursOutputSchema,
    readOnly: true,
  },
  /*
   * Phase 81 Theme F — the other half of "deepen the connection". These
   * three are the only tools an agent session gets for steering the window
   * itself, gated by their own `Settings ▸ MCP ▸ Let agents steer the UI`
   * switch (`allowUi` on `McpSettings`) — always listed by `tools/list` so
   * an agent can plan around them, refused with a named reason while the
   * switch is off (Decision 11).
   */
  'ui.state': {
    id: 'ui.state',
    title: 'Read the window state',
    description:
      'Reads which view Midnite Studio is showing, which panels are detached and whether the screen is locked — use before `ui.navigate` instead of guessing what the user can see.',
    input: z.object({}),
    output: z.object({
      activeView: z.enum(VIEW_IDS),
      settingsPage: z.enum(SETTINGS_PAGE_IDS).nullable(),
      detached: z.array(WindowRoleSchema),
      /** The selected repository's worktree root, or `null` when none is open. */
      repoPath: z.string().nullable(),
      locked: z.boolean(),
      /** Whether `ui.navigate`/`ui.command` will actually run — the reason to check this before calling either. */
      uiToolsEnabled: z.boolean(),
      /** The last resource a reveal landed on (Phase 112 Theme I), or `null` before any. */
      lastRevealed: ResourceRefSchema.nullable(),
    }),
    readOnly: true,
  },
  'ui.navigate': {
    id: 'ui.navigate',
    title: 'Open a view or settings page',
    description:
      'Opens a view or settings page, or focuses its window if already detached — call `ui.state` first to see what the user can already see.',
    input: z.object({
      /** Required unless `url` is given — checked in the handler, so `tools/list` keeps a plain `view` enum. */
      view: z.enum(VIEW_IDS).optional(),
      page: z.enum(SETTINGS_PAGE_IDS).optional(),
      issue: z.number().int().positive().optional(),
      /** Opens this URL in the browser panel (Phase 112 Theme I). */
      url: z.string().url().optional(),
    }),
    output: z.object({ did: z.enum(['navigated', 'focused-window']), view: z.enum(VIEW_IDS).optional() }),
    readOnly: false,
  },
  'ui.command': {
    id: 'ui.command',
    title: 'Run a direct-tier palette command',
    description:
      'Runs one direct-tier palette command by id — refusing a `confirm`- or `never`-tier id, which needs the user or the palette itself.',
    input: z.object({
      /** `z.enum` cannot take `COMMAND_IDS` — it is a mapped array, not a tuple (`keybindings.ts`). */
      id: z.string().refine(isCommandId, 'not a known command id'),
    }),
    output: z.object({ did: z.literal('ran'), label: z.string() }),
    readOnly: false,
  },
  'ui.reveal': {
    id: 'ui.reveal',
    title: 'Reveal a resource',
    description:
      'Opens one thing in the app — a commit, PR, chat, note, file, setting — from a `ref`, such as one `ui.find` returned, if the UI switch is on.',
    input: z.object({ ref: ResourceRefSchema }),
    output: z.object({ did: z.literal('revealed'), label: z.string() }),
    readOnly: false,
  },
  'ui.find': {
    id: 'ui.find',
    title: 'Find resources by description',
    description:
      'Finds things the user could open by a description — pass a result\'s `ref` to `ui.reveal`; returns refs, titles and links only, never bodies, while the UI switch is on.',
    input: z.object({
      query: z.string().min(1),
      kinds: z.array(ResourceKindSchema).optional(),
      limit: z.number().int().positive().max(20).optional(),
    }),
    output: z.object({
      matches: z.array(
        z.object({
          ref: ResourceRefSchema,
          title: z.string(),
          detail: z.string().optional(),
          /** `midnite-studio://reveal?ref=…` — pasteable, opens the same thing. */
          link: z.string(),
        }),
      ),
    }),
    readOnly: true,
  },
  /*
   * Phase 97 Theme D — a workflow's own human gate, over MCP. `workflow_gate_decide`
   * is this app's FIRST non-read-only MCP tool that touches app state rather
   * than the window chrome (`ui.navigate`/`ui.command` steer the UI; this
   * decides a real paused run) — gated by its own `Settings ▸ MCP ▸ Let
   * agents decide workflow gates` switch (`allowGateDecide` on
   * `McpSettings`), off by default and never implied by `enabled` or
   * `allowUi`, the identical posture Theme F already established for those
   * two. Workflows are global (no `repoPath` — see `workflow.ts`'s own doc
   * comment), so neither tool extends `McpRepoTarget`.
   */
  workflow_gates_list: {
    id: 'workflow_gates_list',
    title: 'List gates waiting for approval',
    description:
      'Lists every workflow run currently paused on a human gate — call before `workflow_gate_decide` to find a runId/nodeId to decide.',
    input: z.object({}),
    output: z.array(
      z.object({
        runId: z.string(),
        workflowId: z.string(),
        workflowName: z.string(),
        nodeId: z.string(),
        label: z.string(),
        title: z.string(),
        instructions: z.string(),
        /** Epoch ms this node started waiting. */
        startedAt: z.number().int().nonnegative().optional(),
      }),
    ),
    readOnly: true,
  },
  workflow_gate_decide: {
    id: 'workflow_gate_decide',
    title: 'Decide a waiting workflow gate',
    description:
      'Approves or rejects one gate a workflow run is paused on — call `workflow_gates_list` first to find its runId/nodeId, refused unless its own Settings switch is on.',
    input: z.object({
      runId: z.string().min(1),
      nodeId: z.string().min(1),
      decision: WorkflowGateDecisionSchema,
      note: z.string().optional(),
    }),
    output: z.object({ decided: z.literal(true) }),
    readOnly: false,
  },
  /*
   * Media ▸ Models (Phase 99 Theme G) — build a 3D model iteratively. The three
   * read tools and the preview render always work once the server is on; the
   * tools that change a model or the window are gated by `Settings ▸ MCP ▸ Let
   * agents edit 3D models` (`allowModels` on `McpSettings`), off by default.
   * Every call names the model by `repoPath` + `project` + `model`, and an
   * edit shows up live in the open Models tab. Full flow: `media-model-mcp.ts`.
   */
  model_list: {
    id: 'model_list',
    title: 'List 3D models',
    description:
      'Lists the Models projects and the 3D models in them with their part counts — use instead of `ls .midnite/media/model`; the `model` path it returns is what every other model tool takes.',
    input: ModelListInputSchema,
    output: z.object({
      projects: z.array(
        z.object({
          name: z.string(),
          models: z.array(z.object({ model: z.string(), name: z.string(), parts: z.number().nullable(), mtimeMs: z.number() })),
        }),
      ),
    }),
    readOnly: true,
  },
  model_open: {
    id: 'model_open',
    title: 'Show a model in the Models tab',
    description:
      'Opens one model in the Models tab so the user watches edits land live — use after `model_list`; refused unless its own Settings switch is on.',
    input: ModelToolTargetSchema,
    output: z.object({ opened: z.literal(true), model: z.string() }),
    readOnly: false,
  },
  model_get_spec: {
    id: 'model_get_spec',
    title: 'Read a model’s design and the schema',
    description:
      'Returns a model’s design JSON with part ids, plus the schema, limits and primitive reference — use instead of reading the `.json` sidecar; call it first to learn the format.',
    input: ModelToolTargetSchema,
    output: z.object({
      spec: z.unknown(),
      revision: z.number().int(),
      schema: z.unknown(),
      reference: z.string(),
      limits: z.object({ maxParts: z.number() }),
    }),
    readOnly: true,
  },
  model_set_spec: {
    id: 'model_set_spec',
    title: 'Replace a model’s whole design',
    description:
      'Replaces a model’s whole design, or starts a new model when `model` is a bare name — validated, with per-field errors; refused unless its own Settings switch is on.',
    input: ModelSetSpecInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_patch_parts: {
    id: 'model_patch_parts',
    title: 'Add, update or remove parts by id',
    description:
      'Patches a model’s parts by id with add, update and remove ops, all or nothing — use instead of resending the whole design to `model_set_spec`; refused unless its own Settings switch is on.',
    input: ModelPatchPartsInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_render_preview: {
    id: 'model_render_preview',
    title: 'Render the model from several angles',
    description:
      'Renders a model to PNG images from front, side, top and iso cameras, posed mid-clip if asked — use instead of judging the `model_get_spec` JSON; returns image content, at most 768 px each.',
    input: ModelRenderPreviewInputSchema,
    output: z.object({ _content: z.array(z.unknown()) }),
    readOnly: true,
  },
  model_get_reference_image: {
    id: 'model_get_reference_image',
    title: 'Get the user’s reference picture',
    description:
      'Returns the picture the user attached to a model as image content — use instead of a text description of it; answers not-found when there is none, see `model_list`.',
    input: ModelToolTargetSchema,
    output: z.object({ _content: z.array(z.unknown()) }),
    readOnly: true,
  },
  model_set_reference_views: {
    id: 'model_set_reference_views',
    title: 'Match the reference picture to the model',
    description:
      'Saves front/side/top orthographic views (scale, offset) registering the reference picture to the model, or fits one to a given height — use before `model_compare_reference`; refused unless its switch is on.',
    input: ModelSetReferenceViewsInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_compare_reference: {
    id: 'model_compare_reference',
    title: 'Score the model against the reference',
    description:
      'Scores the model’s silhouette and width profile against the matched reference views, names regions too wide/narrow/tall/short, draws an overlay and plans the next pass — use after `model_set_reference_views`.',
    input: ModelCompareReferenceInputSchema,
    output: z.object({ _content: z.array(z.unknown()) }),
    readOnly: true,
  },
  model_get_rig: {
    id: 'model_get_rig',
    title: 'Read a model’s rig and clips',
    description:
      'Returns a model’s anatomy, bones, part bindings, clips, the anatomy’s bone table and any rig problems — use instead of reading `rig` out of `model_get_spec` by hand.',
    input: ModelToolTargetSchema,
    output: ModelGetRigResultSchema,
    readOnly: true,
  },
  model_auto_rig: {
    id: 'model_auto_rig',
    title: 'Set the anatomy and place a rig',
    description:
      'Sets a model’s anatomy (biped, quadruped, vehicle or static) and places a fresh rig from its parts — use instead of writing bones into `model_set_spec`; refused unless its own Settings switch is on.',
    input: ModelAutoRigInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_patch_rig: {
    id: 'model_patch_rig',
    title: 'Move, add or remove bones and bindings',
    description:
      'Patches a model’s bones, part bindings, facing and skin falloff, validated all or nothing — use after `model_auto_rig` to correct it; refused unless its own Settings switch is on.',
    input: ModelPatchRigInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_patch_animations: {
    id: 'model_patch_animations',
    title: 'Add, change or remove animation clips',
    description:
      'Adds, updates, removes and keys a rigged model’s animation clips by name, all or nothing — use instead of resending `animations` to `model_set_spec`; refused unless its own Settings switch is on.',
    input: ModelPatchAnimationsInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_retarget: {
    id: 'model_retarget',
    title: 'Copy clips from another model',
    description:
      'Copies another rigged model’s clips onto this one by canonical bone name — use instead of re-adding them with `model_patch_animations`; refused unless its own Settings switch is on.',
    input: ModelRetargetInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_convert_to_mesh: {
    id: 'model_convert_to_mesh',
    title: 'Convert primitives to a sculpt mesh',
    description:
      'Converts a design’s primitives (or the named `parts`) into one watertight sculpt mesh, keeping the primitives hidden; refused unless its own Settings switch is on.',
    input: ModelConvertToMeshInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_sdf_set: {
    id: 'model_sdf_set',
    title: 'Set an SDF shape',
    description:
      'Blocks out an organic form as a signed-distance `tree` (primitives, smooth booleans, modifiers) baked into a sculpt part — use instead of stacking primitives; refused unless its own Settings switch is on.',
    input: ModelSdfSetInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_sdf_patch: {
    id: 'model_sdf_patch',
    title: 'Edit an SDF shape',
    description:
      'Adds, updates, moves, wraps or removes an SDF part’s nodes by name and re-bakes it — use instead of resending the tree to `model_sdf_set`; refused unless its own Settings switch is on.',
    input: ModelSdfPatchInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_sdf_bake: {
    id: 'model_sdf_bake',
    title: 'Re-bake an SDF shape',
    description:
      'Rebakes an SDF part’s tree at another `resolution` (16–256), finer once the form is right — use instead of resending it to `model_sdf_set`; refused unless its own Settings switch is on.',
    input: ModelSdfBakeInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_get_landmarks: {
    id: 'model_get_landmarks',
    title: 'Read a model’s landmarks',
    description:
      'Returns the named points (top_of_head, nose_tip, chin, ears, hands, feet) found on a model, with any the design overrides — use instead of guessing coordinates for a `model_sculpt_stroke` target.',
    input: ModelToolTargetSchema,
    output: ModelLandmarksResultSchema,
    readOnly: true,
  },
  model_sculpt_stroke: {
    id: 'model_sculpt_stroke',
    title: 'Sculpt with a brush stroke',
    description:
      'Sculpts a sculpt part with a brush aimed by preview pixels, a bone, landmark, group, world path or the open mask, with a thumbnail — use after `model_sdf_set`; refused unless its own Settings switch is on.',
    input: ModelSculptStrokeInputSchema,
    output: z.union([ModelEditResultSchema, z.object({ _content: z.array(z.unknown()) })]),
    readOnly: false,
  },
  model_mask: {
    id: 'model_mask',
    title: 'Mask part of a sculpt',
    description:
      'Masks, unmasks, grows, shrinks, inverts or clears a sculpt part’s mask by region or lasso so strokes spare it — use before `model_sculpt_stroke`; refused unless its own Settings switch is on.',
    input: ModelMaskInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_subdivide: {
    id: 'model_subdivide',
    title: 'Subdivide a sculpt',
    description:
      'Adds Loop-subdivision levels to a sculpt part so detail can be carved finer, keeping its shape — use instead of `model_remesh` when the topology is already even; refused unless its own Settings switch is on.',
    input: ModelSubdivideInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_remesh: {
    id: 'model_remesh',
    title: 'Voxel-remesh a sculpt',
    description:
      'Retessellates a sculpt part into even, watertight topology by `voxelSize` or `targetVertices`, dropping its multires levels — use after heavy strokes stretch it; refused unless its own Settings switch is on.',
    input: ModelRemeshInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_sculpt_undo: {
    id: 'model_sculpt_undo',
    title: 'Undo or redo sculpt edits',
    description:
      'Steps a sculpt part back (or forward, with `redo`) through this session’s strokes, masks and remeshes, returning a thumbnail — use instead of countering a stroke; refused unless its own Settings switch is on.',
    input: ModelSculptUndoInputSchema,
    output: z.union([ModelEditResultSchema, z.object({ _content: z.array(z.unknown()) })]),
    readOnly: false,
  },
  model_decimate: {
    id: 'model_decimate',
    title: 'Decimate a sculpt to a low-poly part',
    description:
      'Reduces a sculpt part to a target triangle count or ratio by quadric edge collapse, keeping borders and the rig, hiding the original as bake source — use before `model_unwrap`; refused unless its switch is on.',
    input: ModelDecimateInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_retopo: {
    id: 'model_retopo',
    title: 'Retopologise a sculpt to quads',
    description:
      'Rebuilds a sculpt part as even, quad-dominant topology near a target face count, hiding the original as bake source — use instead of `model_decimate`; refused unless its own Settings switch is on.',
    input: ModelRetopoInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_unwrap: {
    id: 'model_unwrap',
    title: 'Unwrap a sculpt’s UVs',
    description:
      'Unwraps a sculpt part’s UVs with seams by angle and curvature, then packs the charts and reports texel density — use before `model_bake`; refused unless its own Settings switch is on.',
    input: ModelUnwrapInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_bake: {
    id: 'model_bake',
    title: 'Bake maps from a high-poly sculpt',
    description:
      'Bakes tangent-space normal, occlusion, curvature and cavity maps from the high-poly sculpt onto an unwrapped low-poly part as PNGs — use after `model_unwrap`; refused unless its own Settings switch is on.',
    input: ModelBakeInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_export: {
    id: 'model_export',
    title: 'Export a model’s files',
    description:
      'Writes the model as `.glb` (PBR, skin, clips, baked maps), `.obj` and `.fbx` beside its design, by format — use instead of `model_save` for engine files only; refused unless its own Settings switch is on.',
    input: ModelExportInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_layer_list: {
    id: 'model_layer_list',
    title: 'Read a sculpt part’s material layers',
    description:
      'Returns a sculpt part’s PBR base, texture sizes, layer stack (bottom to top), the bakes masks can use and the flattened files — use before `model_layer_update` or `model_paint_stroke`.',
    input: ModelLayerListInputSchema,
    output: ModelLayerListResultSchema,
    readOnly: true,
  },
  model_material_set: {
    id: 'model_material_set',
    title: 'Set a sculpt part’s PBR material',
    description:
      'Sets an unwrapped sculpt part’s base colour, roughness, metalness, emissive and texture sizes, or applies a preset stack (skin, metal, wood…) — use after `model_unwrap`; refused unless its Settings switch is on.',
    input: ModelMaterialSetInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_layer_add: {
    id: 'model_layer_add',
    title: 'Add a material layer',
    description:
      'Adds a fill layer (channel values, noise) or an empty paint layer to a sculpt part’s stack, with a blend mode, opacity and a bake or painted mask — use before `model_paint_stroke`; refused unless its switch is on.',
    input: ModelLayerAddInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_layer_update: {
    id: 'model_layer_update',
    title: 'Change a material layer',
    description:
      'Renames, hides, reorders or retunes a layer — opacity, blend mode, fill values, mask — and re-flattens the textures — use instead of `model_layer_remove` plus re-adding; refused unless its Settings switch is on.',
    input: ModelLayerUpdateInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_layer_remove: {
    id: 'model_layer_remove',
    title: 'Remove a material layer',
    description: 'Removes a layer from a sculpt part’s stack and re-flattens its textures — use instead of hiding it with `model_layer_update` when it is not coming back; refused unless its Settings switch is on.',
    input: ModelLayerRemoveInputSchema,
    output: ModelEditResultSchema,
    readOnly: false,
  },
  model_paint_stroke: {
    id: 'model_paint_stroke',
    title: 'Paint a texture with a brush stroke',
    description:
      'Paints a paint layer’s colour, roughness, metalness, normal, glow or mask with brush, eraser, fill, smudge, clone or stamp, aimed like `model_sculpt_stroke`, with a thumbnail; refused unless its switch is on.',
    input: ModelPaintStrokeInputSchema,
    output: z.union([ModelEditResultSchema, z.object({ _content: z.array(z.unknown()) })]),
    readOnly: false,
  },
  model_save: {
    id: 'model_save',
    title: 'Write the model’s files',
    description:
      'Saves a model by writing its `.json`, `.obj`, `.mtl` and `.fbx` files — call it when the design is finished; refused unless its own Settings switch is on.',
    input: ModelToolTargetSchema,
    output: z.object({ saved: z.literal(true), files: z.array(z.string()) }),
    readOnly: false,
  },
  model_sf3d_status: {
    id: 'model_sf3d_status',
    title: 'SF3D install and run status',
    description:
      'Reports whether the local SF3D image-to-3D engine is installed and how a `model_generate_sf3d` run is going — call it before generating and to poll a run until it has a `.glb`.',
    input: ModelSf3dStatusInputSchema,
    output: ModelSf3dStatusResultSchema,
    readOnly: true,
  },
  model_generate_sf3d: {
    id: 'model_generate_sf3d',
    title: 'Image to textured 3D model (SF3D)',
    description:
      'Starts a local SF3D run that turns a picture of one object into a textured `.glb` in Media ▸ Models; poll `model_sf3d_status`; refused unless SF3D is installed and its own Settings switch is on.',
    input: ModelGenerateSf3dInputSchema,
    output: ModelGenerateSf3dResultSchema,
    readOnly: false,
  },
  /*
   * Media ▸ Games (Phase 107 Theme D) — play-test a game the agent is writing.
   * The read tools work whenever the server is on; everything that creates a
   * game, runs its code or sends it input is gated by `Settings ▸ MCP ▸ Let
   * agents run and edit games` (`allowGames`), off by default. A game is
   * addressed by `gameId` or its absolute path. File edits are not tools: the
   * agent edits the repo with its own tools. Schemas: `media-game-mcp.ts`.
   */
  game_list: {
    id: 'game_list',
    title: 'List games',
    description:
      'Lists the game repos Midnite Studio knows with their engine and starter — use instead of `find ~ -name midnite-game.json`; the `gameId` it returns is what every other game tool takes.',
    input: z.object({}),
    output: GameListOutputSchema,
    readOnly: true,
  },
  game_create: {
    id: 'game_create',
    title: 'Create a game from a starter',
    description:
      'Creates a game repo from a starter, with its own git history — use instead of `git init` plus copying a template; refused unless its own Settings switch is on.',
    input: GameCreateInputSchema,
    output: GameCreateOutputSchema,
    readOnly: false,
  },
  game_open: {
    id: 'game_open',
    title: 'Show a game in the Games tab',
    description:
      'Opens one game in the Games tab so the user watches it run — use after `game_list`; refused unless its own Settings switch is on.',
    input: GameToolTargetSchema,
    output: GameOpenOutputSchema,
    readOnly: false,
  },
  game_get_manifest: {
    id: 'game_get_manifest',
    title: 'Read a game’s manifest',
    description:
      'Reads a game’s `midnite-game.json` as validated JSON with any issues — use instead of `cat midnite-game.json`.',
    input: GameToolTargetSchema,
    output: GameGetManifestOutputSchema,
    readOnly: true,
  },
  game_set_manifest: {
    id: 'game_set_manifest',
    title: 'Patch a game’s manifest',
    description:
      'Merges a patch into `midnite-game.json` after validating it, never touching `vendored` or `kitVersion` — use instead of editing the file by hand; refused unless its own Settings switch is on.',
    input: GameSetManifestInputSchema,
    output: GameOkOutputSchema,
    readOnly: false,
  },
  game_run: {
    id: 'game_run',
    title: 'Run a game in the sandbox',
    description:
      'Runs a game in the isolated runner and waits until it starts — use instead of `npx serve` plus a browser; refused unless its own Settings switch is on.',
    input: GameToolTargetSchema,
    output: GameRunOutputSchema,
    readOnly: false,
  },
  game_stop: {
    id: 'game_stop',
    title: 'Stop a running game',
    description: 'Stops a running game and frees its renderer — use instead of `kill` on a dev server; refused unless its own Settings switch is on.',
    input: GameToolTargetSchema,
    output: GameOkOutputSchema,
    readOnly: false,
  },
  game_reload: {
    id: 'game_reload',
    title: 'Reload a running game',
    description: 'Reloads a running game from disk after an edit — use instead of a browser `F5`; refused unless its own Settings switch is on.',
    input: GameToolTargetSchema,
    output: GameOkOutputSchema,
    readOnly: false,
  },
  game_screenshot: {
    id: 'game_screenshot',
    title: 'Screenshot a running game',
    description:
      'Captures one frame or a burst of frames of a running game as images — use instead of `screencapture` on the window; returns image content.',
    input: GameScreenshotInputSchema,
    output: z.object({ _content: z.array(z.unknown()) }),
    readOnly: true,
  },
  game_logs: {
    id: 'game_logs',
    title: 'Read a game’s console',
    description:
      'Reads a running game’s console output and errors since a cursor — use instead of `tail -f` on a dev server log; pass the returned `next` as `since`.',
    input: GameLogsInputSchema,
    output: GameLogsOutputSchema,
    readOnly: true,
  },
  game_input: {
    id: 'game_input',
    title: 'Send input to a game',
    description:
      'Sends timed key, pointer and gamepad events to a running game — use instead of `osascript` keystrokes; refused unless its own Settings switch is on.',
    input: GameInputInputSchema,
    output: GameInputOutputSchema,
    readOnly: false,
  },
  game_state: {
    id: 'game_state',
    title: 'Read a game’s state',
    description:
      'Reads the state a running game reports through `window.__midnite.getState()` as size-capped JSON — use instead of guessing from a screenshot.',
    input: GameToolTargetSchema,
    output: GameStateOutputSchema,
    readOnly: true,
  },
  game_import_asset: {
    id: 'game_import_asset',
    title: 'Import media into a game',
    description:
      'Copies a Terrain, Sprite, Model, Image or Audio item into a game’s `assets/` and registers it in the index — use instead of `cp` into the repo; refused unless its Settings switch is on.',
    input: GameImportAssetInputSchema,
    output: GameImportAssetOutputSchema,
    readOnly: false,
  },
  game_replay_record: {
    id: 'game_replay_record',
    title: 'Record an input replay',
    description:
      'Starts recording a playthrough from a deterministic restart, or stops and writes `playtests/replays/<name>.replay.json` — use instead of writing input sequences by hand; refused unless its own Settings switch is on.',
    input: GameReplayRecordInputSchema,
    output: GameReplayRecordOutputSchema,
    readOnly: false,
  },
  game_replay_play: {
    id: 'game_replay_play',
    title: 'Play an input replay',
    description:
      'Restarts the game deterministically and plays a frame-indexed replay at 1× or as fast as possible, answering the final state — use instead of `game_input` with timings; refused unless its own Settings switch is on.',
    input: GameReplayPlayInputSchema,
    output: GameReplayPlayOutputSchema,
    readOnly: false,
  },
  game_assert_state: {
    id: 'game_assert_state',
    title: 'Assert on a game’s state at a frame',
    description:
      'Steps a running game to a frame and checks a JSON path of `getState()` with eq, ne, lt, gt, exists or approx — use instead of reading `game_state` and comparing by eye; refused unless its own Settings switch is on.',
    input: GameAssertStateInputSchema,
    output: GameAssertStateOutputSchema,
    readOnly: false,
  },
  game_assert_frame: {
    id: 'game_assert_frame',
    title: 'Compare a frame with a baseline',
    description:
      'Steps a running game to a frame and diffs it against `playtests/baselines/<name>@<frame>.png` (written when missing) — use instead of comparing screenshots by eye; refused unless its Settings switch is on.',
    input: GameAssertFrameInputSchema,
    output: GameContentOutputSchema,
    readOnly: false,
  },
  game_playtest: {
    id: 'game_playtest',
    title: 'Run a game’s play-tests',
    description:
      'Runs `playtests/*.json` (by name, inline, or all) deterministically, answering pass/fail per assertion with failure screenshots — use instead of a hand-driven play session; refused unless its Settings switch is on.',
    input: GamePlaytestInputSchema,
    output: GameContentOutputSchema,
    readOnly: false,
  },
  game_level_list: {
    id: 'game_level_list',
    title: 'List a game’s levels',
    description:
      'Lists the scenes in a game’s `levels/` folder with their kind, the start scene, and whether the game reads its levels from files — use instead of `ls levels`.',
    input: GameToolTargetSchema,
    output: GameLevelListOutputSchema,
    readOnly: true,
  },
  game_level_get: {
    id: 'game_level_get',
    title: 'Read a game level',
    description:
      'Reads one level (`levels/<scene>.tmj`, Tiled JSON) with the problems found in it, no images — use instead of `cat` on the file.',
    input: GameLevelGetInputSchema,
    output: GameLevelGetOutputSchema,
    readOnly: true,
  },
  game_level_set: {
    id: 'game_level_set',
    title: 'Write a game level',
    description:
      'Validates a Tiled JSON level and commits it to `levels/<scene>.tmj` (`create` for a new scene) — use instead of editing the file by hand; refused unless its Settings switch is on.',
    input: GameLevelSetInputSchema,
    output: GameLevelSetOutputSchema,
    readOnly: false,
  },
  game_level_query: {
    id: 'game_level_query',
    title: 'Query a game level',
    description:
      'Finds objects in a level by type, layer, name, id or region, in pixels or metres, including unsaved edits open in the editor — use instead of `game_level_get` on a whole level.',
    input: GameLevelQueryInputSchema,
    output: GameLevelQueryOutputSchema,
    readOnly: true,
  },
  game_level_validate: {
    id: 'game_level_validate',
    title: 'Validate a game level',
    description:
      'Checks a level for problems (no spawn, duplicate ids, unknown types, missing models), unsaved edits included — run after editing and before `game_level_set`.',
    input: GameLevelValidateInputSchema,
    output: GameLevelValidateOutputSchema,
    readOnly: true,
  },
  game_entity_batch: {
    id: 'game_entity_batch',
    title: 'Edit level objects in a batch',
    description:
      'Applies add, update, delete, place-prefab and tile operations to a level all-or-nothing, as one undoable change in the open editor — use instead of `game_level_set`; refused unless its Settings switch is on.',
    input: GameEntityBatchInputSchema,
    output: GameEntityWriteOutputSchema,
    readOnly: false,
  },
  game_entity_add: {
    id: 'game_entity_add',
    title: 'Add level objects',
    description:
      'Adds objects (spawns, exits, enemies, props…) to a level as one undoable change — sugar over `game_entity_batch`; refused unless its Settings switch is on.',
    input: GameEntityAddInputSchema,
    output: GameEntityWriteOutputSchema,
    readOnly: false,
  },
  game_entity_update: {
    id: 'game_entity_update',
    title: 'Update level objects',
    description:
      'Moves or changes existing level objects by id as one undoable change — sugar over `game_entity_batch`; refused unless its Settings switch is on.',
    input: GameEntityUpdateInputSchema,
    output: GameEntityWriteOutputSchema,
    readOnly: false,
  },
  game_entity_delete: {
    id: 'game_entity_delete',
    title: 'Delete level objects',
    description:
      'Removes level objects by id as one undoable change — sugar over `game_entity_batch`; refused unless its Settings switch is on.',
    input: GameEntityDeleteInputSchema,
    output: GameEntityWriteOutputSchema,
    readOnly: false,
  },
  game_level_select: {
    id: 'game_level_select',
    title: 'Select level objects in the editor',
    description:
      'Selects objects by id in the open Level editor and frames them, so the user sees what you mean — use after `game_level_query`; refused unless its Settings switch is on.',
    input: GameLevelSelectInputSchema,
    output: GameLevelSelectOutputSchema,
    readOnly: false,
  },
  game_level_frame: {
    id: 'game_level_frame',
    title: 'Frame the level editor camera',
    description:
      'Moves the open Level editor camera to objects by id, a map region or the whole level, changing no data — pair with `game_level_select`; refused unless its Settings switch is on.',
    input: GameLevelFrameInputSchema,
    output: GameLevelFrameOutputSchema,
    readOnly: false,
  },
  game_level_view: {
    id: 'game_level_view',
    title: 'See the open level as an image',
    description:
      'Returns a PNG of the open Level editor from a camera, a preset (`top`, `iso`, `selection`) or the plan — use after `game_entity_batch` to check what you built.',
    input: GameLevelViewInputSchema,
    output: GameContentOutputSchema,
    readOnly: true,
  },
  game_play_from: {
    id: 'game_play_from',
    title: 'Play a level from a point',
    description:
      'Runs the game on a scene starting at a point or an object, using the open editor\'s unsaved level when there is one — use `game_entities` and `game_screenshot` after it; refused unless its Settings switch is on.',
    input: GamePlayFromInputSchema,
    output: GamePlayFromOutputSchema,
    readOnly: false,
  },
  game_entities: {
    id: 'game_entities',
    title: 'List the running game\'s live objects',
    description: 'Lists where every object of the running game is now, with its state — use after `game_input` to see what moved.',
    input: GameEntitiesInputSchema,
    output: GameEntitiesOutputSchema,
    readOnly: true,
  },
  game_debug_overlay: {
    id: 'game_debug_overlay',
    title: 'Draw colliders, triggers and the nav mesh',
    description:
      'Switches the running game\'s debug overlays (colliders, triggers, nav mesh) on or off — follow with `game_screenshot`; refused unless its Settings switch is on.',
    input: GameDebugOverlayInputSchema,
    output: GameDebugOverlayOutputSchema,
    readOnly: false,
  },
  game_goto: {
    id: 'game_goto',
    title: 'Jump a game to a scene',
    description:
      'Jumps the running game to a scene, reloading or arming the next run when it cannot — use after `game_level_set` to see the level; refused unless its Settings switch is on.',
    input: GameGotoInputSchema,
    output: GameGotoOutputSchema,
    readOnly: false,
  },
  game_doctor: {
    id: 'game_doctor',
    title: 'Diagnose a game',
    description:
      'Checks a game against the Midnite game standard, answering each finding with its rule id, level, file and fix id — use instead of guessing why Run or `game_level_list` does not work for a game.',
    input: GameToolTargetSchema,
    output: GameDoctorOutputSchema,
    readOnly: true,
  },
  game_assets_list: {
    id: 'game_assets_list',
    title: 'List a game\'s assets',
    description:
      'Lists the assets imported into a game with each one\'s kind and whether a level can place it — use instead of reading `midnite-game.json` to find a model name for a `prop`.',
    input: GameAssetsListInputSchema,
    output: GameAssetsListOutputSchema,
    readOnly: true,
  },
  game_prefab_list: {
    id: 'game_prefab_list',
    title: 'List a game\'s prefabs',
    description:
      'Lists the prefabs saved in a game (`levels/prefabs`) with their dimension and object count — use before a `place-prefab` operation in `game_entity_batch` or a `prefab` source in `game_level_scatter`.',
    input: GameToolTargetSchema,
    output: GamePrefabListOutputSchema,
    readOnly: true,
  },
  game_prefab_save: {
    id: 'game_prefab_save',
    title: 'Save a prefab',
    description:
      'Saves a group of objects as a reusable prefab file in a game, one commit — use for a group you place more than once, then `place-prefab` it; refused unless its Settings switch is on.',
    input: GamePrefabSaveInputSchema,
    output: GamePrefabSaveOutputSchema,
    readOnly: false,
  },
  game_level_scatter: {
    id: 'game_level_scatter',
    title: 'Scatter objects over an area',
    description:
      'Scatters models, prefabs or object types over a circle or rectangle as one undoable change (500 objects max; `capped` flags a cut) — `seed` repeats a result; refused unless its Settings switch is on.',
    input: GameLevelScatterInputSchema,
    output: GameLevelScatterOutputSchema,
    readOnly: false,
  },
  game_terrain_height: {
    id: 'game_terrain_height',
    title: 'Read terrain heights',
    description:
      'Returns terrain heights (and optionally normals) in metres at up to 1,000 x/z points of a 3D level — use to place objects on the ground with `game_entity_add`.',
    input: GameTerrainHeightInputSchema,
    output: GameTerrainHeightOutputSchema,
    readOnly: true,
  },
  game_level_history: {
    id: 'game_level_history',
    title: 'List a level\'s history',
    description:
      'Lists the commits that changed a scene\'s level file, newest first, with a `before` cursor — use to find a `sha` for `game_level_diff`.',
    input: GameLevelHistoryInputSchema,
    output: GameLevelHistoryOutputSchema,
    readOnly: true,
  },
  game_level_diff: {
    id: 'game_level_diff',
    title: 'Diff a level',
    description:
      'Diffs a level between two versions (objects, tiles, layers, links); `from: \'saved\'` with the editor open compares the file against the unsaved edits — use instead of two `game_level_get` calls.',
    input: GameLevelDiffInputSchema,
    output: GameLevelDiffOutputSchema,
    readOnly: true,
  },
  game_level_pins: {
    id: 'game_level_pins',
    title: 'Read or write comment pins',
    description:
      'Lists a scene\'s comment pins, or writes them with `add`, `resolve`, `unresolve` or `remove` as one commit — reading works with the edit switch off, writing is refused unless it is on.',
    input: GameLevelPinsInputSchema,
    output: GameLevelPinsOutputSchema,
    readOnly: false,
  },
  game_tiles_paint: {
    id: 'game_tiles_paint',
    title: 'Paint tiles',
    description:
      'Sets tile cells on a tile layer (10,000 max) with tileset-local ids (`null` erases) as one undoable change; a cell outside the level fails the call — refused unless its Settings switch is on.',
    input: GameTilesPaintInputSchema,
    output: GameTilesWriteOutputSchema,
    readOnly: false,
  },
  game_tiles_fill: {
    id: 'game_tiles_fill',
    title: 'Flood-fill tiles',
    description:
      'Fills a tile layer from a cell with one tile, `contiguous` (4-connected) or `global` (every matching cell), as one undoable change — refused unless its Settings switch is on.',
    input: GameTilesFillInputSchema,
    output: GameTilesWriteOutputSchema,
    readOnly: false,
  },
  game_tiles_autotile: {
    id: 'game_tiles_autotile',
    title: 'Paint terrain with a wangset',
    description:
      'Paints a wangset colour over `cells` or a `rect` and re-resolves the neighbours, exactly as the terrain brush does — use when the tileset has a terrain set; refused unless its Settings switch is on.',
    input: GameTilesAutotileInputSchema,
    output: GameTilesWriteOutputSchema,
    readOnly: false,
  },
  game_level_environment: {
    id: 'game_level_environment',
    title: 'Read or set the level environment',
    description:
      'Reads a scene\'s weather, clock, sky, sun, fog and post look, or sets them with `set` (`null` clears one) as one undoable change — reading works with the edit switch off, setting is refused unless it is on.',
    input: GameLevelEnvironmentInputSchema,
    output: GameLevelEnvironmentOutputSchema,
    readOnly: false,
  },
  game_entity_types: {
    id: 'game_entity_types',
    title: 'List entity types',
    description:
      'Lists a game\'s typed entity schemas, each with `source` default or manifest, so objects get the right fields — reads with the edit switch off.',
    input: GameEntityTypesInputSchema,
    output: GameEntityTypesOutputSchema,
    readOnly: true,
  },
  game_entity_types_set: {
    id: 'game_entity_types_set',
    title: 'Set entity types',
    description:
      'Adds, replaces or removes (`remove`) the game\'s own entity types by `type` in one atomic manifest write — refused unless the edit switch is on.',
    input: GameEntityTypesSetInputSchema,
    output: GameEntityTypesSetOutputSchema,
    readOnly: false,
  },
  game_doctor_fix: {
    id: 'game_doctor_fix',
    title: 'Apply a game doctor fix',
    description:
      'Applies the fix a `game_doctor` finding named by its fixId, as one commit on midnite-game.json (or a kit-upgrade branch), refusing while that file is uncommitted',
    input: GameDoctorFixInputSchema,
    output: GameDoctorFixOutputSchema,
    readOnly: false,
  },
  /*
   * Media ▸ Terrain (Phase 105 Theme J) — shape a terrain iteratively: pick a height source, build,
   * look at the pictures, adjust, export. The read tools and the preview render work whenever the
   * server is on; everything that changes a terrain, runs a build or writes an export is gated by
   * `Settings ▸ MCP ▸ Let agents edit terrains` (`allowTerrains`), off by default. A terrain is
   * addressed by `repoPath` + `project` + `terrain` (`terrain_list` returns them). Schemas:
   * `media-terrain-mcp.ts`.
   */
  terrain_list: {
    id: 'terrain_list',
    title: 'List terrains',
    description:
      'Lists the Terrain projects and the terrains in them with whether each is built — use instead of `ls .midnite/media/terrain`; the `terrain` name it returns is what every other terrain tool takes.',
    input: TerrainListInputSchema,
    output: TerrainListResultSchema,
    readOnly: true,
  },
  terrain_open: {
    id: 'terrain_open',
    title: 'Show a terrain in the Terrain tab',
    description:
      'Opens one terrain in the Terrain tab so the user watches builds land live — use after `terrain_list`; refused unless its own Settings switch is on.',
    input: TerrainToolTargetSchema,
    output: TerrainOpenResultSchema,
    readOnly: false,
  },
  terrain_get_spec: {
    id: 'terrain_get_spec',
    title: 'Read a terrain’s spec and the schema',
    description:
      'Returns a terrain’s spec with its JSON schema and limits — use instead of reading `terrain.json`; call it first to learn the fields and which of the three inputs are attached.',
    input: TerrainToolTargetSchema,
    output: TerrainGetSpecResultSchema,
    readOnly: true,
  },
  terrain_set_spec: {
    id: 'terrain_set_spec',
    title: 'Change a terrain’s spec',
    description:
      'Merges a partial spec (resolution, worldSize, heightRange, noise, foliage, roads, …) over the stored one — use instead of editing `terrain.json`; invalid fields come back as errors, nothing changes.',
    input: TerrainSetSpecInputSchema,
    output: TerrainEditResultSchema,
    readOnly: false,
  },
  terrain_set_input: {
    id: 'terrain_set_input',
    title: 'Attach or remove a terrain input image',
    description:
      'Attaches a heightmap, satellite or roads image from a repo path, or paints the heightmap from a prompt — use instead of copying a file into the terrain’s `inputs` folder; paths outside the repo are refused.',
    input: TerrainSetInputInputSchema,
    output: TerrainMcpSetInputResultSchema,
    readOnly: false,
  },
  terrain_build: {
    id: 'terrain_build',
    title: 'Build a terrain',
    description:
      'Builds the heightfield, satellite maps, roads, foliage and buildings from the spec — use instead of a `node` generator script; with no heightmap and no noise it asks you to choose, never guessing.',
    input: TerrainToolTargetSchema,
    output: TerrainMcpBuildResultSchema,
    readOnly: false,
  },
  terrain_render_preview: {
    id: 'terrain_render_preview',
    title: 'Render the terrain from named views',
    description:
      'Renders a built terrain to PNG images from top, oblique, horizon, landcover and roads views — use instead of judging `terrain_get_stats` numbers; returns image content, at most 768 px each.',
    input: TerrainRenderPreviewInputSchema,
    output: z.object({ _content: z.array(z.unknown()) }),
    readOnly: true,
  },
  terrain_get_stats: {
    id: 'terrain_get_stats',
    title: 'Read a terrain’s build statistics',
    description:
      'Returns the last build’s heights, land-cover percentages, road count and length and building count — use instead of parsing `terrain.json`; answers built false when there is no build.',
    input: TerrainToolTargetSchema,
    output: TerrainGetStatsResultSchema,
    readOnly: true,
  },
  terrain_export: {
    id: 'terrain_export',
    title: 'Export a terrain',
    description:
      'Writes the terrain pack folder (manifest, heightfield, chunk glbs, maps) or one glb inside the repo — use instead of copying files out of `build`; an existing pack is never overwritten.',
    input: TerrainExportInputSchema,
    output: TerrainExportOutputSchema,
    readOnly: false,
  },
  /*
   * Media ▸ Sprites (Phase 106 Theme K) — 2D game assets: choose a method, generate as an asynchronous
   * job, poll it, read the badges, re-roll, preview the motion, export. Reads and previews work whenever
   * the server is on; everything that changes an asset, starts or stops a job or writes an export is
   * gated by `Settings ▸ MCP ▸ Let agents edit sprites and maps` (`allowSprites`), off by default. An
   * asset is addressed by `repoPath` + `group` + `asset` (`sprite_list` returns them). Schemas:
   * `media-sprite-mcp.ts`.
   */
  sprite_list: {
    id: 'sprite_list',
    title: 'List sprite assets',
    description:
      'Lists the sprite assets in the five groups (characters, objects, tilesets, backgrounds, maps) with kind and whether built — use instead of `ls .midnite/media/sprite`; the asset names it returns go to every sprite tool.',
    input: SpriteListInputSchema,
    output: SpriteListResultSchema,
    readOnly: true,
  },
  sprite_open: {
    id: 'sprite_open',
    title: 'Show an asset in the Sprites tab',
    description:
      'Opens one sprite asset in the Sprites tab so the user watches jobs land live — use after `sprite_list`; refused unless its own Settings switch is on.',
    input: SpriteToolTargetSchema,
    output: SpriteOpenResultSchema,
    readOnly: false,
  },
  sprite_get_spec: {
    id: 'sprite_get_spec',
    title: 'Read an asset’s spec and the schema',
    description:
      'Returns a sprite asset’s spec with the JSON schema of every kind — use instead of reading `sprite.json`; call it first to learn the fields, limits and what to do next.',
    input: SpriteToolTargetSchema,
    output: SpriteGetSpecResultSchema,
    readOnly: true,
  },
  sprite_set_spec: {
    id: 'sprite_set_spec',
    title: 'Change an asset’s spec',
    description:
      'Merges a partial spec (clips, frameSize, directions, terrains, layers, …) over the stored one — use instead of editing `sprite.json`; invalid fields come back as errors and nothing changes.',
    input: SpriteSetSpecInputSchema,
    output: SpriteEditResultSchema,
    readOnly: false,
  },
  sprite_recommend_method: {
    id: 'sprite_recommend_method',
    title: 'Recommend a sheet method',
    description:
      'Answers which of hand-drawn, rendered-from-3D or one-shot suits a sheet and why — use instead of guessing in `sprite.json`; call it before `sprite_generate`, for a stored asset or a draft spec.',
    input: SpriteRecommendInputSchema,
    output: SpriteRecommendResultSchema,
    readOnly: true,
  },
  sprite_generate: {
    id: 'sprite_generate',
    title: 'Generate a sprite sheet',
    description:
      'Starts a job that draws a sheet’s frames (all clips or named ones), creating the asset from a spec if given — use instead of an image script; returns a jobId at once, poll `sprite_job_status`.',
    input: SpriteGenerateInputSchema,
    output: SpriteJobStartedSchema,
    readOnly: false,
  },
  sprite_regenerate_frames: {
    id: 'sprite_regenerate_frames',
    title: 'Re-roll frames',
    description:
      'Starts a job that redraws only the named frames, such as the badged ones `sprite_get_report` lists — use instead of regenerating the whole sheet; returns a jobId at once.',
    input: SpriteRegenerateFramesInputSchema,
    output: SpriteJobStartedSchema,
    readOnly: false,
  },
  sprite_patch_frames: {
    id: 'sprite_patch_frames',
    title: 'Edit frames',
    description:
      'Reorders, deletes, restores or flips frames and nudges their anchor — use instead of moving PNGs in `frames/`; a reroll op starts a job and returns its jobId.',
    input: SpritePatchFramesInputSchema,
    output: SpritePatchFramesOutputSchema,
    readOnly: false,
  },
  sprite_render_preview: {
    id: 'sprite_render_preview',
    title: 'Render a contact sheet and an animation',
    description:
      'Renders one contact sheet PNG per clip (or the tileset, layers, props or map) and with `animate` one APNG of a clip — use instead of opening `frames/` to judge motion; returns image content.',
    input: SpriteRenderPreviewInputSchema,
    output: z.object({ _content: z.array(z.unknown()) }),
    readOnly: true,
  },
  sprite_get_report: {
    id: 'sprite_get_report',
    title: 'Read the validation badges',
    description:
      'Lists the frames the pipeline badged (empty, clipped, height, drift, inconsistent, unchecked, grid) with the rule each broke — use instead of reading `frames/frames.json`; re-roll them next.',
    input: SpriteToolTargetSchema,
    output: SpriteGetReportResultSchema,
    readOnly: true,
  },
  sprite_job_status: {
    id: 'sprite_job_status',
    title: 'Poll a generation job',
    description:
      'Reports a sprite job’s state (running, done, failed, cancelled), progress and message — use instead of `sleep` and listing files; poll about every 10 s until it is no longer running.',
    input: SpriteJobInputSchema,
    output: SpriteJobStatusOutputSchema,
    readOnly: true,
  },
  sprite_cancel: {
    id: 'sprite_cancel',
    title: 'Cancel a generation job',
    description:
      'Cancels a running sprite job, keeping every frame already written — use instead of quitting the app or `kill`; refused unless its Settings switch is on.',
    input: SpriteJobInputSchema,
    output: SpriteCancelOutputSchema,
    readOnly: false,
  },
  tileset_generate: {
    id: 'tileset_generate',
    title: 'Generate a tileset',
    description:
      'Starts a job that draws seamless terrain bases and composites every autotile transition into `tileset.png` and `tileset.tsj`, creating it from a spec if given — use instead of a tiling script; returns a jobId.',
    input: SpriteToolTargetOrSpecSchema,
    output: SpriteJobStartedSchema,
    readOnly: false,
  },
  background_generate: {
    id: 'background_generate',
    title: 'Generate a parallax background',
    description:
      'Starts a job that draws each parallax layer, cuts it out and makes it wrap, writing `background.json`, creating it from a spec if given — use instead of an image script; returns a jobId.',
    input: SpriteToolTargetOrSpecSchema,
    output: SpriteJobStartedSchema,
    readOnly: false,
  },
  map_generate: {
    id: 'map_generate',
    title: 'Generate a map',
    description:
      'Starts a job where the layout engine lays out regions, rooms and paths and autotiles them into `map.tmj`, creating the map from a spec if given — use instead of hand-writing Tiled JSON; returns a jobId.',
    input: MapGenerateInputSchema,
    output: SpriteJobStartedSchema,
    readOnly: false,
  },
  map_get: {
    id: 'map_get',
    title: 'Read a map',
    description:
      'Returns a map’s layout spec, its tileset’s terrains and each layer’s size — use instead of parsing `map.tmj`; tile arrays are never included.',
    input: SpriteToolTargetSchema,
    output: MapGetResultSchema,
    readOnly: true,
  },
  map_patch: {
    id: 'map_patch',
    title: 'Edit a map',
    description:
      'Paints ground cells, adds or moves spawns, exits and points, or refills, then re-autotiles `map.tmj` — use instead of editing the `.tmj`; invalid edits come back as errors and nothing changes.',
    input: MapPatchInputSchema,
    output: MapPatchResultSchema,
    readOnly: false,
  },
  sprite_export: {
    id: 'sprite_export',
    title: 'Export an asset',
    description:
      'Writes the asset’s pack (atlas.json and anims.json, a .tsj, background.json or a .tmj with its images) inside the repo — use instead of copying files out of `export`; an existing pack is never overwritten.',
    input: SpriteExportInputSchema,
    output: SpriteExportOutputSchema,
    readOnly: false,
  },
  /*
   * Media ▸ Maps (Phase 108 Theme I). `map_list` and `map_measure` answer whenever the server is on;
   * `map_goto` (moves the user's view) and `map_capture_terrain` (writes files, creates a terrain) are
   * gated by `Settings ▸ MCP ▸ Let agents capture maps` (`allowMaps`), off by default. Schemas:
   * `media-map-mcp.ts`.
   */
  map_list: {
    id: 'map_list',
    title: 'List map projects, captures and layers',
    description:
      'Lists the Maps projects with their terrain captures (centre, side, heights, layers) and GeoJSON layers — use instead of `ls .midnite/media/map`; read-only.',
    input: MapListInputSchema,
    output: MapListResultSchema,
    readOnly: true,
  },
  map_measure: {
    id: 'map_measure',
    title: 'Measure distances on the map',
    description:
      'Measures a path (each leg and the total) or a circle (ring of lon/lat vertices) on the WGS84 ellipsoid — use instead of a hand-rolled `haversine`; read-only.',
    input: MapMeasureInputSchema,
    output: MapMeasureResultSchema,
    readOnly: true,
  },
  map_goto: {
    id: 'map_goto',
    title: 'Fly the Maps tab to a place',
    description:
      'Moves the Maps tab to a place name or lon/lat at a zoom — use instead of telling the user to search; refused unless `Let agents capture maps` is on.',
    input: MapGotoInputSchema,
    output: MapGotoResultSchema,
    readOnly: false,
  },
  map_capture_terrain: {
    id: 'map_capture_terrain',
    title: 'Capture a map square for Terrain',
    description:
      'Captures a square of the real world (heightmap, satellite, roads, buildings) into a Terrain — use instead of hand-fetching tiles; then `terrain_build`; refused unless `Let agents capture maps` is on.',
    input: MapCaptureTerrainInputSchema,
    output: MapCaptureTerrainResultSchema,
    readOnly: false,
  },
  /*
   * Media ▸ Audio ▸ Editor (Phase 101 Theme H). The read tools answer whenever the server is on; every
   * tool that changes a song, opens it or writes it is gated by `Settings ▸ MCP ▸ Let agents edit music`
   * (`allowMusic`), off by default. Schemas: `media-music-mcp.ts`.
   */
  music_list: {
    id: 'music_list',
    title: 'List songs',
    description:
      'Lists the songs in each Audio project, with whether the editor’s sidecar exists — use instead of `ls .midnite/media/audio`; read-only.',
    input: MusicToolListInputSchema,
    output: MusicToolListResultSchema,
    readOnly: true,
  },
  music_open: {
    id: 'music_open',
    title: 'Open a song in the editor',
    description:
      'Loads a song into the editor and brings the Editor tab up — use instead of telling the user to open it; refused unless `Let agents edit music` is on.',
    input: MusicOpenInputSchema,
    output: MusicOpenResultSchema,
    readOnly: false,
  },
  music_get_info: {
    id: 'music_get_info',
    title: 'Read a song’s header',
    description:
      'Returns a song’s tempo map, time signatures, track and note counts and length in bars — use instead of parsing the `.mid` with a script; read-only.',
    input: MusicGetInfoInputSchema,
    output: MusicInfoResultSchema,
    readOnly: true,
  },
  music_set_tempo: {
    id: 'music_set_tempo',
    title: 'Set the tempo',
    description:
      'Sets the tempo at a tick, replacing the event there or adding a tempo change — use instead of editing the `.mid` header; refused unless `Let agents edit music` is on.',
    input: MusicSetTempoInputSchema,
    output: MusicEditResultSchema,
    readOnly: false,
  },
  music_get_tracks: {
    id: 'music_get_tracks',
    title: 'List a song’s tracks',
    description:
      'Lists a song’s tracks with instrument, channel, colour and counts — use instead of decoding the `.mid` yourself; read-only.',
    input: MusicGetTracksInputSchema,
    output: MusicGetTracksResultSchema,
    readOnly: true,
  },
  music_get_track: {
    id: 'music_get_track',
    title: 'Read one track',
    description:
      'Returns one track’s instrument, counts, pitch range and tick span by id or index — use instead of scanning every note with `music_get_notes`; read-only.',
    input: MusicGetTrackInputSchema,
    output: MusicGetTrackResultSchema,
    readOnly: true,
  },
  music_get_notes: {
    id: 'music_get_notes',
    title: 'Read a track’s notes',
    description:
      'Returns a track’s notes in a tick range, in ticks at 480 per quarter note — use instead of dumping the `.song.json`; at most 5000 per call, read-only.',
    input: MusicGetNotesInputSchema,
    output: MusicGetNotesResultSchema,
    readOnly: true,
  },
  music_add_notes: {
    id: 'music_add_notes',
    title: 'Add notes to a track',
    description:
      'Adds notes (pitch, startTick, durationTicks, velocity) to a track as one undoable step — use instead of rewriting the `.mid`; invalid notes come back as errors; refused unless `Let agents edit music` is on.',
    input: MusicAddNotesInputSchema,
    output: MusicEditResultSchema,
    readOnly: false,
  },
  music_remove_notes: {
    id: 'music_remove_notes',
    title: 'Remove notes from a track',
    description:
      'Removes the notes of a track that start in a tick range, optionally only certain pitches — use instead of regenerating the track; refused unless `Let agents edit music` is on.',
    input: MusicRemoveNotesInputSchema,
    output: MusicEditResultSchema,
    readOnly: false,
  },
  music_add_cc: {
    id: 'music_add_cc',
    title: 'Add controller changes',
    description:
      'Adds control-change events (volume, pan, modulation, sustain) to a track — use instead of hand-writing CC bytes; refused unless `Let agents edit music` is on.',
    input: MusicAddCcInputSchema,
    output: MusicEditResultSchema,
    readOnly: false,
  },
  music_add_pitchbends: {
    id: 'music_add_pitchbends',
    title: 'Add pitch bends',
    description:
      'Adds 14-bit pitch-bend events to a track — use instead of hand-writing bend bytes; refused unless `Let agents edit music` is on.',
    input: MusicAddPitchbendsInputSchema,
    output: MusicEditResultSchema,
    readOnly: false,
  },
  music_add_track: {
    id: 'music_add_track',
    title: 'Add a track',
    description:
      'Adds an empty track with a General MIDI program, channel and colour — use instead of editing the `.mid` chunks; refused unless `Let agents edit music` is on.',
    input: MusicAddTrackInputSchema,
    output: MusicEditResultSchema,
    readOnly: false,
  },
  music_save: {
    id: 'music_save',
    title: 'Save the song',
    description:
      'Writes the working copy to `<name>.mid` and `<name>.song.json` — use instead of writing the files yourself; refused unless `Let agents edit music` is on.',
    input: MusicSaveInputSchema,
    output: MusicSaveResultSchema,
    readOnly: false,
  },
  music_render_preview: {
    id: 'music_render_preview',
    title: 'Render a piano-roll preview',
    description:
      'Renders a bar range as a piano-roll PNG, all tracks colour-coded — use instead of judging `music_get_notes` numbers; returns image content, read-only.',
    input: MusicRenderPreviewInputSchema,
    output: MusicRenderPreviewResultSchema,
    readOnly: true,
  },
  /*
   * Media ▸ SFX (Stable Audio Open Small): sound effects for a game or a video, made locally. The status
   * answers whenever the server is on; a generation writes files, so it sits behind Audio's switch
   * (`Settings ▸ MCP ▸ Let agents edit music`). Neither can install the model or accept its licence — a
   * not-ready model answers a hint telling the agent to ask the user. Schemas: `media-sfx-mcp.ts`.
   */
  sfx_status: {
    id: 'sfx_status',
    title: 'Sound-effect engine status',
    description:
      'Reports whether local Stable Audio Open Small is installed and how an `sfx_generate` run is going — call it before generating, and poll a run until it lists its `.wav` files.',
    input: SfxMcpStatusInputSchema,
    output: SfxMcpStatusResultSchema,
    readOnly: true,
  },
  sfx_generate: {
    id: 'sfx_generate',
    title: 'Generate sound effects',
    description:
      'Starts a local run that turns a text prompt into sound-effect takes in Media ▸ SFX — use instead of a synth script or a download; returns a generationId at once, poll `sfx_status`.',
    input: SfxMcpGenerateInputSchema,
    output: SfxMcpGenerateResultSchema,
    readOnly: false,
  },
  /*
   * The companion's own settings (Phase 109 Theme D), so an agent can change
   * the companion for the user. One switch gates all three, reads included —
   * `Settings ▸ MCP ▸ Let agents change companion settings`
   * (`allowCompanionSettings`), off by default (Decision 13). A confirm-tier
   * `companion_settings_set` waits for the user's answer in the app
   * (Decision 3). Schemas and the full flow: `companion-mcp.ts`.
   */
  companion_settings_get: {
    id: 'companion_settings_get',
    title: 'Read the companion settings',
    description:
      'Reads every companion setting with its value, tier and allowed values — call before `companion_settings_set` instead of guessing a key; refused unless its Settings switch is on.',
    input: z.object({}),
    output: CompanionSettingsGetOutputSchema,
    readOnly: true,
  },
  companion_settings_set: {
    id: 'companion_settings_set',
    title: 'Change a companion setting',
    description:
      'Changes one companion setting by key, waiting up to 30 s for the user to answer in the app when the key needs a yes — call `companion_settings_get` first to see what is settable.',
    input: CompanionSettingsSetInputSchema,
    output: CompanionSettingsSetOutputSchema,
    readOnly: false,
  },
  companion_voices_list: {
    id: 'companion_voices_list',
    title: 'List the companion voices',
    description:
      'Lists the companion’s local Kokoro voices and the system voices with their ids — call before `companion_settings_set` to pick a voice by id; read-only.',
    input: z.object({}),
    output: CompanionVoicesListOutputSchema,
    readOnly: true,
  },
  /*
   * Persona profiles (Phase 109 Theme G) — named bundles of voice,
   * personality and what it calls you, never names. Behind the same
   * `allowCompanionSettings` switch as the three above. A delete, and a save
   * over an existing name, wait for the user's yes in the app like a
   * confirm-tier `companion_settings_set`.
   */
  companion_profile_list: {
    id: 'companion_profile_list',
    title: 'List the companion profiles',
    description:
      'Lists the saved companion persona profiles with which is active and whether it was edited since — call before `companion_profile_switch` instead of guessing a name; read-only.',
    input: z.object({}),
    output: CompanionProfileListOutputSchema,
    readOnly: true,
  },
  companion_profile_save: {
    id: 'companion_profile_save',
    title: 'Save a companion profile',
    description:
      'Saves the companion’s current voice, personality and honorifics as a named profile, waiting up to 30 s for a yes when the name exists — see `companion_profile_list` for names.',
    input: CompanionProfileNameInputSchema,
    output: CompanionProfileOpOutputSchema,
    readOnly: false,
  },
  companion_profile_switch: {
    id: 'companion_profile_switch',
    title: 'Switch the companion profile',
    description:
      'Switches the companion to a saved profile by name, applying its voice, personality and honorifics as one undoable change — call `companion_profile_list` first.',
    input: CompanionProfileNameInputSchema,
    output: CompanionProfileOpOutputSchema,
    readOnly: false,
  },
  companion_profile_delete: {
    id: 'companion_profile_delete',
    title: 'Delete a companion profile',
    description:
      'Deletes a saved companion profile by name, waiting up to 30 s for the user’s yes in the app — call `companion_profile_list` first to see the names.',
    input: CompanionProfileNameInputSchema,
    output: CompanionProfileOpOutputSchema,
    readOnly: false,
  },
  /*
   * The active agent and model (Phase 111 Theme E) — the same choice the
   * title bar's picker and the companion's `switchAgent` intent write. Behind
   * the same `allowCompanionSettings` switch as the rest of the family, reads
   * included. Writes go through the renderer's `setPrimaryAgentAndModel`.
   */
  companion_agent_get: {
    id: 'companion_agent_get',
    title: 'Read the primary agent and model',
    description:
      'Reads the primary agent, its model, every agent with its install state and the custom agents (and which one the companion uses) — call before `companion_agent_set` instead of guessing; read-only.',
    input: z.object({}),
    output: CompanionAgentGetOutputSchema,
    readOnly: true,
  },
  companion_agent_set: {
    id: 'companion_agent_set',
    title: 'Switch the primary agent or model',
    description:
      'Switches the primary agent (and optionally its model) by name or id, or makes a custom agent the companion’s — refused for an unknown or uninstalled agent or unknown model; see `companion_models_list`.',
    input: CompanionAgentSetInputSchema,
    output: CompanionAgentSetOutputSchema,
    readOnly: false,
  },
  companion_models_list: {
    id: 'companion_models_list',
    title: 'List the models for an agent',
    description:
      'Lists the models an agent can use, including the models Ollama has pulled when its daemon is running — call before `companion_agent_set` to pick a model id; defaults to the primary agent.',
    input: CompanionModelsListInputSchema,
    output: CompanionModelsListOutputSchema,
    readOnly: true,
  },
  /*
   * Every app setting in the registry (Phase 114 Theme E), behind its own switch, reads included —
   * `Settings ▸ MCP ▸ Let agents change app settings` (`allowSettings`), off by default and independent
   * of `allowCompanionSettings`. A confirm-tier change waits for the user's answer in the app; a
   * never-tier key is refused. Schemas and the full flow: `settings-mcp.ts`.
   */
  settings_list: {
    id: 'settings_list',
    title: 'List the app settings',
    description:
      'Lists every app setting with its page, tier, allowed values, whether it is settable and its value — call before `settings_set` instead of guessing a key; refused unless its Settings switch is on.',
    input: SettingsListInputSchema,
    output: SettingsListOutputSchema,
    readOnly: true,
  },
  settings_get: {
    id: 'settings_get',
    title: 'Read one app setting',
    description:
      'Reads one app setting by key with its help text, tier, allowed values, default and value — use after `settings_list` instead of reading the app’s storage; refused unless its Settings switch is on.',
    input: SettingsGetInputSchema,
    output: SettingsGetOutputSchema,
    readOnly: true,
  },
  settings_set: {
    id: 'settings_set',
    title: 'Change an app setting',
    description:
      'Changes one app setting by key, showing the control and waiting up to 30 s for the user’s yes when the key needs one — call `settings_list` first to see what is settable.',
    input: SettingsSetInputSchema,
    output: SettingsSetOutputSchema,
    readOnly: false,
  },
  settings_reset: {
    id: 'settings_reset',
    title: 'Reset an app setting',
    description:
      'Puts one app setting back to its default by key, asking the user first when the key needs a yes — see `settings_get` for the default it restores.',
    input: SettingsResetInputSchema,
    output: SettingsSetOutputSchema,
    readOnly: false,
  },
  /*
   * Midnite Startup (Phase 153 Theme C). Served from Startup's own socket, so they are listed only while
   * Startup runs and only after Startup ▸ Settings ▸ Agents says yes (reads first, then changes). The three
   * writes change a milestone, a fleet projection or the plan's lines — never an invoice or the ledger.
   * Schemas: `startup-mcp.ts`.
   */
  startup_summary: {
    id: 'startup_summary',
    title: 'Summarise the company and its runway',
    description:
      'Summarises the company, cash, burn, runway months, default-alive flag and record counts from Midnite Startup — use instead of reading `startup.json` by hand; read-only.',
    input: StartupSummaryInputSchema,
    output: StartupSummaryResultSchema,
    readOnly: true,
  },
  startup_runway: {
    id: 'startup_runway',
    title: 'Project the runway',
    description:
      'Projects cash month by month for a scenario over 12, 24 or 36 months — use instead of a hand-built `spreadsheet` of burn; money comes as minor units, currency and text; read-only.',
    input: StartupRunwayInputSchema,
    output: StartupRunwayResultSchema,
    readOnly: true,
  },
  startup_milestones: {
    id: 'startup_milestones',
    title: 'List roadmap milestones',
    description:
      'Lists the roadmap milestones with their status, due date and dependencies, optionally by status — use instead of reading `ROADMAP.md`; read-only.',
    input: StartupMilestonesInputSchema,
    output: StartupMilestonesResultSchema,
    readOnly: true,
  },
  startup_projections: {
    id: 'startup_projections',
    title: 'List fleet projections',
    description:
      'Lists the fleet projections with their month-0 capex, running cost, revenue, margin and payback — use instead of recomputing a `fleet` model by hand; read-only.',
    input: StartupProjectionsInputSchema,
    output: StartupProjectionsResultSchema,
    readOnly: true,
  },
  startup_projection: {
    id: 'startup_projection',
    title: 'Get one fleet projection',
    description:
      'Gets one fleet projection with its nodes, globals and full month-by-month result — use after `startup_projections` to read a single model; read-only.',
    input: StartupProjectionInputSchema,
    output: StartupProjectionResultSchema,
    readOnly: true,
  },
  startup_upsert_milestone: {
    id: 'startup_upsert_milestone',
    title: 'Create or update a milestone',
    description:
      'Creates or updates a roadmap milestone by id, refusing a dependency loop — use instead of editing `ROADMAP.md`; refused unless Startup ▸ Settings ▸ Agents allows changes.',
    input: StartupUpsertMilestoneInputSchema,
    output: StartupWriteResultSchema,
    readOnly: false,
  },
  startup_upsert_projection: {
    id: 'startup_upsert_projection',
    title: 'Create or update a fleet projection',
    description:
      'Creates or updates a fleet projection by id, nodes and globals included — use after `startup_projection` to change a model; refused unless Startup ▸ Settings ▸ Agents allows changes.',
    input: StartupUpsertProjectionInputSchema,
    output: StartupWriteResultSchema,
    readOnly: false,
  },
  startup_send_projection_to_runway: {
    id: 'startup_send_projection_to_runway',
    title: 'Send a projection to the runway',
    description:
      'Sends a fleet projection to the runway plan from a start month as plan lines — use after `startup_projection`; refused unless Startup ▸ Settings ▸ Agents allows changes.',
    input: StartupSendProjectionInputSchema,
    output: StartupWriteResultSchema,
    readOnly: false,
  },
} satisfies Record<string, McpToolEntry>;

/**
 * The exact refusal `ui.navigate`/`ui.command` answer with while
 * `McpSettings.allowUi` is off — named so main (`ui-requests.ts`'s tool
 * handlers) and the Settings ▸ MCP page's own card quote the identical
 * sentence rather than two copies that can drift.
 */
export const UI_TOOLS_OFF_MESSAGE = 'UI tools are off — Settings ▸ MCP ▸ Let agents steer the UI';

/** The exact refusal `workflow_gate_decide` answers with while `McpSettings.allowGateDecide` is off. */
export const GATE_DECIDE_OFF_MESSAGE =
  'Gate decide is off — Settings ▸ MCP ▸ Let agents decide workflow gates';

/** Derived, never hand-maintained — exactly `COMMAND_IDS` from `COMMANDS` in `keybindings.ts`. */
export type McpToolId = keyof typeof MCP_TOOLS;
export const MCP_TOOL_IDS = Object.keys(MCP_TOOLS) as McpToolId[];

export const isMcpToolId = (value: string): value is McpToolId =>
  (MCP_TOOL_IDS as readonly string[]).includes(value);

/** The validated input shape for one tool, inferred from its own schema. */
export type McpToolInput<K extends McpToolId> = z.output<(typeof MCP_TOOLS)[K]['input']>;
/** The success-value shape for one tool, inferred from its own schema. */
export type McpToolOutput<K extends McpToolId> = z.output<(typeof MCP_TOOLS)[K]['output']>;

/**
 * The frame protocol. Deliberately shaped like `GitOpResultOf`
 * (`domain/result.ts`) — success payload under `value`, failure carrying a
 * discriminating `kind` — and deliberately *not* `GitOpResult` itself, whose
 * `kind: 'conflict'` arm means nothing for a read-only tool.
 */
export type McpRequest = {
  id: string;
  tool: string;
  input: unknown;
};

export type McpResponse =
  /** `provenance` (Phase 121 Theme A): stamped by the socket server on every result, always `mcp-result`, untrusted. */
  | { id: string; ok: true; value: unknown; provenance?: ContentProvenance }
  | {
      id: string;
      ok: false;
      kind: 'error' | 'not-found' | 'refused';
      message: string;
    };

/**
 * One row of Theme E's bounded audit ring — the last 50 MCP tool calls kept
 * in main's memory (`desktop/src/main/mcp/audit.ts`), gone on quit. No
 * payload bodies and no path deeper than what the caller passed as
 * `repoPath` — a diff hunk or a subpath in a log file would be a leak.
 */
export type McpCallEntry = {
  at: number;
  tool: McpToolId;
  repoPath: string;
  ok: boolean;
  ms: number;
  /** The terminal session that made the call, when it came over a custom agent's private socket (Phase 154). */
  sessionId?: string;
};

export const MCP_PROTOCOL = 1;
/**
 * Sized for what a model should be handed in one call, not for pty output —
 * these deliberately undercut `broker/protocol.ts`'s `MAX_PAYLOAD_LENGTH`
 * (16 MB), which exists for terminal scrollback frames.
 */
export const MCP_MAX_REQUEST_BYTES = 256 * 1024;
export const MCP_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
