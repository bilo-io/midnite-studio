import { z } from 'zod';
import { NOTE_ASSET_ID_RE } from '../note-assets';

import { SecretFindingSchema } from '../scan-secrets';
import { ScienceNotebookIdSchema } from '../science';
import { SCIENCE_TABS } from '../science-tabs';
import { STARTUP_TABS } from '../startup-tabs';
import { VANGUARD_TABS } from '../vanguard';
import { FEATURE_TOGGLE_IDS, type FeatureToggleId } from '../feature-toggles';

import {
  MapCaptureCancelRequestSchema,
  MapCaptureProgressEventSchema,
  MapCaptureRequestSchema,
  MapCaptureResultSchema,
} from '../media-map-capture';
import { MapOpenEventSchema } from '../media-map-mcp';
import { ForgeHostRequestSchema } from '../forge-host';
import {
  APP_ISSUE_URL_MAX,
  APP_ISSUES_URL_PREFIX,
  DEFAULT_ISSUE_APP,
  isAppIssuesUrl,
  ISSUE_APP_PATTERN,
} from '../release';
import {
  CaptureAttachmentResponseSchema,
  CaptureChangedSchema,
  CaptureIdRequestSchema,
  CaptureIdSchema,
  CaptureItemSchema,
  CaptureListResponseSchema,
  CaptureRecordingAbortRequestSchema,
  CaptureRecordingArmRequestSchema,
  CaptureRecordingBeginRequestSchema,
  CaptureRecordingChunkRequestSchema,
  CaptureRecordingFinishRequestSchema,
  CaptureRecordingIdSchema,
  CaptureRegionBeginRequestSchema,
  CaptureRegionCancelRequestSchema,
  CaptureRegionFinishRequestSchema,
  CaptureRegionFrameSchema,
  CaptureRegionPendingResponseSchema,
  CaptureSendToCreatorRequestSchema,
  CaptureSendToCreatorResultSchema,
  CaptureSettingsSetRequestSchema,
  CaptureSourcesRequestSchema,
  CaptureSourcesResponseSchema,
  CaptureStatusSchema,
  CaptureStillRequestSchema,
  CapturePermissionSchema,
  ClipboardEntryRequestSchema,
  ClipboardHistoryResponseSchema,
  CaptureImportRequestSchema,
  CaptureOverlayCancelRequestSchema,
  CaptureOverlayConfirmRequestSchema,
  CaptureOverlayFrameRequestSchema,
  CaptureOverlayFrameSchema,
  CaptureRegionStartResultSchema,
} from '../capture';
import {
  LibraryChangedSchema,
  LibraryClearProgressRequestSchema,
  LibraryFfmpegStatusSchema,
  LibraryItemsRequestSchema,
  LibraryItemsResponseSchema,
  LibraryLanSettingsPatchSchema,
  LibraryLanStartRequestSchema,
  LibraryLanStatusSchema,
  LibraryPlaylistCreateRequestSchema,
  LibraryPlaylistDeleteRequestSchema,
  LibraryPlaylistRenameRequestSchema,
  LibraryPlaylistSchema,
  LibraryPlaylistSetItemsRequestSchema,
  LibraryPlaylistsResponseSchema,
  LibraryProgressRequestSchema,
  LibraryRemoveRootRequestSchema,
  LibraryRootSchema,
  LibraryRootsResponseSchema,
  LibraryScanProgressSchema,
  LibraryScanRequestSchema,
  LibraryScanSummarySchema,
  LibrarySettingsResponseSchema,
  LibrarySettingsSchema,
} from '../media-library';

import { AiPlanBlueprintSchema } from '../ai-plan-blueprint';
import { BrowserAgentSessionStateSchema, BrowserAgentToolCallSchema, BrowserAgentToolResultSchema } from '../browser-agent';
import {
  AccountConnectorIdSchema,
  AccountConnectorInfoSchema,
  AccountEnvironmentSchema,
  AccountIdSchema,
  AccountSnapshotSchema,
  AllocationSliceSchema,
  BrokerAccountSchema,
} from '../finance-accounts';
import {
  ChatAttachmentSchema,
  ChatChangeDecisionSchema,
  ChatChangeSetSchema,
  ChatEventSchema,
  ChatModeSchema,
  ChatSchema,
  ChatSkillSchema,
  ChatSummarySchema,
  DEFAULT_CHAT_MODE,
  ProviderSyncTierSchema,
  UnifiedSessionViewModeSchema,
} from '../chats';
import {
  MarketAssetSchema,
  MarketNewsItemSchema,
  MarketNewsSourceSchema,
  MarketPortfolioSchema,
  MarketQuoteEntrySchema,
  MarketSeriesEntrySchema,
  MarketTimescaleSchema,
} from '../markets';
import { MarketPortfolioOpSchema } from '../markets-portfolio';
import {
  CompanionAgentGetOutputSchema,
  CompanionAgentSetInputSchema,
  CompanionAgentSetOutputSchema,
  CompanionModelsListInputSchema,
  CompanionModelsListOutputSchema,
  CompanionProfileListOutputSchema,
  CompanionProfileNameInputSchema,
  CompanionProfileOpOutputSchema,
  CompanionSettingKeySchema,
  CompanionSettingsSetOutputSchema,
  CompanionSystemVoiceSchema,
} from '../companion-mcp';

import { CompanionPersonaRequestSchema } from '../companion-tune';
import { SettingKeyInputSchema, SettingsListOutputSchema, SettingsMcpEntrySchema, SettingsSetOutputSchema } from '../settings-mcp';

import {
  COMPANION_ASK_KINDS,
  CompanionAboutUserSchema,
  CompanionAskReplySchema,
  CompanionLocalVoiceIdSchema,
  CompanionPersonalitySchema,
  CompanionSnapshotSchema,
  CompanionVocabularySchema,
  SttProviderIdSchema,
} from '../companion';

import {
  ApiCollectionSummarySchema,
  ApiEnvironmentSummarySchema,
  ApiHistoryEntrySchema,
  ApiOpResultOf,
  ApiOpResultSchema,
  ApiRequestDraftSchema,
  ApiResponseSchema,
  ApiRunTargetSchema,
  ApiRunStartOutcomeSchema,
  ScriptRunOutcomeSchema,
  PostmanCollectionSchema,
  PostmanEnvironmentSchema,
  PostmanVariableSchema,
  SaveEnvironmentOutcomeSchema,
  WebAppIdSchema,
  WebAppSignInSchema,
  BlameResultSchema,
  BrowserBoundsSchema,
  BrowserEventSchema,
  BrowserNavErrorSchema,
  BrowserPermissionRecordSchema,
  ClosedSessionSchema,
  CommitSchema,
  ConflictedHunkSchema,
  ConflictHunkSideSchema,
  ConflictRegionSchema,
  ConflictSideSchema,
  InProgressOpSchema,
  ConnectionConfigSchema,
  KnowledgeGraphExistsSchema,
  KnowledgeGraphPayloadSchema,
  KnowledgeLayoutIdSchema,
  KnowledgeNodeDetailFailureSchema,
  KnowledgeNodeDetailSchema,
  KnowledgeResultOf,
  DbOpResultOf,
  DbOpResultSchema,
  DiagnosticsCandidateSchema,
  DiagnosticsCommandSchema,
  DiagnosticsRunSchema,
  DiagnosticsTrustStatusSchema,
  DIFF_DEFAULT_CONTEXT,
  DIFF_FULL_CONTEXT,
  EcosystemSchema,
  FileDiffSchema,
  ForgeCliStatusSchema,
  ForgeIssueCommentsResultSchema,
  ForgeIssueCreateResultSchema,
  ForgeIssueDetailResultSchema,
  ForgeIssuesResultSchema,
  ForgeLinkKindSchema,
  ForgeLinkWriteResultSchema,
  ForgeMergeMethodSchema,
  ForgePullCommentsResultSchema,
  ForgePullDetailResultSchema,
  ForgePullFilesResultSchema,
  ForgePullScopeSchema,
  ForgePullsResultSchema,
  ForgePullThreadsResultSchema,
  ForgeProjectCreateResultSchema,
  ForgeProjectFieldsResultSchema,
  ForgeProjectFieldValueSchema,
  ForgeProjectItemsResultSchema,
  ForgeProjectsResultSchema,
  ForgeProjectWriteResultSchema,
  GrepHitSchema,
  ForgeReviewEventSchema,
  ForgeRunDetailResultSchema,
  ForgeRunLogResultSchema,
  ForgeCommitRunsResultSchema,
  CommitShaSchema,
  COMMIT_RUNS_MAX_SHAS,
  ForgeRunsResultSchema,
  ForgeWorkflowsResultSchema,
  ForgeWriteResultSchema,
  ForgeSubscriptionKindSchema,
  ForgeChangedEventSchema,
  SyncStatusEventSchema,
  SettingsSyncPayloadSchema,
  GitOpResultOf,
  GitOpResultSchema,
  GraphRowSchema,
  METRICS_MAX_INTERVAL_MS,
  METRICS_MIN_INTERVAL_MS,
  MetricSampleSchema,
  NoteSchema,
  GpuStatsSchema,
  OptimizerResultOf,
  OptimizerVoidResultSchema,
  ProcessTableResultSchema,
  ScanResultSchema,
  SystemCacheCatalogueEntrySchema,
  SystemScanResultSchema,
  RefSchema,
  ReflogEntrySchema,
  RemoteSchema,
  ForgeAccountAddResultSchema,
  ForgeAccountSchema,
  ForgeCapabilitySchema,
  ForgeKindSchema,
  ReachableReposResultSchema,
  SupportedForgeKindSchema,
  isValidForgeAccountHost,
  InstallUserSkillsResultSchema,
  RepoSkillListSchema,
  KnownSkillListSchema,
  RebaseSequencePlanSchema,
  RepoDescriptorSchema,
  RepoStatsSchema,
  ScaffoldApplyResultSchema,
  ScaffoldPlanSchema,
  SchemaTreeSchema,
  SETTINGS_PAGE_IDS,
  StashDetailSchema,
  StashDropResultSchema,
  StashEntrySchema,
  StashPartSchema,
  StatsWindowSchema,
  StatusCountsSchema,
  StatusResultSchema,
  TestDiscoverySchema,
  TestRunResultSchema,
  TestTrustStatusSchema,
  TrashSummarySchema,
  VIEW_IDS,
  ResourceKindSchema,
  ResourceRefSchema,
  WatchEventSchema,
  WindowDescriptorSchema,
  WindowRoleSchema,
  WorkspaceDescriptorSchema,
  WorktreeSchema,
} from '../domain';
import { isCommandId } from '../keybindings';
import { GIT_LINK_VIEWS, parseMidniteLink } from '../midnite-link';
import { AgentRunHandoffSchema } from '../agent-run-handoff';
import {
  ClaudeInfoSchema,
  FsEntrySchema,
  FsSearchModeSchema,
  FsVersionSchema,
  FsWriteScopeSchema,
  GrepMatchSchema,
} from '../fs';
import {
  AgentDefinitionSchema,
  AgentProbeStateSchema,
  AgentStatusSchema,
  SessionActivitySchema,
  TerminalSessionKindSchema,
  TerminalSessionSchema,
  agentIdMatchesKind,
} from '../terminal';
import { SuiteAppIdSchema } from '../suite-apps';
import {
  CouncilAgentProfileIdSchema,
  CouncilMemberProviderSchema,
  CouncilMemberSchema,
  CouncilAvailableProviderSchema,
  CouncilGeneratedSchema,
  CouncilRecommendationSchema,
  CouncilSynthesisTypeSchema,
  COUNCIL_PRO_MEMBERS,
  COUNCIL_MIN_MEMBERS,
  COUNCIL_SYNTH_INSTRUCTIONS_MAX,
  CouncilRunSchema,
  CouncilSchema,
} from '../council';
import { LoopModelSchema, LoopRunRecordSchema } from '../loops';
import {
  LoopDriverArmRequestSchema,
  LoopDriverDisarmRequestSchema,
  LoopDriverStateResponseSchema,
  LoopDriverStateSchema,
} from '../loop-driver';
import { RunDetailSchema, RunFootprintSchema, RunsGetRequestSchema, RunsListRequestSchema, RunsListResultSchema } from '../runs';
import { AgentProfileSchema } from '../agent-profiles';
import { OllamaMachineSchema } from '../ollama-fit';
import { OLLAMA_FEATURED_CLI_IDS, OLLAMA_LAUNCH_CLI_IDS } from '../ollama-launch-cli';
import {
  OllamaAppConfigSchema,
  OllamaAppStateSchema,
  OllamaDaemonStatusSchema,
  OllamaModelDetailSchema,
  OllamaModelSchema,
  OllamaPullProgressEventSchema,
  OllamaRunningModelSchema,
  OllamaSearchResultItemSchema,
  OllamaSettingsSchema,
  OllamaSpeedTestSchema,
} from '../ollama';
import {
  AudioEngineProgressSchema,
  AudioEngineStatusSchema,
  AudioExpandRequestSchema,
  AudioExpandResultSchema,
  AudioGenerateRequestSchema,
  AudioImportRequestSchema,
  AudioProgressEventSchema,
  AudioProviderStatusSchema,
  FfmpegStatusSchema,
  ImageGenerateProgressEventSchema,
  ImageGenerateRequestSchema,
  ImageProviderStatusSchema,
  MediaChangedEventSchema,
  MediaExportFormatSchema,
  MediaExportOptionsSchema,
  MediaExportProgressEventSchema,
  MediaExportSourceSchema,
  MediaFileEntrySchema,
  MediaProjectNameSchema,
  MediaProjectSchema,
  MediaRelPathSchema,
  GAME_ENGINE_TABS,
  MediaTabSchema,
} from '../media';
import { DocExportFormatSchema } from '../media';
import {
  GmLoadResultSchema,
  GmProgramRequestSchema,
  GmProgressSchema,
  GmStatusResponseSchema,
} from '../media-music-gm';
import { GameLibraryFileSchema, GameLibraryListingSchema, GameLibraryReadRequestSchema } from '../game-asset-library';
import {
  GameBoundsRequest as GameBoundsRequestSchema,
  GameConsolePayload as GameConsolePayloadSchema,
  GameAgentProgressSchema,
  GameAssetSourcesRequestSchema,
  GameAssetSourcesResultSchema,
  GameImportAssetRequestSchema,
  GameLibraryImportRequestSchema,
  GameImportAssetResultSchema,
  GameResyncRequestSchema,
  GameResyncResultSchema,
  GamePlaytestListSchema,
  GamePlaytestRunRequestSchema,
  GamePlaytestRunResultSchema,
  GameExportRequestSchema,
  GameExportResultSchema,
  GameAgentRunRequestSchema,
  GameAgentRunResultSchema,
  GameAgentUndoRequestSchema,
  GameAddRequestSchema,
  GameAddResultSchema,
  GameRenameRequestSchema,
  GameDeleteInfoSchema,
  GameDeleteRequestSchema,
  GameCreateRequestSchema,
  GameCreateResultSchema,
  GameIdRequest as GameIdRequestSchema,
  GameDiagnosisSchema,
  GameDoctorRequestSchema,
  GameFixRequestSchema,
  GameFixResultSchema,
  GameLogsRequest as GameLogsRequestSchema,
  GameLogsResponse as GameLogsResponseSchema,
  GameManifestGetResponse as GameManifestGetResponseSchema,
  GameManifestSetRequest as GameManifestSetRequestSchema,
  GameRunResult as GameRunResultSchema,
  GameDebugOptionsSchema,
  GameDebugRequestSchema,
  GameEntitiesResultSchema,
  GameNavMeshSchema,
  GameEntitiesWatchRequestSchema,
  GameEntityStatePayloadSchema,
  GameRunStatePayload as GameRunStatePayloadSchema,
  GamePopStateSchema,
  GamePoppedResponseSchema,
  GamesChangedSchema,
  GamesOpenEventSchema,
  GamesListSchema,
  GamesSettingsReadSchema,
  GamesSettingsPatchSchema,
  GameToolbarRequest as GameToolbarRequestSchema,
  GameJuiceRequest as GameJuiceRequestSchema,
  GameJuiceSettingsSchema,
  GameVisibleRequest as GameVisibleRequestSchema,
} from '../media-game';
import {
  GameLevelsRequestSchema,
  GameLevelsResultSchema,
  GameLevelGetRequestSchema,
  GameLevelGetResultSchema,
  GameLevelAssetThumbRequestSchema,
  GameLevelTerrainDetailRequestSchema,
  GameLevelTerrainDetailResultSchema,
  GameLevelPreviewRequestSchema,
  GameLevelPreviewResultSchema,
  GameLevelPreviewEndRequestSchema,
  GameLevelAssetThumbResultSchema,
  GameLevelModelRequestSchema,
  GameLevelModelResultSchema,
  GameLevelSetRequestSchema,
  GameLevelHistoryRequestSchema,
  GameLevelHistoryResultSchema,
  GameLevelAtRequestSchema,
  GameLevelAtResultSchema,
  GameLevelSetResultSchema,
  GameLevelMapAssetRequestSchema,
  GameLevelMapAssetResultSchema,
  GameGotoRequestSchema,
  GameGotoResultSchema,
} from '../game-level';
import { GameLevelNotesGetRequestSchema, GameLevelNotesGetResultSchema, GameLevelNotesSetRequestSchema, GameLevelNotesSetResultSchema } from '../game-level-notes';
import {
  GamePrefabDeleteRequestSchema,
  GamePrefabGetRequestSchema,
  GamePrefabGetResultSchema,
  GamePrefabsRequestSchema,
  GamePrefabsResultSchema,
  GamePrefabSetRequestSchema,
  GamePrefabWriteResultSchema,
} from '../game-level-prefab';
import {
  ModelExportRequestSchema,
  ModelGenerateProgressEventSchema,
  ModelGenerateRequestSchema,
  ModelGenerateResultSchema,
  ModelProvidersSchema,
  ModelSaveEditRequestSchema,
} from '../media-model';
import { ModelLibraryNodeSchema, ModelLibraryRequestSchema } from '../media-model-library';
import { ModelMeshRequestSchema, ModelMeshResultSchema } from '../media-model-mesh';
import {
  TerrainBuildRequestSchema,
  TerrainCancelRequestSchema,
  TerrainChangedEventSchema,
  TerrainExportRequestSchema,
  TerrainOpenEventSchema,
  TerrainPaintRequestSchema,
  TerrainProgressEventSchema,
  TerrainResultSchemas,
  TerrainRoadKeyRequestSchema,
  TerrainSetInputRequestSchema,
  TerrainSetSpecRequestSchema,
  TerrainTargetSchema,
  TerrainLibraryRequestSchema,
} from '../media-terrain';
import { MusicChatRequestSchema, MusicChatResultSchema } from '../media-music-chat';
import { MusicExportRequestSchema, MusicExportResultSchemas, MusicSendToGeneratorRequestSchema } from '../media-music-export';
import {
  MusicDeleteRequestSchema,
  MusicImportRequestSchema,
  MusicListRequestSchema,
  MusicReadRequestSchema,
  MusicResultSchemas,
  MusicWriteRequestSchema,
} from '../media-music';
import {
  MusicAgentCancelRequestSchema,
  MusicAgentProgressEventSchema,
  MusicAgentResultSchemas,
  MusicAgentRunRequestSchema,
  MusicAgyRegisterRequestSchema,
  MusicChangedEventSchema,
  MusicOpenEventSchema,
} from '../media-music-mcp';
import {
  SpriteCancelRequestSchema,
  SpriteChangedEventSchema,
  SpriteExportRequestSchema,
  SpriteImportMapRequestSchema,
  SpriteGenerateRequestSchema,
  SpriteLibraryRequestSchema,
  SpriteOpenEventSchema,
  SpritePatchFramesRequestSchema,
  SpriteProgressEventSchema,
  SpriteRenderFramesRequestSchema,
  SpriteRenderReadyRequestSchema,
  SpriteRenderRequestEventSchema,
  SpriteResultSchemas,
  SpriteSetReferenceRequestSchema,
  SpriteSetSpecRequestSchema,
  SpriteTargetSchema,
} from '../media-sprite';
import {
  MapCacheRequestSchema,
  MapResultSchemas,
  MapSetViewRequestSchema,
  MapSourcesResponseSchema,
  MapTargetSchema,
} from '../media-map';
import { Sf3dRequestSchema, Sf3dGenerateResultSchema, Sf3dProgressEventSchema, Sf3dStatusSchema } from '../media-model-sf3d';
import {
  AnimationChangedEventSchema,
  AnimationClipResultSchema,
  AnimationImportResultSchema,
  AnimationListResultSchema,
  AnimationProgressEventSchema,
  AnimationReadResultSchema,
  AnimationRequestSchema,
} from '../media-animation';
import { SfxGenerateResultSchema, SfxProgressEventSchema, SfxRequestSchema, SfxStatusSchema } from '../media-sfx';
import { ModelChangedEventSchema, ModelOpenEventSchema } from '../media-model-mcp';
import {
  VideoProjectSchema,
  VideoRenderProgressEventSchema,
  VideoRenderSchema,
  VideoStudioChangedEventSchema,
  VideoStudioStatusSchema,
  VideoToolchainSchema,
  VideoRenderOptionsSchema,
  VideoRootResolutionSchema,
  VideoEngineSchema,
  VideoEngineStateSchema,
} from '../video';
import {
  WORKFLOW_MAX_NODE_TIMEOUT_MS,
  WorkflowGateDecisionSchema,
  WorkflowRunSchema,
  WorkflowSchema,
} from '../workflow';
import { WorkflowTemplateSchema } from '../workflow-templates/types';
import { FORGE_GRAPH_NODE_CAP } from '../domain/forge-graph';
import { PLACEMENT_APP_IDS } from '../domain/placement';
import {
  PromptTemplateEntrySchema,
  PromptTemplateIdSchema,
  PromptTemplateProblemSchema,
  PromptTemplateSchema,
  PromptTemplateScopeSchema,
} from '../prompts';
import { SECRET_KEYS } from '../domain/secrets';

/**
 * Payload/response schemas for every channel. Each `ipcMain.handle` parses its
 * payload with the matching schema before touching git: the renderer is a
 * separate process and, contextIsolation notwithstanding, main must not trust
 * the shape of anything crossing the boundary.
 *
 * Responses are validated in tests rather than at runtime on the hot path —
 * they originate in main, so a mismatch is a bug we want caught in CI, not a
 * per-call cost on a 50k-row log stream.
 */

const RepoId = z.object({ repoId: z.string().min(1) });

/**
 * Argv guards (Phase 91 Theme B). Every git positional that reaches an argv is
 * also placed after `--end-of-options` by the engine; these refuse the leading
 * `-` at the wire so the guard is two-layered.
 */
export const SafeArgvString = z.string().refine((v) => !v.startsWith('-'), 'must not begin with "-"');

export const SafePathspecString = SafeArgvString.refine(
  (p) => !p.startsWith('/') && !p.includes('..'),
  'must be a repo-relative path without ".."',
);

/**
 * A ref, branch, tag or revision name. Deliberately not `isSafeBlobRev`'s narrow
 * alphabet: that whitelist is right for the blob protocol (sha/HEAD/index only)
 * but would refuse real branch names (`fix/issue#12`, `feat+x`, unicode). The
 * property that matters here is "cannot be read as an option and cannot smuggle
 * a line break or NUL", so that is exactly what is checked.
 */
export const SafeRefString = z
  .string()
  .min(1)
  .max(256)
  .refine(
    // eslint-disable-next-line no-control-regex
    (v) => !v.startsWith('-') && !/[\u0000-\u001f\u007f]/.test(v),
    'must not begin with "-" or contain control characters',
  );


// --- repositories ----------------------------------------------------------

export const RepoOpenRequest = z.object({
  /** Absolute path. May point at a linked worktree — main resolves it to the repo. */
  path: SafeArgvString.pipe(z.string().min(1)),
});
export const RepoOpenResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), repo: RepoDescriptorSchema }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);

export const RepoListResponse = z.array(RepoDescriptorSchema);

/**
 * `git clone <url>` into `destDir`, then open it exactly like `RepoOpenRequest`
 * — the repo picker's clone-or-open listing (Theme C). `url` is only ever the
 * clone URL a provider's own listing already returned (`reachable-repos.ts`),
 * never renderer-composed, so there is no scheme to gate here the way
 * `OpenExternalRequest` gates `shell.openExternal` — this reaches `git`, not
 * the OS's URL handler.
 */
export const RepoCloneRequest = z.object({
  destDir: z.string().min(1),
  url: z.string().min(1),
  name: z.string().min(1),
});
export const RepoCloneResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), repo: RepoDescriptorSchema }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export const RepoCloseRequest = RepoId;
export const RepoRefsRequest = RepoId;
export const RepoRefsResponse = z.array(RefSchema);
export const RepoWorktreesRequest = RepoId;
export const RepoWorktreesResponse = z.array(WorktreeSchema);

export const WorktreeAddRequest = RepoId.extend({
  path: SafeArgvString.pipe(z.string().min(1)),
  /** Branch to check out. When `createBranch`, this is the new branch's name. */
  branch: SafeRefString,
  createBranch: z.boolean().default(false),
  /** Start point for a newly created branch (defaults to HEAD). */
  startPoint: SafeRefString.optional(),
});
export const WorktreeRemoveRequest = RepoId.extend({
  path: SafeArgvString.pipe(z.string().min(1)),
  force: z.boolean().default(false),
});

// --- log stream ------------------------------------------------------------

export const LogStartRequest = RepoId.extend({
  /**
   * Correlates batches with the request that produced them. On repo switch the
   * renderer bumps this and drops any batch carrying a stale id — otherwise
   * in-flight rows from the previous repo append to the new repo's graph.
   */
  requestId: z.string().min(1),
  /** Hard cap on rows; the UI offers "load more" beyond it. */
  limit: z.number().int().positive().default(50_000),
  /**
   * Fully-qualified refs to walk (`refs/heads/main`), or empty for every ref.
   *
   * Fully-qualified because `main` and `origin/main` are different commits with
   * the same short name, and `git log main` would silently resolve one of them.
   *
   * Filtering here rather than in the renderer is what keeps the lanes honest:
   * the layout engine assigns lanes from the commits it is given, so hiding
   * rows after the fact would leave edges running into empty space.
   *
   * Defaulted, so a payload written before this field existed still parses.
   */
  revisions: z.array(SafeRefString).default([]),
});
export const LogCancelRequest = z.object({ requestId: z.string().min(1) });

export const LogBatchEvent = z.object({
  requestId: z.string(),
  rows: z.array(GraphRowSchema),
});
export const LogDoneEvent = z.object({
  requestId: z.string(),
  total: z.number().int().nonnegative(),
  /** True when the stream stopped at `limit` rather than at the root commit. */
  truncated: z.boolean(),
  /** Set when the stream died; the UI shows this instead of an empty graph. */
  error: z.string().optional(),
});

// --- search stream & blame -------------------------------------------------

export const CommitsSearchQuerySchema = z.object({
  grep: z.array(SafeArgvString).optional(),
  author: z.array(SafeArgvString).optional(),
  since: SafeArgvString.optional(),
  until: SafeArgvString.optional(),
  paths: z.array(SafePathspecString).optional(),
  pickaxeString: SafeArgvString.optional(),
  pickaxeRegex: SafeArgvString.optional(),
  regexp: z.boolean().default(false),
  ignoreCase: z.boolean().default(false),
});
export type CommitsSearchQuery = z.infer<typeof CommitsSearchQuerySchema>;

export const ContentSearchQuerySchema = z.object({
  pattern: SafeArgvString,
  rev: SafeArgvString.optional(),
  paths: z.array(SafePathspecString).optional(),
  regexp: z.boolean().default(false),
  ignoreCase: z.boolean().default(false),
  wordMatch: z.boolean().default(false),
  contextLines: z.number().int().nonnegative().default(0),
});
export type ContentSearchQuery = z.infer<typeof ContentSearchQuerySchema>;

export const SearchStartRequest = z.discriminatedUnion('mode', [
  RepoId.extend({
    mode: z.literal('commits'),
    requestId: z.string().min(1),
    cap: z.number().int().positive().default(5000),
    query: CommitsSearchQuerySchema,
  }),
  RepoId.extend({
    mode: z.literal('content'),
    requestId: z.string().min(1),
    cap: z.number().int().positive().default(5000),
    query: ContentSearchQuerySchema,
  }),
]);
export type SearchStartRequest = z.infer<typeof SearchStartRequest>;

export const SearchStartResponse = GitOpResultOf(z.object({ started: z.literal(true) }));
export type SearchStartResponse = z.infer<typeof SearchStartResponse>;

export const SearchCancelRequest = RepoId.extend({
  requestId: z.string().optional(),
});
export type SearchCancelRequest = z.infer<typeof SearchCancelRequest>;

export const BlameReadRequest = RepoId.extend({
  relPath: SafePathspecString,
  rev: SafeArgvString.optional(),
  followRenames: z.boolean().default(false),
  worktreePath: z.string().optional(),
});
export type BlameReadRequest = z.infer<typeof BlameReadRequest>;

export const BlameReadResponse = GitOpResultOf(BlameResultSchema);
export type BlameReadResponse = z.infer<typeof BlameReadResponse>;

export const SearchBatchEvent = z.discriminatedUnion('mode', [
  z.object({
    requestId: z.string(),
    mode: z.literal('commits'),
    commits: z.array(CommitSchema),
  }),
  z.object({
    requestId: z.string(),
    mode: z.literal('content'),
    hits: z.array(GrepHitSchema),
  }),
]);
export type SearchBatchEvent = z.infer<typeof SearchBatchEvent>;

export const SearchDoneEvent = z.object({
  requestId: z.string(),
  mode: z.enum(['commits', 'content']),
  total: z.number().int().nonnegative(),
  truncated: z.boolean(),
  error: z.string().optional(),
});
export type SearchDoneEvent = z.infer<typeof SearchDoneEvent>;

// --- status / detail -------------------------------------------------------

export const StatusGetRequest = RepoId.extend({
  /** Which checkout to inspect. Defaults to the repo's main worktree. */
  worktreePath: z.string().optional(),
});
export const StatusGetResponse = StatusResultSchema;

/** Same target as `StatusGetRequest` — a repo, and optionally one of its checkouts. */
export const StatusCountsRequest = RepoId.extend({
  worktreePath: z.string().optional(),
});
export const StatusCountsResponse = StatusCountsSchema;

/**
 * A revision, restricted to hex.
 *
 * The only producer is the linkifier, which matches 7-40 hex characters, and the
 * value reaches a `git` argv. Hex-only is therefore both sufficient and the
 * tightest guard available: no leading `-` to be read as an option, no `..` to
 * become a range, no `^{}` peel, no refname at all. Widening this to accept
 * branch names is a deliberate decision to make later, not a default to inherit.
 */
const HexRev = z
  .string()
  .regex(/^[0-9a-fA-F]{4,40}$/, 'A revision must be 4-40 hexadecimal characters.');

export const RevParseRequest = RepoId.extend({ rev: HexRev });
/** `sha` is null when the revision names nothing in this repository. */
export const RevParseResponse = z.object({ sha: z.string().nullable() });

/**
 * One commit, in full.
 *
 * `committer` is always populated — git writes both trailers on every commit —
 * and the renderer is what decides whether to show it, by comparing the two.
 * Shipping it unconditionally keeps that decision in one place instead of
 * splitting it between a handler that omits a field and a view that checks for
 * its absence.
 */
const CommitIdentity = z.object({
  name: z.string(),
  email: z.string(),
  /** Unix seconds, matching every other date on the wire (see GraphRow). */
  date: z.number().int(),
});

/**
 * Hex, like `RevParseRequest` — not `z.string().min(1)`.
 *
 * The value becomes a `git show` argument, and `git show` accepts diff options:
 * `--output=<file>` alone is an arbitrary file write. Every caller already
 * passes hex (a graph row's sha, a parent, or the linkifier's output, which is
 * hex by construction), so this costs nothing and removes the asymmetry where
 * one of the two rev-taking channels was guarded and the other was not.
 */
export const CommitDetailRequest = RepoId.extend({ sha: HexRev });
export const CommitDetailResponse = z.object({
  /**
   * The resolved 40-char sha, which need not equal the requested one — the
   * request accepts anything `git show` does.
   */
  sha: z.string(),
  /** Parent shas, in git's order. Two or more means a merge. */
  parents: z.array(z.string()),
  /** `%s` — the first line, already stripped of its trailing newline. */
  subject: z.string(),
  /** `%B` — the whole message, subject included. */
  body: z.string(),
  author: CommitIdentity,
  committer: CommitIdentity,
  files: z.array(
    z.object({
      path: z.string(),
      /**
       * Pre-image path on a rename, else null. Carried so the inspector can ask
       * for a rename-aware diff — a path-scoped diff without both sides reports
       * the file as wholly new.
       */
      oldPath: z.string().nullable().default(null),
      insertions: z.number().int().nonnegative(),
      deletions: z.number().int().nonnegative(),
    }),
  ),
});

/**
 * How much context to ask git for. Bounded because it becomes a `-U` argument:
 * the renderer supplies it when expanding a collapsed gap, and an unbounded
 * value from the renderer is an unbounded amount of work in main.
 */
const ContextLines = z.number().int().nonnegative().max(DIFF_FULL_CONTEXT);

/**
 * The pre-image path when the file was renamed (`StatusEntry.origPath`).
 * Rename detection pairs a deletion with an addition, and a pathspec filters
 * before that pairing — so without this a renamed file diffs as wholly new.
 */
const OldPath = z.string().min(1).optional();

export const FileDiffRequest = RepoId.extend({
  path: z.string().min(1),
  oldPath: OldPath,
  worktreePath: z.string().optional(),
  /** Staged diff (`--cached`) vs worktree diff. */
  staged: z.boolean().default(false),
  context: ContextLines.default(DIFF_DEFAULT_CONTEXT),
});

/**
 * A file's diff *within a commit* — `git show <sha> -- <path>`.
 *
 * Deliberately not a widening of FileDiffRequest: that one is scoped to a
 * worktree and its index (`staged` is meaningless here), and collapsing the two
 * would make both fields conditionally-meaningful on the other.
 */
export const CommitFileDiffRequest = RepoId.extend({
  sha: z.string().min(1),
  path: z.string().min(1),
  oldPath: OldPath,
  worktreePath: z.string().optional(),
  context: ContextLines.default(DIFF_DEFAULT_CONTEXT),
});

export const FileDiffResponse = FileDiffSchema;

/**
 * Whether a blob is already in the local object database — `git cat-file -e`.
 *
 * Its own channel because the question has to be answered *before* the
 * renderer decides what to render: an `<img>` pointed at `mstudio-file://` for
 * a sha the checkout has never fetched fails silently, and the pull-request
 * image diff (Phase 26 Theme H) needs to tell that apart from "no such file at
 * this revision" so it can offer a "Fetch to compare" button instead.
 */
export const BlobExistsRequest = RepoId.extend({
  rev: HexRev,
  path: z.string().min(1),
  worktreePath: z.string().optional(),
});
export const BlobExistsResponse = z.object({ exists: z.boolean() });

/**
 * A conflicted path's regions, structured for the Studio (Phase 47 Theme D).
 *
 * Not part of `FileDiffRequest`/`fileDiff` — that channel hands the renderer
 * the raw combined diff (literal markers, for `DiffView`'s "this file is
 * unmerged" banner). Themes A–C never needed this read wired to the renderer
 * at all: `parseConflictedFile` ran main-process-side only, feeding
 * `applyConflictHunk`'s own patch synthesis. `context`/`staged` are meaningless
 * here — a conflicted path is always read at full context, worktree-only.
 */
export const ConflictRegionsRequest = RepoId.extend({
  path: z.string().min(1),
  worktreePath: z.string().optional(),
});
export const ConflictRegionsResponse = z.object({
  hunks: z.array(ConflictedHunkSchema),
  /**
   * True when the underlying `readFileDiff` hit `DIFF_LINE_CAP` before
   * reaching the end of the file — found in self-review: a conflict region
   * past that line is silently absent from `hunks`, with the same region
   * count `locateConflictRegion` (git-engine) would still compute correctly
   * for everything *before* the cutoff, but nothing to say a region *after*
   * it exists at all. The Studio surfaces this rather than letting a huge
   * conflicted file (a lockfile, say) look fully resolved when it is not.
   */
  truncated: z.boolean(),
});

// --- remotes ---------------------------------------------------------------

export const RemotesListRequest = RepoId;
export const RemotesListResponse = z.array(RemoteSchema);

/**
 * "Mirror on push" (Phase 119 Theme F). The state is the remote's own `git config`: enabled means
 * the remote carries the local forge as a second push URL (git-engine `mirror-push.ts`).
 */
export const MirrorPushStatusRequest = RepoId.extend({ remote: SafeArgvString.optional() });
export const MirrorPushStatusResponse = z.object({
  remote: z.string(),
  enabled: z.boolean(),
  mirrorUrl: z.string().nullable(),
  pushUrls: z.array(z.string()),
  fetchUrl: z.string().nullable(),
});
/** `mirrorUrl` is required to enable (validated again in git-engine: loopback http, https or ssh, no credentials). */
export const MirrorPushSetRequest = RepoId.extend({
  remote: SafeArgvString.optional(),
  enabled: z.boolean(),
  mirrorUrl: z.string().min(1).max(2048).optional(),
}).refine((req) => !req.enabled || req.mirrorUrl !== undefined, { message: 'mirrorUrl is required to enable mirror on push.' });

// --- hooks (Phase 78 Theme E) ------------------------------------------------

export const HooksStatusRequest = RepoId;
export const HooksStatusResponse = GitOpResultOf(z.object({ installed: z.boolean() }));
export const HooksInstallRequest = RepoId;
export const HooksUninstallRequest = RepoId;

// --- forge -----------------------------------------------------------------

export const ForgeCliStatusRequest = z.object({});
export const ForgeCliStatusResponse = ForgeCliStatusSchema;

/**
 * A forge listing, capped.
 *
 * `limit` is bounded here rather than left to the caller: these round-trip
 * through a `gh` subprocess, and an unbounded page size turns a sidebar
 * section into a multi-second spawn that also burns the user's API quota.
 */
/**
 * A forge request: the repository, plus — when it has more than one forge (an `origin` on GitHub and a
 * `midnite` remote on the local forge, Phase 119 Theme F) — which one the request is about. `forgeHost` is the
 * `forge.host` a listed pull, run or issue carries; omitted, a list merges every forge of the repo and
 * anything else goes to the primary one (`origin` first), exactly as before.
 */
const ForgeRepoId = RepoId.extend({ forgeHost: z.string().min(1).max(253).optional() });

const ForgeListRequest = ForgeRepoId.extend({
  limit: z.number().int().min(1).max(100).default(20),
});

export const ForgeRunsRequest = ForgeListRequest.extend({
  /** Restrict to one branch's runs. Omitted means every branch. */
  branch: z.string().min(1).optional(),
});
export const ForgeRunsResponse = ForgeRunsResultSchema;

/**
 * `state` defaults to `open`, matching Phase 17's original contract: the
 * sidebar's Reviews section and the dashboard's pulls widget both ask "what
 * might I review right now", and reading `all` into those unfiltered would
 * bury that under every merged and closed PR in the repository's history.
 * The Reviews view (Phase 20 B) is the one caller that asks for `all`
 * explicitly — its own status tabs are the filter.
 */
export const ForgePullsRequest = ForgeListRequest.extend({
  state: z.enum(['open', 'closed', 'merged', 'all']).default('open'),
  /**
   * Which slice to ask for — `all` keeps Phase 17's contract exactly.
   *
   * Defaulted rather than required so every caller written before the Reviews
   * groups landed still means what it meant: the dashboard widget and the
   * `PrDetail` header both want the repository's pull requests, not the
   * viewer's, and neither should have to say so.
   */
  scope: ForgePullScopeSchema.default('all'),
});
export const ForgePullsResponse = ForgePullsResultSchema;

/**
 * `state` is bounded to what `gh issue list --state` accepts, and defaults to
 * `open`: a repository's closed-issue history is unbounded and nothing in this
 * phase reads it, so asking for it has to be a deliberate act.
 */
export const ForgeIssuesRequest = ForgeListRequest.extend({
  state: z.enum(['open', 'closed', 'all']).default('open'),
  /**
   * Ask for each issue's `body` and native `blockedBy`/`parent`/`subIssues` too — Tasks' Repo issues
   * source, whose Graph mode ranks by them. Only GitHub answers it (one paginated GraphQL read);
   * other forges ignore it and list as before.
   */
  links: z.boolean().default(false),
  /** Up to `FORGE_GRAPH_NODE_CAP`, not 100: a links listing feeds a graph that holds that many nodes. */
  limit: z.number().int().min(1).max(FORGE_GRAPH_NODE_CAP).default(20),
});
export const ForgeIssuesResponse = ForgeIssuesResultSchema;

/**
 * An issue number.
 *
 * A positive integer by construction, the same reasoning `PullNumber` gives
 * below for its own splice-into-the-command-line safety — declared here
 * rather than sharing `PullNumber` because the two travel with different
 * requests and a rename on one side must not silently rename the other's.
 */
const IssueNumber = z.number().int().positive();

const ForgeIssueRequest = ForgeRepoId.extend({ number: IssueNumber });

export const ForgeIssueDetailRequest = ForgeIssueRequest;
export const ForgeIssueDetailResponse = ForgeIssueDetailResultSchema;

export const ForgeIssueCommentsRequest = ForgeIssueRequest;
export const ForgeIssueCommentsResponse = ForgeIssueCommentsResultSchema;

/**
 * A run id, as the string it has always been in this contract.
 *
 * `.regex(/^\d+$/)` rather than a bare string because this value is spliced
 * into a shell command line. `shellQuote` already makes that safe, but a run id
 * has exactly one legal shape and rejecting anything else at the boundary means
 * main never has to trust the quoting alone.
 */
const RunId = z.string().regex(/^\d+$/, 'a run id is digits only');

export const ForgeRunDetailRequest = ForgeRepoId.extend({ runId: RunId });
export const ForgeRunDetailResponse = ForgeRunDetailResultSchema;

/**
 * A log request, capped by default.
 *
 * `full` is the escape hatch behind the head-and-tail window, and it is opt-in
 * for a reason: a failed matrix job's log runs to tens of megabytes, and
 * shipping that across IPC unasked would stall the renderer for the sake of a
 * middle section that is almost always matrix noise.
 */
export const ForgeRunLogRequest = ForgeRepoId.extend({
  runId: RunId,
  /** Restrict to one job's log. Omitted means the whole run's. */
  jobId: RunId.optional(),
  full: z.boolean().default(false),
});
export const ForgeRunLogResponse = ForgeRunLogResultSchema;

export const ForgeWorkflowsRequest = ForgeRepoId;
export const ForgeWorkflowsResponse = ForgeWorkflowsResultSchema;

/**
 * A batch of commits to read CI for. Full shas only — main splices each into a
 * `gh run list --commit` line — and bounded so a caller cannot turn one IPC
 * call into a thousand subprocesses.
 */
export const ForgeCommitRunsRequest = RepoId.extend({
  shas: z.array(CommitShaSchema).min(1).max(COMMIT_RUNS_MAX_SHAS),
});
export const ForgeCommitRunsResponse = ForgeCommitRunsResultSchema;

/**
 * The graph's Diff column: `+added -deleted` over `files` per commit, for a
 * batch of visible rows — the sum of the per-file numstat the commit inspector
 * lists, a merge measured against its first parent. Shas git does not know are
 * left out of the answer, which the renderer shows as "not loaded", never 0.
 */
export const CommitDiffStatSchema = z.object({
  added: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative(),
  files: z.number().int().nonnegative(),
});
export type CommitDiffStat = z.infer<typeof CommitDiffStatSchema>;
export const CommitStatsRequest = RepoId.extend({
  shas: z.array(CommitShaSchema).min(1).max(COMMIT_RUNS_MAX_SHAS),
});
export const CommitStatsResponse = z.object({
  stats: z.record(z.string(), CommitDiffStatSchema),
});

// --- forge polling (Phase 84 Theme C) ---------------------------------------

export const ForgeSubscribeRequest = z.object({
  repoId: z.string().min(1),
  kind: ForgeSubscriptionKindSchema,
});
export const ForgeUnsubscribeRequest = z.object({
  repoId: z.string().min(1),
  kind: ForgeSubscriptionKindSchema,
});
export const ForgeChangedEventPayload = ForgeChangedEventSchema;

// --- forge accounts (Phase 90 Theme B) --------------------------------------

export const ForgeAccountsRequest = z.object({});
export const ForgeAccountsResponse = z.array(ForgeAccountSchema);

/**
 * `token` is optional only for `kind: 'github'` — a GitHub account is
 * discovered from `gh auth status` when no token is given, and never stores
 * one (`delegated: 'gh'`). Every other kind requires a non-empty token; the
 * handler rejects the request with `ok: false` rather than the schema, since
 * "required for this kind, optional for that one" is exactly what zod's own
 * error message cannot phrase as well as a human sentence in the response.
 */
export const ForgeAccountAddRequest = z.object({
  kind: SupportedForgeKindSchema,
  // A bare hostname, or an `https://` base URL for a self-hosted instance —
  // `normalizeForgeAccountHost` rejects anything else (a scheme other than
  // `https:`, a path, userinfo). The handler re-derives the canonical
  // hostname from this same validated string, same discipline as
  // `OpenExternalRequest`/`normalizeExternalUrl` beside it.
  host: z.string().min(1).refine(isValidForgeAccountHost, {
    message: 'Enter a bare host, or an https:// base URL for a self-hosted instance.',
  }),
  token: z.string().min(1).optional(),
});

export const ForgeAccountAddResponse = ForgeAccountAddResultSchema;

export const ForgeAccountRemoveRequest = z.object({ id: z.string().min(1) });
export const ForgeAccountRemoveResponse = z.object({ ok: z.boolean() });

/** `id: null` clears the active account — the state after the last one is removed. */
export const ForgeAccountSwitchRequest = z.object({ id: z.string().min(1).nullable() });
export const ForgeAccountSwitchResponse = z.object({
  ok: z.boolean(),
  activeAccountId: z.string().nullable(),
});

export const ForgeCapabilitiesRequest = z.object({ kind: ForgeKindSchema });
export const ForgeCapabilitiesResponse = ForgeCapabilitySchema;

export const ForgeAccountReachableReposRequest = z.object({ accountId: z.string().min(1) });
export const ForgeAccountReachableReposResponse = ReachableReposResultSchema;

/**
 * A pull-request number.
 *
 * A positive integer by construction, which is what makes it safe to splice
 * into the `gh` command line main builds — the same reasoning as `RunId`'s
 * digits-only regex, expressed in the type the JSON payload already carries.
 */
const PullNumber = z.number().int().positive();

const ForgePullRequest = ForgeRepoId.extend({ number: PullNumber });

export const ForgePullDetailRequest = ForgePullRequest;
export const ForgePullDetailResponse = ForgePullDetailResultSchema;

export const ForgePullFilesRequest = ForgePullRequest;
export const ForgePullFilesResponse = ForgePullFilesResultSchema;

export const ForgePullCommentsRequest = ForgePullRequest;
export const ForgePullCommentsResponse = ForgePullCommentsResultSchema;

export const ForgePullThreadsRequest = ForgePullRequest;
export const ForgePullThreadsResponse = ForgePullThreadsResultSchema;

// --- forge writes (Phase 20 Themes E, F and G) -----------------------------

/**
 * How long any review body is allowed to be.
 *
 * GitHub's own field takes far more, but a body arriving here is spliced into a
 * JSON payload handed to a subprocess, and an unbounded string across IPC is a
 * renderer's-choice allocation in main. 64KB is longer than any review comment
 * anybody has written and short enough to be a bounded write.
 */
export const FORGE_BODY_MAX = 65_536;

/** The ceiling, with no floor — the floors differ per action and are set below. */
const ForgeBody = z.string().max(FORGE_BODY_MAX);

/** An inline comment or a reply: never empty, because an empty one says nothing. */
const ReviewBody = ForgeBody.min(1, 'a comment needs a body');

/**
 * A full 40-char sha, and specifically the PR head the comment is written
 * against.
 *
 * Required by GitHub, and worth stating why the app cannot omit it: a review
 * comment is anchored to a commit, and posting one without `commit_id` attaches
 * it to whatever the API decides is current — which, on a PR that was pushed to
 * between the diff being read and the comment being written, is not the diff the
 * reader was looking at.
 */
const HeadSha = z.string().regex(/^[0-9a-f]{40}$/, 'a commit sha is 40 lowercase hex digits');

/**
 * A new inline thread.
 *
 * `line` is the NEW-file line number, and `side` is `RIGHT` only — v1's scope.
 * `position` is the legacy diff-offset form of the same anchor, sent alongside
 * rather than instead of it: main tries the line-based request first and falls
 * back to `position` only if the API rejects it, so a host that has not yet
 * accepted the modern form still works. The renderer computes it because the
 * renderer is what holds the parsed hunks — see `comment-anchors.ts`.
 */
export const ForgeReviewCommentRequest = ForgePullRequest.extend({
  commitId: HeadSha,
  path: z.string().min(1),
  line: z.number().int().positive(),
  /** `RIGHT` only in v1. A left-side anchor needs a second mapping — see the phase doc. */
  side: z.literal('RIGHT').default('RIGHT'),
  /** Legacy hunk-offset anchor, used only if the line-based form is refused. */
  position: z.number().int().positive().optional(),
  body: ReviewBody,
});
export const ForgeReviewCommentResponse = ForgeWriteResultSchema;

/**
 * A reply into an existing thread.
 *
 * Keyed by the REST comment id rather than the thread's node id, because the
 * reply endpoint is `pulls/{n}/comments/{comment_id}/replies` and GraphQL has
 * no equivalent mutation. Digits-only for the same reason `RunId` is: it is
 * spliced into a command line, and it has exactly one legal shape.
 */
export const ForgeReviewReplyRequest = ForgePullRequest.extend({
  commentId: z.string().regex(/^\d+$/, 'a comment id is digits only'),
  body: ReviewBody,
});
export const ForgeReviewReplyResponse = ForgeWriteResultSchema;

/**
 * Resolve a thread, or reopen it.
 *
 * `resolved` is a target state rather than two channels, because that is what
 * the UI has: one toggle. `threadId` is a GraphQL node id — opaque base64-ish
 * text, so it is bounded by charset rather than by shape.
 */
export const ForgeResolveThreadRequest = ForgeRepoId.extend({
  threadId: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[A-Za-z0-9_=-]+$/, 'a node id is url-safe base64'),
  resolved: z.boolean(),
});
export const ForgeResolveThreadResponse = ForgeWriteResultSchema;

/**
 * A review submission.
 *
 * **`APPROVE` is the only bodiless verb**, and that split is GitHub's rather
 * than ours: its review endpoint documents `body` as required when `event` is
 * `REQUEST_CHANGES` *or* `COMMENT`, and rejects either without one. A bare
 * approval is a normal thing to give; a comment-review with nothing said is not
 * a review at all.
 *
 * Encoding the rule here means the composer's disabled Submit button and the
 * contract agree, instead of the UI enforcing half of a rule and the user
 * discovering the other half from a failed subprocess.
 */
export const ForgePullReviewRequest = ForgePullRequest.extend({
  event: ForgeReviewEventSchema,
  body: ForgeBody.default(''),
}).refine((req) => req.event === 'APPROVE' || req.body.trim().length > 0, {
  message: 'requesting changes or commenting needs a body',
  path: ['body'],
});
export const ForgePullReviewResponse = ForgeWriteResultSchema;

/** A top-level conversation comment. Empty is meaningless, so it is refused. */
export const ForgePullCommentRequest = ForgePullRequest.extend({
  body: ForgeBody.trim().min(1, 'a comment needs a body'),
});
export const ForgePullCommentResponse = ForgeWriteResultSchema;

/**
 * A top-level comment on an issue (Phase 54 Theme G).
 *
 * The same non-empty rule as `ForgePullCommentRequest` above, for the
 * identical reason: `gh issue comment` with an empty `--body` still posts a
 * comment, and an empty comment is not a thing GitHub's own UI lets anyone
 * write.
 */
export const ForgeIssueCommentRequest = ForgeIssueRequest.extend({
  body: ForgeBody.trim().min(1, 'a comment needs a body'),
});
export const ForgeIssueCommentResponse = ForgeWriteResultSchema;

/**
 * Close or reopen an issue (Phase 54 Theme G).
 *
 * A target `state`, not two channels — the same shape `ForgeResolveThreadRequest`
 * gives its own `resolved` boolean above: the UI has one toggle, and encoding
 * the two verbs as one field with two values keeps the request self-describing
 * without a second channel that would only ever run the opposite command.
 */
export const ForgeIssueSetStateRequest = ForgeIssueRequest.extend({
  state: z.enum(['open', 'closed']),
});
export const ForgeIssueSetStateResponse = ForgeWriteResultSchema;

/**
 * A merge.
 *
 * `method` has no default on purpose. Every other request in this file defaults
 * generously, because a missing `limit` has an obviously right answer; a missing
 * merge method does not, and picking one for the caller would mean the app could
 * squash a history the user meant to preserve because a field went unset. The
 * renderer's dialog leaves its picker unselected until a human chooses, and this
 * is the same rule expressed in the contract.
 */
export const ForgePullMergeRequest = ForgePullRequest.extend({
  method: ForgeMergeMethodSchema,
});
export const ForgePullMergeResponse = ForgeWriteResultSchema;

/**
 * A GitHub login, by its documented shape.
 *
 * Alphanumerics and single interior hyphens, 39 characters at most. Declared
 * because these are the one write payload whose values come from a free-text
 * field a user types — `shellQuote` already makes them inert, and a login that
 * cannot exist should still never reach a subprocess.
 */
const Login = z.string().regex(/^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/, 'not a GitHub login');

/** Ask for reviews. Capped at fifteen, which is GitHub's own per-call ceiling. */
export const ForgePullRequestReviewRequest = ForgePullRequest.extend({
  reviewers: z.array(Login).min(1).max(15),
});
export const ForgePullRequestReviewResponse = ForgeWriteResultSchema;

/** Draft → ready. Nothing to configure, so the PR is the whole payload. */
export const ForgePullReadyRequest = ForgePullRequest;
export const ForgePullReadyResponse = ForgeWriteResultSchema;

/**
 * Re-run a workflow run.
 *
 * `failedOnly` defaults to false — "re-run this run" is the unsurprising reading
 * of the verb, and the narrower one is the opt-in.
 */
export const ForgeRunRerunRequest = ForgeRepoId.extend({
  runId: RunId,
  failedOnly: z.boolean().default(false),
});
export const ForgeRunRerunResponse = ForgeWriteResultSchema;

// --- forge projects (Phase 40 Theme A — GitHub ProjectV2) -------------------

/**
 * A ProjectV2 node id, item id or field id — the same opaque, url-safe
 * base64-ish shape GraphQL hands out for all three, and bounded by charset for
 * the same reason `ForgeResolveThreadRequest.threadId` is: none of them are a
 * shape this app can otherwise validate, so the boundary at least confines the
 * character set before any of them reaches a `gh api graphql` argument.
 */
const ProjectNodeId = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9_=-]+$/, 'a node id is url-safe base64');

/** The ProjectV2 boards visible to the open repo's owner. */
export const ForgeProjectListRequest = RepoId;
export const ForgeProjectListResponse = ForgeProjectsResultSchema;

/** One board's field definitions. */
export const ForgeProjectFieldsRequest = z.object({ projectId: ProjectNodeId });
export const ForgeProjectFieldsResponse = ForgeProjectFieldsResultSchema;

/**
 * One board's items, one page at a time.
 *
 * `cursor` is omitted for the first page and echoed back from
 * `ForgeProjectItemsResult.nextCursor` for every page after — the same
 * opaque-cursor pattern GraphQL pagination always takes, never an offset.
 * Bounded by the same reasoning as `ProjectNodeId`: it is opaque base64-ish
 * text this app cannot otherwise validate, and it reaches a `gh api graphql`
 * argument, so the boundary confines its character set rather than trusting
 * `shellQuote` alone to be the only line of defense.
 */
export const ForgeProjectItemsRequest = z.object({
  projectId: ProjectNodeId,
  cursor: z
    .string()
    .min(1)
    .max(1024)
    .regex(/^[A-Za-z0-9+/_=-]+$/, 'a cursor is url-safe base64')
    .optional(),
});
export const ForgeProjectItemsResponse = ForgeProjectItemsResultSchema;

/**
 * `updateProjectV2ItemFieldValue` — the one per-cell write this phase allows.
 *
 * `value` carries `ForgeProjectFieldValue` wholesale rather than a narrower
 * write-only shape: the mutation's own value shape is already exactly what
 * that union's `text`/`number`/`date`/`single_select` arms hold, and a second,
 * near-identical type would only be another place for the two to drift.
 * `iteration` is never sent — Theme E's writable set stops at `single_select`
 * — so main rejects it the same way this phase's UI never offers it.
 */
export const ForgeProjectSetFieldRequest = z.object({
  projectId: ProjectNodeId,
  itemId: ProjectNodeId,
  fieldId: ProjectNodeId,
  value: ForgeProjectFieldValueSchema,
});
export const ForgeProjectSetFieldResponse = ForgeProjectWriteResultSchema;

/** `addProjectV2ItemById` — attach an existing issue or PR to the board. */
export const ForgeProjectAddItemRequest = z.object({
  projectId: ProjectNodeId,
  /** The issue's or PR's own GraphQL node id — never a number, never a draft. */
  contentId: ProjectNodeId,
});
export const ForgeProjectAddItemResponse = ForgeProjectWriteResultSchema;

/**
 * `clearProjectV2ItemFieldValue` (Phase 50 Theme C) — removes a field's value
 * entirely, the mutation `setField` cannot express: its own `value` input
 * always carries one of `text`/`number`/`date`/`singleSelectOptionId`, none
 * of which can mean "no value." No `value` here for the same reason —
 * clearing takes only the coordinates of the cell to empty.
 */
export const ForgeProjectClearFieldRequest = z.object({
  projectId: ProjectNodeId,
  itemId: ProjectNodeId,
  fieldId: ProjectNodeId,
});
export const ForgeProjectClearFieldResponse = ForgeProjectWriteResultSchema;

// --- forge issue and project CRUD (Phase 95 Theme D) ------------------------

/** A label or an assignee login, loosely — bounded by length rather than by
 *  one provider's own username grammar (`Login` above is GitHub-specific;
 *  these three writes reach GitLab, Bitbucket and Azure too), and inert
 *  either way once it reaches `shellQuote` or a JSON request body. */
const IssueLabel = z.string().min(1).max(100);
const IssueAssignee = z.string().min(1).max(100);
const MilestoneTitle = z.string().min(1).max(200);

/**
 * Create an issue. `body` defaults to `''` rather than being required —
 * GitHub's own "New issue" form accepts a title alone, and requiring a body
 * here would refuse a request the forge itself would accept.
 */
export const ForgeIssueCreateRequest = ForgeRepoId.extend({
  title: z.string().trim().min(1, 'an issue needs a title'),
  body: ForgeBody.default(''),
  labels: z.array(IssueLabel).max(50).default([]),
  assignees: z.array(IssueAssignee).max(50).default([]),
  milestone: MilestoneTitle.optional(),
});
export const ForgeIssueCreateResponse = ForgeIssueCreateResultSchema;

/**
 * A partial edit. Every field optional and independently omittable — see
 * `ForgeIssueEditInputSchema`'s own docblock for the three-state
 * `undefined`/`null`/value convention `milestone` uses. `.refine` rejects a
 * request that names no field at all: that is a bug in the caller, not a
 * legitimate "change nothing" write worth a subprocess.
 */
export const ForgeIssueEditRequest = ForgeIssueRequest.extend({
  title: z.string().trim().min(1).optional(),
  body: ForgeBody.optional(),
  labels: z.array(IssueLabel).max(50).optional(),
  assignees: z.array(IssueAssignee).max(50).optional(),
  milestone: MilestoneTitle.nullable().optional(),
}).refine(
  (req) =>
    req.title !== undefined ||
    req.body !== undefined ||
    req.labels !== undefined ||
    req.assignees !== undefined ||
    req.milestone !== undefined,
  { message: 'an edit needs at least one changed field' },
);
export const ForgeIssueEditResponse = ForgeWriteResultSchema;

/** `gh issue delete --yes` (or the provider's own delete call). The
 *  blast-radius confirm is the caller's job — see `CHANNELS.forgeIssueDelete`. */
export const ForgeIssueDeleteRequest = ForgeIssueRequest;
export const ForgeIssueDeleteResponse = ForgeWriteResultSchema;

/**
 * A dependency edge between two issues, `number` → `targetNumber`.
 * `targetRepo` is `''` for the common same-repo case (matching every other
 * `repo: ''` convention in this file's domain — `ForgeIssueLink.repo`,
 * `ForgeProjectItemContent`'s own `repo`) and `owner/name` for a cross-repo
 * target; GitHub's native mutations resolve either, and the body fallback's
 * `Blocked by owner/name#N` line is exactly what `parseBlockerRefs`
 * (`forge-graph.ts`) already reads for a foreign reference.
 */
export const ForgeIssuesLinkRequest = ForgeRepoId.extend({
  kind: ForgeLinkKindSchema,
  number: IssueNumber,
  targetNumber: IssueNumber,
  targetRepo: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/, 'targetRepo is owner/name')
    .default(''),
});
export const ForgeIssuesLinkResponse = ForgeLinkWriteResultSchema;

/** The inverse of {@link ForgeIssuesLinkRequest} — same shape, opposite write. */
export const ForgeIssuesUnlinkRequest = ForgeIssuesLinkRequest;
export const ForgeIssuesUnlinkResponse = ForgeLinkWriteResultSchema;

/** A new ProjectV2 board (or the provider's own board-create call). */
export const ForgeProjectCreateRequest = RepoId.extend({
  title: z.string().trim().min(1, 'a board needs a title'),
});
export const ForgeProjectCreateResponse = ForgeProjectCreateResultSchema;

/** Rename a board, or close/reopen it. At least one of the two, the same
 *  "no-op write is a caller bug" rule {@link ForgeIssueEditRequest} enforces. */
export const ForgeProjectEditRequest = z
  .object({
    projectId: ProjectNodeId,
    title: z.string().trim().min(1).optional(),
    closed: z.boolean().optional(),
  })
  .refine((req) => req.title !== undefined || req.closed !== undefined, {
    message: 'an edit needs at least one changed field',
  });
export const ForgeProjectEditResponse = ForgeProjectWriteResultSchema;

/** Delete a board outright — irreversible on GitHub. Blast-radius confirm is
 *  the caller's job, as {@link ForgeIssueDeleteRequest} documents above. */
export const ForgeProjectDeleteRequest = z.object({ projectId: ProjectNodeId });
export const ForgeProjectDeleteResponse = ForgeProjectWriteResultSchema;

/**
 * `addProjectV2DraftIssue` — a new draft item typed straight onto the board,
 * with no issue behind it. `ForgeProjectAddItemRequest` above stays the
 * channel for attaching an *existing* issue or PR by node id; this is its
 * sibling for the other half of "existing issue or draft" the phase doc asks
 * `addProjectItem` to cover.
 */
export const ForgeProjectAddDraftItemRequest = z.object({
  projectId: ProjectNodeId,
  title: z.string().trim().min(1, 'a draft needs a title'),
  body: ForgeBody.default(''),
});
export const ForgeProjectAddDraftItemResponse = ForgeProjectWriteResultSchema;

/** `deleteProjectV2Item` — remove a row from the board, not the issue/PR it points at. */
export const ForgeProjectRemoveItemRequest = z.object({
  projectId: ProjectNodeId,
  itemId: ProjectNodeId,
});
export const ForgeProjectRemoveItemResponse = ForgeProjectWriteResultSchema;

// --- the wand: ai:improveField (Phase 95 Theme E) ---------------------------

/**
 * `agentId` names the roster entry to prefer — the renderer's own
 * `primaryAgent` (`ui-store.ts`), the same "renderer preference travels
 * because main has no copy of it" reasoning `CompanionAskRequest.agentId`
 * already documents. Falls back to the first roster entry with a known
 * headless mode when absent or unrunnable, and to a `{ok:false}` envelope
 * when none exists.
 *
 * `fieldValue`/`otherFields` are capped defensively at the IPC boundary —
 * `IssueDialog`/`ProjectDialog` never let a field grow this large through
 * normal typing, but a runaway paste should not reach a subprocess uncapped.
 */
export const AiImproveFieldRequest = z.object({
  agentId: z.string().min(1).optional(),
  /** Where to run the CLI. `null`/absent runs it in the home directory. */
  repoPath: z.string().min(1).nullable().optional(),
  /** Named in the prompt, e.g. "owner/name" — not used as a `cwd`. */
  repoName: z.string().max(200).default(''),
  fieldName: z.string().trim().min(1).max(60),
  fieldValue: z.string().max(8000),
  otherFields: z.record(z.string().max(60), z.string().max(2000)).prefault({}),
  /**
   * Phase 96 Theme I — when set, main calls this Ollama model's `/api/chat`
   * instead of a headless CLI (Settings ▸ Agent ▸ "Headless AI features use").
   */
  ollamaModel: z.string().min(1).max(200).optional(),
});

/**
 * `{ok:false}` is what "no agent CLI with a headless mode is installed", "it
 * timed out" and "it answered with nothing" all come back as — the wand
 * renders each as the message beside the field, never an exception that
 * would strand the in-flight edit. See `main/ai/improve-field.ts`.
 */
export const AiImproveFieldResponse = GitOpResultOf(z.object({ text: z.string() }));

// --- Write with AI on the commit box: ai:commitMessage ----------------------

/** Same target as `StatusGetRequest` (a repo and optionally one checkout) plus
 *  the same provider-routing fields the wand carries. */
export const AiCommitMessageRequest = RepoId.extend({
  worktreePath: z.string().optional(),
  agentId: z.string().min(1).optional(),
  ollamaModel: z.string().min(1).max(200).optional(),
});

/** `{ok:true, value:{text, source}}`; `{ok:false}` for "no changes", "no CLI", timeout. */
export const AiCommitMessageResponse = GitOpResultOf(
  z.object({ text: z.string(), source: z.enum(['staged', 'working']) }),
);

// --- Plan with AI: ai:planBlueprint (Phase 95 Theme F) ----------------------

/**
 * `existing` carries the sheet's own current edits back as context for
 * **Re-plan** — the phase doc's own wording ("iterates with the current
 * edits sent back as context"). Absent on the first generation. `originIssue`
 * is present only when Plan with AI was opened from an existing issue's
 * detail pane — Confirm then creates **sub-issues** of it instead of adding
 * each task to a project board (see `plan-confirm.ts`, renderer-side).
 * `agentId`/`repoPath`/`repoName` mirror `AiImproveFieldRequest`'s own three
 * fields exactly, for the identical reason: the renderer's preferred agent
 * travels because main keeps no copy of it, and `repoName` is prompt text,
 * never a `cwd`.
 */
export const AiPlanBlueprintRequest = z.object({
  agentId: z.string().min(1).optional(),
  repoPath: z.string().min(1).nullable().optional(),
  repoName: z.string().max(200).default(''),
  prompt: z.string().trim().min(1, 'a plan needs a prompt').max(4000),
  existing: AiPlanBlueprintSchema.optional(),
  originIssue: z
    .object({
      number: IssueNumber,
      title: z.string().max(200),
    })
    .optional(),
  /**
   * Phase 96 Theme I — when set, main calls this Ollama model's `/api/chat`
   * instead of a headless CLI (Settings ▸ Agent ▸ "Headless AI features use").
   */
  ollamaModel: z.string().min(1).max(200).optional(),
});

/**
 * `{ok:false}` covers "no headless CLI", "it timed out", and "two attempts
 * both failed to answer with a blueprint the schema accepts" — the last one
 * `main/ai/plan-blueprint.ts`'s own one retry, not a caller-visible retry
 * loop. Never a rejection, same posture as every other `ai:*`/`forge:*` write.
 */
export const AiPlanBlueprintResponse = GitOpResultOf(z.object({ blueprint: AiPlanBlueprintSchema }));

// --- shell -----------------------------------------------------------------

/**
 * Protocols `shell.openExternal` is allowed to be handed.
 *
 * `openExternal` is a hand-off to the OS's default handler for a scheme, and the
 * OS has handlers for far more than the web. A renderer-supplied `file:///…`
 * opens Finder on an arbitrary path; on Windows an `smb:` URL reaches out to a
 * host of the caller's choosing; and a `javascript:` URL is the classic form.
 * The renderer is our own code today, but the whole point of the boundary is
 * that main does not depend on that staying true — a linkified commit message
 * is attacker-authored text arriving from a clone.
 *
 * `mailto:` is on the list because Theme A linkifies the author emails a commit
 * trailer is full of, and routing those through the same guarded channel beats
 * a second channel with a second (weaker) check.
 */
export const OPEN_EXTERNAL_PROTOCOLS = ['http:', 'https:', 'mailto:'] as const;

/**
 * The canonical form of an openable URL, or null if it is not one.
 *
 * Returns the parsed `href` rather than the caller's string so main opens what
 * was *validated*, not what was sent. The two can differ: the WHATWG parser
 * strips leading whitespace and control characters, so `\njavascript:…` and
 * `javascript:…` validate identically — and if main then passed the raw string
 * on, it would be handing the OS a string this function never actually saw.
 */
export function normalizeExternalUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  // Exact protocol match, never a prefix test: `httpsx:` starts with `https`.
  if (!(OPEN_EXTERNAL_PROTOCOLS as readonly string[]).includes(parsed.protocol)) return null;
  return parsed.href;
}

/** True only for a well-formed URL whose protocol is on the allowlist. */
export const isOpenableExternally = (url: string): boolean => normalizeExternalUrl(url) !== null;

export const OpenExternalRequest = z.object({
  url: z.string().min(1).refine(isOpenableExternally, {
    message: 'Only http, https and mailto URLs can be opened externally.',
  }),
});

/**
 * Whether the hand-off happened. Not a `GitOpResult` — nothing here ran git, and
 * the failure the caller can act on is "we refused this URL", not a git error.
 */
export const OpenExternalResponse = z.object({
  ok: z.boolean(),
  /** Present only on refusal, for the console. Never surfaced as a dialog. */
  message: z.string().optional(),
});

// --- clipboard -------------------------------------------------------------

/**
 * Upper bound on a clipboard write.
 *
 * Generous next to the 40 characters the copy button actually sends, and small
 * next to what an unbounded renderer string could be. The cap exists because
 * `clipboard.writeText` in main is synchronous: a multi-megabyte payload is a
 * frozen window, and nothing this channel legitimately carries is long.
 */
export const CLIPBOARD_MAX_LENGTH = 8192;

export const RepoLogoRequest = RepoId;

/** `dataUrl` is null when the repo has no favicon/logo — never an error. */
export const RepoLogoResponse = z.object({ dataUrl: z.string().nullable() });

export const ClipboardWriteTextRequest = z.object({
  text: z.string().min(1).max(CLIPBOARD_MAX_LENGTH),
});

/**
 * Whether the write happened. Not a `GitOpResult` — no git ran — and reported
 * rather than assumed because the button's copied-state feedback would otherwise
 * be a claim it has no evidence for.
 */
export const ClipboardWriteTextResponse = z.object({
  ok: z.boolean(),
  message: z.string().optional(),
});

// --- mutating operations ---------------------------------------------------

/** Every op targets a specific checkout — worktrees have independent indexes. */
const OpBase = RepoId.extend({ worktreePath: z.string().optional() });

export const CheckoutRequest = OpBase.extend({
  /** Branch name, tag, or sha. */
  target: SafeRefString,
  /** Check out a sha without creating a branch. */
  detach: z.boolean().default(false),
});
export const BranchCreateRequest = OpBase.extend({
  name: SafeRefString,
  startPoint: SafeRefString,
  checkout: z.boolean().default(false),
});
export const BranchDeleteRequest = OpBase.extend({
  name: SafeRefString,
  /** `-D` — required when the branch isn't merged. Gated by a confirm dialog. */
  force: z.boolean().default(false),
});
export const BranchRenameRequest = OpBase.extend({
  from: SafeRefString,
  to: SafeRefString,
});
export const TagCreateRequest = OpBase.extend({
  name: SafeRefString,
  target: SafeRefString,
  /** Annotated tag when a message is given, lightweight otherwise. */
  message: z.string().optional(),
});
export const MergeRequest = OpBase.extend({
  /** The branch being merged INTO the current one. */
  source: SafeRefString,
  noFastForward: z.boolean().default(false),
});
export const RebaseRequest = OpBase.extend({
  /** Rebase the current branch ONTO this. */
  onto: SafeRefString,
});
export const CherryPickRequest = OpBase.extend({ shas: z.array(SafeRefString).min(1) });
export const ResetRequest = OpBase.extend({
  target: SafeRefString,
  mode: z.enum(['soft', 'mixed', 'hard']),
});

export const StageRequest = OpBase.extend({ paths: z.array(SafePathspecString).min(1) });
export const UnstageRequest = StageRequest;
/** Explicit paths only — never a bare `git checkout .`. */
export const DiscardRequest = StageRequest;

/** Accept one side for an entire conflicted path (Phase 47 Theme B). */
export const ConflictResolveWholeFileRequest = OpBase.extend({
  path: z.string().min(1),
  side: ConflictSideSchema,
});

/**
 * Resolve one conflicted region within a path (Phase 47 Theme C).
 *
 * `regionIndex` is the region's 0-based position in document order among
 * every `kind: 'conflict'` segment the file currently parses to — the same
 * order Theme A's parser already walks the file in, so a renderer that lists
 * regions top-to-bottom can pass its list index straight through.
 *
 * `region` is the caller's own last-read view of that region's content. It is
 * not trusted for the write itself (the engine re-reads the file and locates
 * the region fresh) — it is what lets a region that shifted or changed on
 * disk since the caller last looked fail as `code: 'stale-write'` instead of
 * either applying against the wrong text or surfacing git's own opaque
 * "patch does not apply".
 */
export const ApplyConflictHunkRequest = OpBase.extend({
  path: z.string().min(1),
  regionIndex: z.number().int().nonnegative(),
  region: ConflictRegionSchema,
  side: ConflictHunkSideSchema,
});

export const CommitRequest = OpBase.extend({
  message: z.string().min(1),
  amend: z.boolean().default(false),
  /** Stage every tracked modification first (`commit -a`). */
  all: z.boolean().default(false),
  /** Bypass the pre-commit secret scan ("Commit anyway", Phase 118 Theme F). */
  bypassSecretsCheck: z.boolean().default(false),
});

export const FetchRequest = OpBase.extend({
  /** A remote NAME — main resolves it against the repo's configured remotes (Phase 91 Theme C). */
  remote: SafeArgvString.default('origin'),
  /** `--all` as a field, not a sentinel value of `remote`. */
  all: z.boolean().default(false),
  prune: z.boolean().default(true),
});
export const PullRequest = OpBase.extend({
  remote: SafeArgvString.optional(),
  branch: SafeRefString.optional(),
  rebase: z.boolean().default(false),
});
/**
 * No bare `force` field — Phase 22 Theme F's reversal of the MVP's original
 * "no force-push" rule (docs/INITIAL_PLAN.md → Risks) stops well short of
 * one. `forceWithLease` is the only escape hatch, and it is deliberately not
 * a boolean: git's bare `--force-with-lease` leases against the LOCAL
 * remote-tracking ref, which a background fetch can silently refresh into
 * agreement with the remote — turning the safety net into a no-op. `ref` +
 * `expect` forces the caller to have read that ref's sha at confirm time and
 * pass it through explicitly, so the sha the blast-radius dialog showed is
 * the sha the lease actually checks against.
 */
export const PushRequest = OpBase.extend({
  remote: SafeArgvString.optional(),
  branch: SafeRefString.optional(),
  /** `-u` on the first push of a branch with no upstream. */
  setUpstream: z.boolean().default(false),
  /** Push the tag refspec too. */
  tags: z.boolean().default(false),
  /**
   * `--force-with-lease=<ref>:<expect>` — offered only from the ref badge
   * menu, only after a plain push has already been rejected as non-fast-
   * forward, and only behind the `Settings ▸ Git Safety` opt-in.
   */
  forceWithLease: z
    .object({
      /**
       * The ref as named ON THE REMOTE — a local branch ref like
       * `refs/heads/main`, matching what an ordinary push already sends as
       * the refspec destination. **Not** `refs/remotes/origin/main`: that
       * form names the LOCAL remote-tracking copy, which is not what git's
       * `--force-with-lease=<ref>:<expect>` compares `expect` against. See
       * `sync.ts`'s `push()` (the caller) and its integration tests, both of
       * which use `refs/heads/<branch>`.
       */
      ref: SafeRefString,
      /** The sha that ref was at when the confirm dialog read it. */
      expect: z.string().regex(/^[0-9a-f]{7,40}$/, 'expect is a commit sha'),
    })
    .optional(),
});

/**
 * `InProgressOpSchema`, not `ConflictOpSchema` — abort/continue operate on a
 * sequencer state (`MERGE_HEAD`, `rebase-merge`, …), and a stash conflict, the
 * one `ConflictOp` a sequencer never produces, has none of those to resume.
 */
export const AbortRequest = OpBase.extend({ op: InProgressOpSchema });
export const ContinueRequest = AbortRequest;

export const BlastRadiusRequest = OpBase.extend({
  /** The tip whose history is at risk: `HEAD` for a reset, the branch for a delete. */
  from: z.string().min(1),
  /** Where the ref ends up. Omitted for a delete, where it ends up nowhere. */
  to: z.string().min(1).optional(),
  /**
   * The ref being moved or deleted, fully qualified. Excluded from the
   * "still reachable elsewhere" set — before the operation it is exactly what
   * keeps these commits alive, so counting it would always yield zero.
   */
  movingRef: z.string().min(1).optional(),
});
export const BlastRadiusResponse = z.object({
  count: z.number().int().nonnegative(),
  /** A few subjects to show in the confirm dialog. */
  sample: z.array(z.object({ sha: z.string(), subject: z.string() })),
});

export const OpResponse = GitOpResultSchema;

// --- stash -------------------------------------------------------------------

export const StashListRequest = OpBase;
export const StashListResponse = z.array(StashEntrySchema);

/**
 * A selector for one entry, everywhere but `push` — `stash@{n}`, exactly as
 * `listStashes` returns it and as every stash op accepts it back.
 */
const StashSelector = SafeRefString;

export const StashPushRequest = OpBase.extend({
  message: z.string().optional(),
  keepIndex: z.boolean().default(false),
  includeUntracked: z.boolean().default(false),
  /** Scope the stash to these paths. Omitted means the whole working tree. */
  paths: z.array(z.string()).optional(),
});

export const StashPopRequest = OpBase.extend({ selector: StashSelector });
export const StashApplyRequest = OpBase.extend({ selector: StashSelector });
export const StashDropRequest = OpBase.extend({ selector: StashSelector });
/**
 * Widened over the plain `GitOpResult` every other op returns — see
 * `CHANNELS.opStashDrop`.
 */
export const StashDropResponse = StashDropResultSchema;

export const StashBranchRequest = OpBase.extend({
  name: SafeRefString,
  selector: StashSelector,
});

/**
 * `git stash store` — restore a dropped stash from its captured sha. Not a
 * selector: a dropped stash entry no longer has one, which is the whole
 * reason this takes a raw sha instead.
 */
export const StashStoreRequest = OpBase.extend({
  sha: SafeRefString,
  message: z.string().optional(),
});

/** A stash entry's three-part file list (Phase 22 Theme D). */
export const StashDetailRequest = OpBase.extend({ selector: StashSelector });
export const StashDetailResponse = StashDetailSchema.nullable();

/** One file's hunks within one part of a stash entry (Phase 22 Theme D). */
export const StashDiffRequest = OpBase.extend({
  selector: StashSelector,
  part: StashPartSchema,
  path: z.string().min(1),
  oldPath: OldPath,
  context: ContextLines.default(DIFF_DEFAULT_CONTEXT),
});
export const StashDiffResponse = FileDiffSchema.nullable();

// --- reflog ------------------------------------------------------------------

export const ReflogListRequest = OpBase.extend({
  /** Absent means `HEAD`. */
  ref: z.string().optional(),
  limit: z.number().int().positive().max(500).default(200),
});
export const ReflogListResponse = z.array(ReflogEntrySchema);

// --- pty -------------------------------------------------------------------

export const PtyCreateRequest = z
  .object({
    /**
     * The session this pty belongs to.
     *
     * Supplied by the renderer rather than minted here, because the session record
     * exists before the process does — a restored session is a row with no pty
     * until the user revives it, and reviving must append to that row's own
     * scrollback log rather than start a new one.
     */
    sessionId: z.string().min(1),
    kind: TerminalSessionKindSchema,
    /** Paired with `kind`, exactly as on the session record it belongs to. */
    agentId: z.string().min(1).optional(),
    /**
     * Binds this pty to a custom agent's launch (Phase 154), minted by
     * `agentProfile:prepareLaunch`. Per-launch: never persisted on the session.
     */
    profileLaunchId: z.string().min(1).optional(),
    repoId: z.string().min(1),
    /** Working directory — the selected worktree. */
    cwd: z.string().min(1),
    cols: z.number().int().positive(),
    rows: z.number().int().positive(),
    /**
     * Typed into the shell once it is up, for agent sessions (`'claude\r'`).
     *
     * Deliberately *not* `pty.spawn(command)`: a login shell resolves nvm- and
     * asdf-managed binaries the way the user's real terminal does, and leaves them
     * at a prompt when the agent exits instead of at a dead pane.
     */
    initialInput: z.string().optional(),
    /**
     * Per-session environment overrides (Phase 96 Theme H), merged over
     * `process.env` in `createPty` AFTER the fingerprint env
     * (`agentFingerprintEnv`) so these always win. Keys are shouty-snake —
     * the shape every env var in this app already is — never an arbitrary
     * string, so this cannot smuggle a non-env option through the pty
     * boundary. An empty string is a real value (`ANTHROPIC_API_KEY: ''`
     * depends on it) and must never be dropped by validation the way an
     * `.optional()` string elsewhere in this file might be tempted to.
     */
    env: z.record(z.string().regex(/^[A-Z_][A-Z0-9_]*$/), z.string()).optional(),
    /**
     * Phase 96 Theme F: "use the vault's `ollama.apiKey` for this Ollama
     * launch's auth token." A marker, never the key itself — the renderer
     * cannot read the vault, so it sends this bool and main resolves the
     * real value (`ollamaLaunchRecipe`'s `authToken` param) inside
     * `createPty`, after this request has already crossed the bridge. Only
     * meaningful when `env` was built from a `backend: 'ollama'` binding.
     */
    useOllamaKey: z.boolean().optional(),
    /**
     * The suite app opening this pty (Phase 123 Theme E), copied from the session record.
     * Absent means `'studio'`. Carried for the main half to stamp once it is the
     * feature's (E.3); today the record the renderer saves is what holds it.
     */
    appId: SuiteAppIdSchema.optional(),
  })
  .superRefine(agentIdMatchesKind);
export const PtyCreateResponse = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    ptyId: z.string(),
    /** The session runs under a Seatbelt profile (Phase 121 Theme E) — the lock badge reads this. */
    confined: z.boolean().optional(),
  }),
  /** node-pty is loaded lazily and fails soft — the UI shows "terminal unavailable". */
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export const PtyInputRequest = z.object({ ptyId: z.string(), data: z.string() });
export const PtyResizeRequest = z.object({
  ptyId: z.string(),
  cols: z.number().int().positive(),
  rows: z.number().int().positive(),
});
export const PtyKillRequest = z.object({ ptyId: z.string() });
/**
 * The full ring-buffer contents for a live pty, trimmed the same way a
 * restart's scrollback file is. An unknown `ptyId` answers empty rather than
 * throwing — the pty may have exited between the renderer asking and this
 * resolving.
 */
export const PtySnapshotRequest = z.object({ ptyId: z.string().min(1) });
/**
 * What holds a pty's foreground, from main's process probe. `command: null` means no program does;
 * `atPrompt` is the stronger claim that the pty's own shell is at its prompt with nothing suspended,
 * which is what a pane needs before it turns reporting modes off.
 */
export const PtyForegroundSchema = z.object({
  command: z.string().min(1).nullable(),
  atPrompt: z.boolean().optional(),
});
export type PtyForeground = z.infer<typeof PtyForegroundSchema>;
export const PtySnapshotResponse = z.object({
  bytes: z.instanceof(Uint8Array),
  /** The pty's current size, so the replay can be parsed at the width the bytes were written for. */
  cols: z.number().int().positive().optional(),
  rows: z.number().int().positive().optional(),
  /** Absent means unknown (never probed, output since, or an older main). */
  foreground: PtyForegroundSchema.optional(),
});
export const PtyExitEvent = z.object({
  ptyId: z.string(),
  exitCode: z.number().int(),
  signal: z.number().int().optional(),
});

/**
 * Which roster agent is running inside a pty right now, or none.
 *
 * `null` is a real answer, not an absence: it means main looked at the pty's
 * process tree and found nothing it recognised — an agent that has quit, or a
 * plain shell sitting at a prompt. That distinction is the whole reason the
 * renderer keys this into a `Record<string, string | null>` where an absent key
 * means *never probed*: a session that has not been looked at yet must keep
 * showing the mark of the agent it was opened for, and only an explicit `null`
 * may take that mark away.
 *
 * The event is emitted on a change only, so nothing arrives for a terminal
 * whose contents are steady.
 */
export const PtyAgentChangedEvent = z.object({
  ptyId: z.string().min(1),
  agentId: z.string().min(1).nullable(),
});

/**
 * The shell's foreground process changed, from the `ps stat` `+` flag.
 *
 * `command: null` means the shell is back at a bare prompt — held by the
 * renderer's auto-namer, which never overwrites a name with a null. Repeats while the shell stays at
 * its prompt, so it is not an edge: see the channel's doc.
 */
export const PtyCommandChangedEvent = PtyForegroundSchema.extend({ ptyId: z.string().min(1) });

/**
 * A live pty's guessed activity changed, from main's process-tree-adjacent
 * output detector.
 *
 * `null` is the explicit "detector has nothing to say" — no marker set for
 * the running agent, or one that tripped its time budget and was disabled —
 * which the renderer draws as the quiet "unknown" mark rather than a stale
 * guess. Emitted on a change only, same contract as `PtyAgentChangedEvent`.
 */
export const PtyActivityEvent = z.object({
  ptyId: z.string().min(1),
  activity: SessionActivitySchema.nullable(),
});

// --- terminal sessions -----------------------------------------------------

/**
 * A restored session: the saved record plus the bytes to replay into its xterm.
 *
 * The scrollback crosses as a `Uint8Array` via structured clone — the same
 * no-base64 rule `ptyData` follows, and for the same reason: these are raw pty
 * bytes with their escape sequences intact, and xterm is the one thing that
 * should be decoding them.
 */
export const RestoredTerminalSession = z.object({
  session: TerminalSessionSchema,
  scrollback: z.instanceof(Uint8Array),
  /**
   * The still-running process behind this row, if any.
   *
   * `null` is a restored row with no live shell — today's only case. A
   * non-null value means the pty survived whatever happened to the renderer
   * (a reload, a crash) and `hydrate()` should bind to it rather than mark
   * the row exited.
   */
  live: z
    .object({
      ptyId: z.string().min(1),
      pid: z.number().int().positive(),
      cols: z.number().int().positive(),
      rows: z.number().int().positive(),
      /**
       * The detector's current guess for this pty, so `hydrate()` can seed the
       * session list. `pty:activity` events fire on a CHANGE only — a renderer
       * that reloads mid-turn would otherwise show "unknown" until the agent's
       * next rung change, which for a long turn is minutes of a wrong glyph.
       * `null` means the detector has nothing to say (no marker set, or none
       * tracked yet).
       */
      activity: SessionActivitySchema.nullable().optional(),
      /**
       * The agent watcher's current guess for this pty (`claude`, `codex`, …,
       * or `null` when probed with nothing recognised running), so `hydrate()`
       * can seed `liveAgentId` immediately — `pty:agentChanged` only announces
       * changes.
       */
      agentId: z.string().nullable().optional(),
    })
    .nullable(),
  /**
   * Set when this session belongs to an older broker protocol version.
   * Derived at runtime by main when listing terminals from legacy brokers.
   */
  legacy: z.boolean().optional(),
});
export const TerminalListResponse = z.object({
  sessions: z.array(RestoredTerminalSession),
  broker: z
    .object({
      mode: z.enum(['broker', 'inproc']),
      reason: z.string().optional(),
    })
    .optional(),
});

export const TerminalSaveRequest = z.object({ session: TerminalSessionSchema });
/**
 * Close a session for good — which now *archives* it rather than erasing it.
 *
 * `reason` is what the renderer knows and main cannot infer: whether the user
 * pressed the `X` or the FAB collected a loop session a newer run superseded.
 * `'exited'` is never sent — that is main's own reading, taken from the pty's
 * exit, and the renderer does not reliably know. Optional so an older caller
 * (and every existing call site) still means `'closed'`.
 */
export const TerminalForgetRequest = z.object({
  sessionId: z.string().min(1),
  reason: z.enum(['closed', 'superseded']).optional(),
});
/** The full ordered id list, not a moved-from/moved-to pair — idempotent on replay. */
export const TerminalReorderRequest = z.object({ sessionIds: z.array(z.string().min(1)) });

/**
 * Read-only output tabs. Main mints every id, so the shape is exact: a renderer can only name one of these,
 * never a pty or a saved session.
 */
export const TerminalOutputId = z.string().regex(/^output-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
/** How a run ended; `null` while it is still going. */
const TerminalOutputEnd = z.object({ ok: z.boolean() });
export const TerminalOutputEntry = z.object({ session: TerminalSessionSchema, ended: TerminalOutputEnd.nullable() });
export type TerminalOutputEntry = z.infer<typeof TerminalOutputEntry>;
export const TerminalOutputListResponse = z.object({ outputs: z.array(TerminalOutputEntry) });
export const TerminalOutputRequest = z.object({ sessionId: TerminalOutputId });
/** `end` is the offset just past `text`, counted in UTF-16 units from the run's first character. */
export const TerminalOutputSnapshotResponse = z.object({ text: z.string(), end: z.number().int().nonnegative() });
export const TerminalOutputOpenedEvent = z.object({ session: TerminalSessionSchema });
export const TerminalOutputDataEvent = z.object({
  sessionId: TerminalOutputId,
  offset: z.number().int().nonnegative(),
  text: z.string(),
});
export type TerminalOutputDataEvent = z.infer<typeof TerminalOutputDataEvent>;
export const TerminalOutputEndedEvent = TerminalOutputEnd.extend({ sessionId: TerminalOutputId });

/** The envelope every terminal recovery op answers in — an error is a value, never a throw across IPC. */
const TerminalOpError = z.object({ ok: z.literal(false), kind: z.literal('error'), message: z.string() });

/** A session `terminal.recoverDetached` gave a row back to. */
export const DetachedSessionSchema = z.object({
  sessionId: z.string().min(1),
  title: z.string(),
  cwd: z.string().min(1),
  repoId: z.string().min(1),
  /** Running in a previous build's broker rather than the current one. */
  legacy: z.boolean(),
});
export const TerminalRecoverDetachedResponse = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    recovered: z.array(DetachedSessionSchema),
    /** Every pty the connected brokers hold, after recovery. */
    live: z.number().int().nonnegative(),
    /** How many of those run in a previous build's broker. */
    previousBuild: z.number().int().nonnegative(),
    /** Sessions another app owns on the shared broker, by owner: counted, never adopted (Phase 148 D.4). */
    otherApps: z.array(z.object({ app: z.string().min(1), count: z.number().int().positive() })).optional(),
  }),
  TerminalOpError,
]);
export const TerminalEndSessionsRequest = z.object({ sessionIds: z.array(z.string().min(1)).min(1) });
export const TerminalEndSessionsResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), ended: z.array(z.string().min(1)) }),
  TerminalOpError,
]);

// --- session history (Phase 67) ---------------------------------------------

/** Every archived session, newest first. */
export const SessionsHistoryResponse = z.object({ sessions: z.array(ClosedSessionSchema) });
export const SessionsTranscriptRequest = z.object({ sessionId: z.string().min(1) });
/**
 * Raw bytes, structured-cloned — `z.instanceof(Uint8Array)` exactly as
 * `PtySnapshotResponse` above. Base64 would cost a third more wire and two
 * copies for a payload that is a megabyte at the cap.
 */
export const SessionsTranscriptResponse = z.object({ bytes: z.instanceof(Uint8Array) });
/** `sessionId: null` means every record — see the channel's own doc. */
export const SessionsPurgeRequest = z.object({ sessionId: z.string().min(1).nullable() });
export const SessionsConversationIdRequest = z.object({ sessionId: z.string().min(1) });
export const SessionsConversationIdResponse = z.object({ conversationId: z.string().nullable() });

// --- notes (Phase 86 Theme F) -----------------------------------------------

/** Request notes for a specific repository, or all repositories when omitted. */
export const NotesListRequest = z
  .object({
    repoId: z.string().optional(),
  })
  .optional();

/** Saved notes returned from disk. */
export const NotesListResponse = z.object({
  notes: z.array(NoteSchema),
});

/** Persist one note to disk. */
export const NotesSaveRequest = z.object({
  note: NoteSchema,
});

/** Delete one note from disk. */
export const NotesDeleteRequest = z.object({
  id: z.string().min(1),
  repoId: z.string().optional(),
});

/** Rewrite one repository's manual order. */
export const NotesReorderRequest = z.object({
  repoId: z.string(),
  noteIds: z.array(z.string().min(1)),
});

// --- notes review + capture (Phase 113 Theme M) -----------------------------

export const ReviewGradeSchema = z.enum(['again', 'hard', 'good', 'easy']);
export type ReviewGrade = z.infer<typeof ReviewGradeSchema>;

/** One flashcard cut from a note. `id` is stable for the same note and front. */
export const ReviewCardSchema = z.object({
  id: z.string().min(1),
  noteId: z.string().min(1),
  front: z.string(),
  back: z.string(),
  /** Never graded yet. */
  isNew: z.boolean(),
});
export type ReviewCard = z.infer<typeof ReviewCardSchema>;

export const NotesReviewDueRequest = z.object({ repoId: z.string() });
export const NotesReviewDueResponse = z.object({
  /** Due now, most overdue first (new cards last). */
  cards: z.array(ReviewCardSchema),
  /** Every card the notebook's notes produce, due or not. */
  total: z.number().int().nonnegative(),
});

export const NotesReviewGradeRequest = z.object({
  repoId: z.string(),
  cardId: z.string().min(1),
  grade: ReviewGradeSchema,
});
export const NotesReviewGradeResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), nextDue: z.number().int().nonnegative() }),
  z.object({ ok: z.literal(false), reason: z.string() }),
]);

export const NotesCaptureRequest = z.object({ body: z.string().min(1) });
/** Where a capture went — never a path. */
export const NotesCaptureTargetSchema = z.enum(['mind', 'inbox']);
export const NotesCaptureResponse = z.object({
  ok: z.boolean(),
  target: NotesCaptureTargetSchema,
  noteId: z.string().optional(),
});

/**
 * Save an image or video into a note (Notes unit C). The bytes cross once, as a
 * structured-cloned `Uint8Array`; main sniffs their type (the `name` is a hint for
 * messages only), caps the size, names the file by content hash and answers the
 * `mstudio-file://notes/…` ref the note body embeds. Never a path.
 */
export const NotesSaveAssetRequest = z.object({
  noteId: z.string().regex(NOTE_ASSET_ID_RE),
  name: z.string().max(512).optional(),
  bytes: z.instanceof(Uint8Array),
});
export const NotesSaveAssetResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), ref: z.string(), media: z.enum(['image', 'video']) }),
  z.object({
    ok: z.literal(false),
    kind: z.enum(['unsupported', 'too-large', 'invalid', 'error']),
    message: z.string(),
  }),
]);

// --- prompts (Phase 110 Theme A) --------------------------------------------

/** The user library always; the repository's `.midnite/prompts/` too when `repoId` names one. */
export const PromptsListRequest = z.object({ repoId: z.string().min(1).optional() }).optional();
export const PromptsListResponse = z.object({
  templates: z.array(PromptTemplateEntrySchema),
  /** Files that could not be read, so one bad file never hides the rest. */
  problems: z.array(PromptTemplateProblemSchema),
});

/** A repo-scoped request must name the repository; a user-scoped one need not. */
const needsRepoId = <T extends z.ZodObject<{ scope: typeof PromptTemplateScopeSchema; repoId: z.ZodOptional<z.ZodString> }>>(schema: T) =>
  schema.refine((req) => req.scope !== 'repo' || req.repoId !== undefined, {
    message: 'a repo-scoped prompt request needs a repoId',
    path: ['repoId'],
  });

export const PromptsSaveRequest = needsRepoId(
  z.object({ scope: PromptTemplateScopeSchema, repoId: z.string().min(1).optional(), template: PromptTemplateSchema }),
);
/** The stored entry, as written (timestamps stamped). */
export const PromptsSaveResponse = GitOpResultOf(PromptTemplateEntrySchema);

export const PromptsDeleteRequest = needsRepoId(
  z.object({ scope: PromptTemplateScopeSchema, repoId: z.string().min(1).optional(), id: PromptTemplateIdSchema }),
);
export const PromptsDeleteResponse = GitOpResultSchema;

/** The newest `limit` commits reachable from HEAD in a repo's checkout (or one of its worktrees). */
export const PromptsHistoryRequest = z.object({
  repoId: z.string().min(1),
  worktreePath: z.string().optional(),
  limit: z.number().int().min(1).max(200).default(20),
});
export const PromptsHistoryResponse = GitOpResultOf(z.object({ commits: z.array(CommitSchema) }));

/**
 * The roster, plus what main could learn about it on this machine.
 *
 * One response rather than two channels: `installed` is a fact *about* these
 * objects, and a second round-trip would let the menu render a roster it has
 * no status for. `status` is keyed by id rather than positional, and may be
 * shorter than `agents` — an agent the probe could not answer for is simply
 * absent, which the renderer reads as "assume it works".
 */
export const AgentListResponse = z.object({
  agents: z.array(AgentDefinitionSchema),
  status: z.array(AgentStatusSchema).default([]),
  /** Where the probe stands; absent from an older main reads as `ready`. */
  probe: AgentProbeStateSchema.default('ready'),
});

/** Pushed by main whenever the probe starts, answers or fails — and answered by `agentRecheck`. */
export const AgentStatusEvent = z.object({
  status: z.array(AgentStatusSchema),
  probe: AgentProbeStateSchema,
});

// --- custom agents (Phase 154) -----------------------------------------------

export const AgentProfileListResponse = GitOpResultOf(z.object({ profiles: z.array(AgentProfileSchema) }));

/** `expectedUpdatedAt: null` means "new"; any other value must equal the stored `updatedAt` or the save conflicts. */
export const AgentProfileSaveRequest = z.object({
  profile: AgentProfileSchema,
  expectedUpdatedAt: z.number().int().nullable(),
});
export const AgentProfileSaveResponse = GitOpResultOf(
  z.discriminatedUnion('status', [
    z.object({ status: z.literal('saved'), profile: AgentProfileSchema }),
    z.object({ status: z.literal('conflict'), current: AgentProfileSchema }),
  ]),
);

export const AgentProfileDeleteRequest = z.object({ id: z.string().min(1) });
export const AgentProfileDeleteResponse = GitOpResultSchema;

export const AgentProfileExportRequest = z.object({ id: z.string().min(1) });
/** A `null` path means the save dialog was dismissed. */
export const AgentProfileExportResponse = GitOpResultOf(z.object({ path: z.string().nullable() }));

/** A `null` profile means the open dialog was dismissed. */
export const AgentProfileImportResponse = GitOpResultOf(z.object({ profile: AgentProfileSchema.nullable() }));

export const AgentProfilePrepareLaunchRequest = z.object({
  profileId: z.string().min(1),
  cwd: z.string().min(1),
  resume: z.boolean(),
  /** A first prompt typed with the agent (a companion skill hand-off); absent starts the agent bare. */
  prompt: z.string().max(20_000).optional(),
  /** `'headless'` types the base CLI's print mode with the prompt (a headless skill hand-off). Default interactive. */
  mode: z.enum(['interactive', 'headless']).optional(),
});
export const AgentProfilePrepareLaunchResponse = GitOpResultOf(
  z.object({ launchId: z.string(), line: z.string() }),
);

// --- councils (Phase 34) -----------------------------------------------------

export const CouncilListResponse = z.object({ councils: z.array(CouncilSchema) });
export const CouncilGetRequest = z.object({ id: z.string().min(1) });
export const CouncilGetResponse = z.object({ council: CouncilSchema.nullable() });

export const CouncilCreateRequest = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  /** A council the user accepted from `recommend` (Phase 133 Theme E); absent seeds the starter members. */
  members: z.array(CouncilMemberSchema).optional(),
  synthProvider: CouncilMemberProviderSchema.optional(),
  synthModel: z.string().min(1).optional(),
  /** A custom agent the synthesizer runs as (#1713); `synthProvider` is then its base. */
  synthAgentProfileId: CouncilAgentProfileIdSchema.optional(),
  /** Phase 134 Theme A: the synthesis type and its instructions; absent is brainstorm with the preset's own. */
  synthesisType: CouncilSynthesisTypeSchema.optional(),
  synthInstructions: z.string().max(COUNCIL_SYNTH_INSTRUCTIONS_MAX).optional(),
});
export const CouncilCreateResponse = GitOpResultOf(CouncilSchema);

export const CouncilUpdateMembersRequest = z.object({
  id: z.string().min(1),
  members: z.array(CouncilMemberSchema),
  synthProvider: CouncilMemberProviderSchema,
  /** Absent clears it back to the CLI's default. */
  synthModel: z.string().min(1).optional(),
  /** Absent seats the synthesizer back on `synthProvider` itself (#1713). */
  synthAgentProfileId: CouncilAgentProfileIdSchema.optional(),
  /** Phase 134 Theme A. Absent keeps the council's current type. */
  synthesisType: CouncilSynthesisTypeSchema.optional(),
  /** Absent clears it back to the preset's own instructions. */
  synthInstructions: z.string().max(COUNCIL_SYNTH_INSTRUCTIONS_MAX).optional(),
});
export const CouncilUpdateMembersResponse = GitOpResultOf(CouncilSchema);

export const CouncilRemoveRequest = z.object({ id: z.string().min(1) });
export const CouncilRemoveResponse = GitOpResultSchema;

export const CouncilRunStartRequest = z.object({
  councilId: z.string().min(1),
  prompt: z.string().min(1),
});
export const CouncilRunStartResponse = GitOpResultOf(CouncilRunSchema);

export const CouncilRunGetRequest = z.object({ runId: z.string().min(1) });
export const CouncilRunGetResponse = z.object({ run: CouncilRunSchema.nullable() });

export const CouncilRunListRequest = z.object({ councilId: z.string().min(1) });
export const CouncilRunListResponse = z.object({ runs: z.array(CouncilRunSchema) });

export const CouncilRunSkipMemberRequest = z.object({
  runId: z.string().min(1),
  memberId: z.string().min(1),
});
export const CouncilRunSkipMemberResponse = GitOpResultSchema;

export const CouncilRunRetryMemberRequest = z.object({
  runId: z.string().min(1),
  memberId: z.string().min(1),
});
export const CouncilRunRetryMemberResponse = GitOpResultSchema;

/** Stop every live member and the synthesis of a run's latest turn (Phase 133 Theme A). */
export const CouncilRunCancelRequest = z.object({ runId: z.string().min(1) });
export const CouncilRunCancelResponse = GitOpResultSchema;

/** A follow-up turn on a settled thread (Phase 133 Theme D). */
export const CouncilRunContinueRequest = z.object({
  runId: z.string().min(1),
  prompt: z.string().min(1),
});
export const CouncilRunContinueResponse = GitOpResultOf(CouncilRunSchema);

/** Ask a small, fast model for a council to start from (Phase 133 Theme E). */
export const CouncilRecommendRequest = z.object({
  name: z.string().min(1).max(120),
  brief: z.string().max(2_000).optional(),
  /** The providers installed here, in the order to try them; absent tries every council provider. */
  providers: z.array(CouncilMemberProviderSchema).optional(),
  /** The most members to propose: the member cap (Phase 134 Theme D/F); absent is 5. */
  maxMembers: z.number().int().min(COUNCIL_MIN_MEMBERS).max(COUNCIL_PRO_MEMBERS).optional(),
  /** The catalogue models each provider may use; a model outside them is dropped. */
  models: z.array(CouncilAvailableProviderSchema).max(8).optional(),
});
export const CouncilRecommendResponse = GitOpResultOf(CouncilRecommendationSchema);

/** "Generate with AI" for a Custom council (Phase 134 Theme E). */
export const CouncilGenerateRequest = z.object({
  name: z.string().min(1).max(120),
  /** The prompt or brief the council is for. */
  topic: z.string().max(2_000).optional(),
  count: z.number().int().min(COUNCIL_MIN_MEMBERS).max(COUNCIL_PRO_MEMBERS),
  /** The installed providers, fastest first, and the catalogue models each may use. */
  providers: z.array(CouncilAvailableProviderSchema).min(1).max(8),
});
export const CouncilGenerateResponse = GitOpResultOf(CouncilGeneratedSchema);

// --- FAB loop runs (Phase 35) ------------------------------------------------

export const LoopRunsListResponse = z.object({ runs: z.array(LoopRunRecordSchema) });

/**
 * The renderer announces a run it has just started. Main mints the record —
 * `id`, `startedAt`, `status: 'running'` — so a clock skewed renderer cannot
 * write history, and remembers `sessionId → run` so the pty's own exit
 * finalises the record even if the renderer is gone by then.
 */
export const LoopRunStartRequest = z.object({
  loopId: z.string().min(1),
  sessionId: z.string().min(1),
  composedPrompt: z.string().min(1),
  checkedModifierIds: z.array(z.string().min(1)),
  /**
   * Which Claude the run was launched on. Optional because it is not derivable
   * from `composedPrompt` — the model is a `--model` flag, not a sentence — and
   * a renderer that predates the picker sends none.
   */
  model: LoopModelSchema.optional(),
  /** Set by *Fix with agent*: the fingerprint of the one finding the run is scoped to. */
  findingFingerprint: z.string().min(1).optional(),
  /**
   * Phase 94 Theme B: the repository the run works in and the `TestSuite.id` its Check runs when the
   * iteration ends. An id, never a path or a command — main resolves the checkout and the suite from
   * its own state, and refuses a suite the trust store has not granted. Absent: no Check.
   */
  repoId: z.string().min(1).optional(),
  verifySuiteId: z.string().min(1).optional(),
  /**
   * The session's working directory, so a Check can say `unavailable` for a run that worked outside the
   * checkout it runs in. Compared, never executed in.
   */
  cwd: z.string().min(1).optional(),
});
export const LoopRunStartResponse = GitOpResultOf(LoopRunRecordSchema);

/**
 * Keyed by sessionId, not runId: the FAB tab knows its session across
 * remounts (it is persisted ui state) but would have to re-learn a runId.
 * Stopping a session with no running record is `ok` — the run may have
 * exited naturally a beat earlier, and that is not an error worth surfacing.
 */
export const LoopRunStopRequest = z.object({ sessionId: z.string().min(1) });
export const LoopRunStopResponse = GitOpResultSchema;

// --- the loop driver (Phase 94 Theme C) ------------------------------------------

export const LoopDriverArmRequest = LoopDriverArmRequestSchema;
export const LoopDriverArmResponse = GitOpResultOf(LoopDriverStateSchema);
export const LoopDriverDisarmRequest = LoopDriverDisarmRequestSchema;
export const LoopDriverDisarmResponse = GitOpResultSchema;
export const LoopDriverStateResponse = GitOpResultOf(LoopDriverStateResponseSchema);

// --- runs: the four ledgers as one list (Phase 94 Theme D) --------------------------

export const RunsListRequest = RunsListRequestSchema;
export const RunsListResponse = GitOpResultOf(RunsListResultSchema);
export const RunsGetRequest = RunsGetRequestSchema;
export const RunsGetResponse = GitOpResultOf(RunDetailSchema);
export const RunsFootprintRequest = RunsGetRequestSchema;
export const RunsFootprintResponse = GitOpResultOf(RunFootprintSchema);

export const ClaudeInfoResponse = ClaudeInfoSchema;

// --- privacy: local history and at-rest note (Phase 115 Theme B) -------------

/** What "Clear all local history" would delete: the blast radius the confirm dialog shows. */
export const PrivacyHistoryStatsResponse = z.object({
  files: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
});
export const PrivacyHistoryClearResponse = z.object({
  removedFiles: z.number().int().nonnegative(),
  removedBytes: z.number().int().nonnegative(),
});
/** `fdesetup status`, read without admin: `unknown` when the probe could not run. */
export const PrivacyFileVaultResponse = z.object({ status: z.enum(['on', 'off', 'unknown']) });

// --- Settings ▸ Permissions: live macOS grants (Phase 2 Theme B) -------------

/** The grants the page lists. `automation`, `files` and `notifications` have no read that never prompts. */
export const MacPermissionIdSchema = z.enum([
  'screen',
  'microphone',
  'camera',
  'accessibility',
  'fullDisk',
  'automation',
  'files',
  'notifications',
]);
export type MacPermissionId = z.infer<typeof MacPermissionIdSchema>;
/** `unchecked`: macOS offers no read that does not itself raise the prompt, so none is attempted. */
export const MacPermissionStateSchema = z.enum([
  'granted',
  'denied',
  'not-determined',
  'restricted',
  'unknown',
  'unchecked',
]);
export type MacPermissionState = z.infer<typeof MacPermissionStateSchema>;
export const PermissionRow = z.object({
  id: MacPermissionIdSchema,
  state: MacPermissionStateSchema,
  checkedAt: z.number().int().nonnegative(),
  /** The System Settings pane's `x-apple.systempreferences:` URL. */
  paneUrl: z.string(),
  /** Whether `tccutil reset` has a service for this row. */
  resettable: z.boolean(),
});
export const PermissionsStatusResponse = z.object({
  /** False off macOS: every row is `unknown` and the page says so. */
  supported: z.boolean(),
  /** The bundle id a reset targets; shown in the confirm so the blast radius is explicit. */
  bundleId: z.string(),
  rows: z.array(PermissionRow),
});
export const PermissionsPaneRequest = z.object({ id: MacPermissionIdSchema });
export const PermissionsResetRequest = z.object({ id: MacPermissionIdSchema });

// --- feature toggles: a switched-off feature's data (Phase 135 Theme F) -------

export const FeatureDataRequest = z.object({
  feature: z.enum(FEATURE_TOGGLE_IDS as [FeatureToggleId, ...FeatureToggleId[]]),
});
/** One file or folder under userData that a feature keeps, as it is on disk now. Absent ones are left out. */
export const FeatureDataFileSchema = z.object({ path: z.string(), bytes: z.number().int().nonnegative() });
export const FeatureDataDescribeResponse = z.object({ files: z.array(FeatureDataFileSchema) });
/** `ok:false` while the feature is still on, or when a move to the Trash failed part way. */
export const FeatureDataDeleteResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), removedFiles: z.number().int().nonnegative(), removedBytes: z.number().int().nonnegative() }),
  z.object({ ok: z.literal(false), kind: z.literal('error'), message: z.string() }),
]);
/**
 * Update runs to completion in main; chunks stream on the event channel while
 * it does. Failures resolve — the settings page renders them like any other.
 */
export const ClaudeUpdateResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), exitCode: z.number().int() }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export const ClaudeUpdateDataEvent = z.object({ chunk: z.string() });
export const AgentRevealPathRequest = z.object({ path: z.string().min(1) });
export const AgentRevealPathResponse = z.object({ ok: z.boolean(), message: z.string().optional() });

// --- read-only filesystem (Phase 16) ----------------------------------------
// Scoped, relative paths only: the renderer never names an absolute path, and
// main confines every join to the scope's root (repo checkout or ~/.claude).

/** Exported: Theme C's dir-stats and reveal-in-Finder reads are repo-scoped
 *  reads with no `claude-home` arm, so they reuse this shape directly rather
 *  than `FsListDirRequest`'s wider discriminated union. */
export const FsRepoScope = z.object({
  scope: z.literal('repo'),
  repoId: z.string().min(1),
  /** A linked worktree's checkout; omitted means the main worktree. */
  worktreePath: z.string().optional(),
  /** POSIX-relative from the scope root; empty string is the root itself. */
  relPath: z.string(),
});
const FsClaudeScope = z.object({
  scope: z.literal('claude-home'),
  relPath: z.string(),
});

export const FsListDirRequest = z.discriminatedUnion('scope', [FsRepoScope, FsClaudeScope]);
export const FsListDirResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), entries: z.array(FsEntrySchema) }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);

export const FsReadFileRequest = z.discriminatedUnion('scope', [FsRepoScope, FsClaudeScope]);
/**
 * `binary` and `too-large` are outcomes, not errors: the preview renders each
 * as a fallback card. Only a jail rejection or a read failure is `error`.
 */
export const FsReadFileResponse = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    content: z.string(),
    size: z.number().int().nonnegative(),
    /** So a later save can prove the file has not moved underneath it. */
    version: FsVersionSchema,
  }),
  z.object({ kind: z.literal('binary'), size: z.number().int().nonnegative() }),
  z.object({ kind: z.literal('too-large'), size: z.number().int().nonnegative() }),
  z.object({ kind: z.literal('error'), message: z.string() }),
]);

/** Likewise the whole order, so a dropped message cannot leave a half-applied swap. */
export const RepoReorderRequest = z.object({ repoIds: z.array(z.string().min(1)) });

// --- writable filesystem (Phase 24) -----------------------------------------
// Repo scope only, built on `FsWriteScopeSchema` rather than `FsRepoScope`'s
// `scope` union — `claude-home` cannot be expressed here, so a write into
// `~/.claude` fails zod parsing before any handler runs. Every response is a
// plain `GitOpResult` through `handleOp`, per the repo's "never throws, a bad
// outcome is data" rule; a stale write arrives as `{ok:false, kind:'error',
// code:'stale-write'}` rather than a fs-shaped failure arm of its own.

const FsWriteScopeBase = z.object({
  scope: FsWriteScopeSchema,
  repoId: z.string().min(1),
  /** A linked worktree's checkout; omitted means the main worktree. */
  worktreePath: z.string().optional(),
});

/**
 * A relative path naming a write's own target. Non-empty and NUL-free at the
 * schema level — real path safety (traversal, symlinks, `.git/`) is entirely
 * `fs-scope-write.ts`'s job, so there is exactly one place that logic lives;
 * this is shape validation only, and "empty string is the root" (as reads
 * allow) makes no sense for a write, since nothing here can write the root.
 */
const FsWriteRelPath = z
  .string()
  .min(1)
  .refine((s) => !s.includes('\0'), 'relPath must not contain NUL');

const FsWriteRepoScope = FsWriteScopeBase.extend({ relPath: FsWriteRelPath });

export const FsWriteFileRequest = FsWriteRepoScope.extend({
  content: z.string(),
  /** The `FsVersion` the caller last read. Main refuses when `fstat` disagrees. */
  expectedVersion: FsVersionSchema,
});

export const FsCreateRequest = FsWriteRepoScope.extend({
  kind: z.enum(['file', 'directory']),
});

/** Cross-directory moves are in scope; the UI only offers same-directory rename today. */
export const FsRenameRequest = FsWriteScopeBase.extend({
  fromRelPath: FsWriteRelPath,
  toRelPath: FsWriteRelPath,
});

export const FsDeleteRequest = FsWriteRepoScope;

/**
 * A directory's file count and total bytes, for the delete confirm's blast
 * radius. `FsRepoScope`, not `FsWriteRepoScope` — this never touches disk. The
 * uncommitted half of the blast radius is joined client-side against the
 * status cache the tree already holds; main only counts what the filesystem
 * itself knows.
 */
export const FsDirStatsRequest = FsRepoScope;
export const FsDirStatsResponse = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    fileCount: z.number().int().nonnegative(),
    totalBytes: z.number().int().nonnegative(),
    /** The walk stopped at `FS_DIR_STATS_WALK_CAP` — the counts are a floor, not exact. */
    truncated: z.boolean(),
  }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);

/** Reveal a repo-scoped path in the OS file manager. See `CHANNELS.shellShowItemInFolder`. */
export const ShowItemInFolderRequest = FsRepoScope;

/**
 * Find in files (Phase 24 Theme E): `git grep` over the checkout, repo scope
 * only — there is no `claude-home` arm, unlike `FsRepoScope`, because a
 * search has no `relPath` to be widened by. `caseSensitive`/`wholeWord`
 * default the way most code search does: case-insensitive, whole-word off.
 */
export const FsSearchRequest = z.object({
  repoId: z.string().min(1),
  worktreePath: z.string().optional(),
  query: z.string().min(1),
  mode: FsSearchModeSchema.default('fixed'),
  caseSensitive: z.boolean().default(false),
  wholeWord: z.boolean().default(false),
});
export const FsSearchResponse = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    matches: z.array(GrepMatchSchema),
    /** Hit `FS_SEARCH_MAX_MATCHES` after parsing — the list is a floor, not exact. */
    truncated: z.boolean(),
  }),
  /** Most commonly a malformed regex in `mode: 'regex'` — surfaced verbatim from git. */
  z.object({ ok: z.literal(false), message: z.string() }),
]);
/** Mirrors `OpenExternalResponse` — a hand-off outcome, not a `GitOpResult`. */
export const ShowItemInFolderResponse = z.object({
  ok: z.boolean(),
  message: z.string().optional(),
});

export const FsListFilesRequest = z.object({
  repoId: z.string().min(1),
  worktreePath: z.string().optional(),
});

export const FsListFilesResponse = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    files: z.array(z.string()),
    truncated: z.boolean(),
  }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);

// --- system metrics (Phase 18) ---------------------------------------------

export const MetricsStartRequest = z.object({
  intervalMs: z.number().int().min(METRICS_MIN_INTERVAL_MS).max(METRICS_MAX_INTERVAL_MS),
  /**
   * Read disk capacity on this tick regardless of the usual coarse schedule.
   * The flyout's gauge is the one surface that shows a figure precise enough
   * for staleness to be visible, so opening it forces a fresh `statfs`.
   */
  freshDisk: z.boolean().optional(),
});

export const MetricsSampleEvent = MetricSampleSchema;

// --- repo diagnostics (Phase 18) -------------------------------------------
// A `repoId` and nothing else on every request. The command is never sent from
// the renderer *except* on `trust`, where it is the thing being approved — and
// even there main re-derives the candidate list and refuses a command it did
// not itself propose. See diag-handlers.ts.

export const DiagTrustStatusRequest = RepoId;
export const DiagTrustStatusResponse = DiagnosticsTrustStatusSchema;

/**
 * Approve one command for one repository.
 *
 * The command travels on this call because the user is approving *that exact
 * command* — a grant recorded against anything looser would bless a value the
 * prompt never showed. Main still validates it against its own detector output
 * before storing, so this is a confirmation, not an instruction.
 */
export const DiagTrustRequest = RepoId.extend({ command: DiagnosticsCommandSchema });
export const DiagTrustResponse = DiagnosticsTrustStatusSchema;

export const DiagUntrustRequest = RepoId;
export const DiagUntrustResponse = DiagnosticsTrustStatusSchema;

/** Detection reads the filesystem and runs nothing. Safe before any grant. */
export const DiagDetectRequest = RepoId;
export const DiagDetectResponse = z.object({
  candidates: z.array(DiagnosticsCandidateSchema),
});

export const DiagRunRequest = RepoId;
export const DiagRunResponse = DiagnosticsRunSchema;

// --- onboarding kit scaffold (Phase 49) ------------------------------------

/** Reads the template tree and the target repo. Writes nothing. */
export const ScaffoldPlanRequest = RepoId;
export const ScaffoldPlanResponse = GitOpResultOf(ScaffoldPlanSchema);

export const ScaffoldApplyRequest = RepoId.extend({
  paths: z.array(z.string().min(1)),
});
export const ScaffoldApplyResponse = GitOpResultOf(ScaffoldApplyResultSchema);

export const InstallUserSkillsRequest = z.object({}).prefault({});
export type InstallUserSkillsRequest = z.infer<typeof InstallUserSkillsRequest>;
export const InstallUserSkillsResponse = GitOpResultOf(InstallUserSkillsResultSchema);

/**
 * The open repo's own agent skills (`<.claude|.agents|.codex>/skills/<name>/SKILL.md`).
 * `agentId` picks which convention directory wins a name present in more
 * than one — the agent the caller is about to launch reads its own first.
 */
export const ListRepoSkillsRequest = RepoId.extend({ agentId: z.string().min(1).optional() });
export const ListRepoSkillsResponse = GitOpResultOf(RepoSkillListSchema);

/**
 * Every skill the Loops composer's skill field can suggest: the app's bundled
 * kit, the active repo's own skills (when `repoId` names an open repo) and the
 * user's `~/.claude/skills`, merged and de-duplicated by name.
 */
export const ListKnownSkillsRequest = z.object({ repoId: z.string().min(1).optional() });
export const ListKnownSkillsResponse = GitOpResultOf(KnownSkillListSchema);

// --- repository statistics (Phase 19) --------------------------------------

/**
 * `repoId` only, never a path — the `forge-handlers.ts` rule. Main resolves the
 * checkout itself, so the renderer cannot point the traversal somewhere else.
 */
export const StatsSummaryRequest = RepoId.extend({
  window: StatsWindowSchema.default('90d'),
  /**
   * `--numstat` is the expensive half of the traversal: it makes git diff every
   * commit rather than just read commit objects. A board with no churn widget
   * on it should not pay for one, so the caller opts in.
   */
  withChurn: z.boolean().default(false),
});
export const StatsSummaryResponse = RepoStatsSchema;

// --- repository tests (Phase 19) --------------------------------------------
// A `repoId` on every request; `run`/`trust` also carry a `suiteId`, never a
// command. Main re-discovers and re-derives the argument vector itself — the
// same rule diagnostics enforces for `diagRun` — so the renderer can never
// name what gets executed.

/** Runs nothing — reads package.json/moon.yml and config-file presence only. */
export const TestsDiscoverRequest = RepoId;
export const TestsDiscoverResponse = TestDiscoverySchema;

export const TestsTrustStatusRequest = RepoId.extend({ suiteId: z.string().min(1) });
export const TestsTrustStatusResponse = TestTrustStatusSchema;

/**
 * `fingerprint` is the suite's command fingerprint as the trust prompt showed
 * it. Main re-discovers, finds the suite by id, and only records the grant if
 * the live fingerprint still matches — the `isProposedCommand` check, reused
 * for a suite instead of a proposed linter.
 */
export const TestsTrustRequest = RepoId.extend({
  suiteId: z.string().min(1),
  fingerprint: z.string().min(1),
});
export const TestsTrustResponse = TestTrustStatusSchema;

export const TestsUntrustRequest = RepoId.extend({ suiteId: z.string().min(1) });
export const TestsUntrustResponse = TestTrustStatusSchema;

export const TestsRunRequest = RepoId.extend({ suiteId: z.string().min(1) });
export const TestsRunResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), runId: z.string().min(1) }),
  z.object({ ok: z.literal(false), reason: z.string() }),
]);

export const TestsCancelRequest = z.object({ runId: z.string().min(1) });

export const TestsOutputEvent = z.object({ runId: z.string().min(1), chunk: z.string() });
export const TestsResultEvent = z.object({
  runId: z.string().min(1),
  suiteId: z.string().min(1),
  result: TestRunResultSchema,
});

// --- window chrome ---------------------------------------------------------

/** Payload-free one-way IPC — renderer calls `send(channel)` with no body. */
export const SendVoidSchema = z.void();

export const WindowStateSchema = z.object({
  maximized: z.boolean(),
  fullScreen: z.boolean(),
  focused: z.boolean(),
});

/** `true` bypasses the HTTP cache; omitted/`false` is an ordinary reload. */
export const WindowReloadRequest = z.boolean().optional();

/** Phase 91 Theme D: the lock screen's main-side state. */
export const LockSetRequest = z.boolean();
export const LockStateSchema = z.object({ locked: z.boolean(), hasPasscode: z.boolean() });
/** A numeric passcode to set, or `null` to clear it. */
export const LockSetPasscodeRequest = z.string().regex(/^\d{4,12}$/).nullable();
export const LockVerifyRequest = z.string().min(1).max(64);

/** Electron `setBackgroundColor` — `#rrggbb` only. */
export const WindowSetBackgroundRequest = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** The host window's own zoom (Phase 32 Theme G) — see `windowZoom`'s channel comment. */
export const WindowZoomRequest = z.object({ action: z.enum(['in', 'out', 'reset']) });

// --- multi-window (Phase 55) -------------------------------------------------

export const WindowDetachRequest = z.object({ role: WindowRoleSchema });
export const WindowDockRequest = z.object({ role: WindowRoleSchema });
export const WindowListResponse = z.array(WindowDescriptorSchema);
export const WindowFocusRoleRequest = z.object({ role: WindowRoleSchema });
export const WindowsChangedEvent = z.object({ windows: z.array(WindowDescriptorSchema) });

/**
 * Phase 84 Theme D: a window telling main which repo it is showing right now
 * — `null` while none is selected (a fresh popout, `EmptyWorkspace`, a
 * global view). Sent on mount and on every `selectedRepoId` change; main
 * keeps only the latest per sender, so `listWindows()` can report it back
 * honestly instead of the hardcoded `repoId: null` every descriptor carried
 * before this.
 */
export const WindowReportRepoRequest = z.object({ repoId: z.string().nullable() });

/**
 * A cross-window sync message (Theme E). `payload` is intentionally
 * unstructured: it mirrors whatever slice of `ui-store`/`appearance-store`/
 * `browser-store` the sending renderer already validated against its own
 * zod-less zustand shape, and both endpoints are equally-trusted renderer
 * processes of this same app — not a security boundary the way a git-command
 * argument or a filesystem path is. `origin` is a per-renderer-lifetime
 * random id (not Electron's numeric window id), so the same value works
 * whether the message arrived via this relay or via `BroadcastChannel`.
 */
export const WindowRelayMessage = z.object({
  id: z.string().min(1),
  origin: z.string().min(1),
  /*
    The last four are page-selection slices (Theme H, plus `sessions` in
    Phase 67 Theme F) — which run Actions has open, which file the Explorer
    has open, which tabs the Changes workbench holds, which closed session
    Sessions has open. They exist because a PAGE popout duplicates rather
    than moves, so the same view can be live in two windows and its selection
    is the one thing that then visibly drifts. `broadcast-sync.ts` is the
    authority on what each payload carries and on why view *furniture* is not
    in this list.
  */
  kind: z.enum([
    'ui',
    'appearance',
    'browser',
    'theme',
    'watch',
    'actions',
    'files',
    'workbench',
    'notes',
    'sessions',
    /*
      Phase 81 Theme B: a companion running in a popout has no docked view of
      its own to change, so it relays the intent to the main window over this
      same transport rather than acting on its own store (the "second copy
      nobody can see" bug Finding 4 warns about). `payload` carries
      `{ action: CompanionIntent, replyTo: string }` outbound and
      `{ result: { ok: boolean; say: string }, replyTo: string }` on the way
      back — a request/reply pair layered on a fire-and-forget transport,
      correlated by `replyTo` rather than a new IPC channel. See
      `features/companion/navigate.ts`, which owns both the encoding and the
      pending-reply map (`use-window-sync.ts`'s module doc names
      `broadcast-sync.ts` as the authority for every other kind; this one is
      the exception, kept beside the navigation logic that both ends share).
    */
    'companion',
  ]),
  payload: z.record(z.string(), z.unknown()),
});

export const PtySubscribeRequest = z.object({ ptyId: z.string().min(1) });
export const PtyUnsubscribeRequest = z.object({ ptyId: z.string().min(1) });

// --- browser (Phase 32) -----------------------------------------------------

export const BrowserCreateRequest = z.object({
  tabId: z.string().min(1),
  url: z.string().min(1),
});
export const BrowserCreateResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export const BrowserCloseRequest = z.object({ tabId: z.string().min(1) });
export const BrowserNavigateRequest = z.object({
  tabId: z.string().min(1),
  url: z.string().min(1),
});
export const BrowserBackRequest = z.object({ tabId: z.string().min(1) });
export const BrowserForwardRequest = z.object({ tabId: z.string().min(1) });
export const BrowserReloadRequest = z.object({ tabId: z.string().min(1) });
export const BrowserStopRequest = z.object({ tabId: z.string().min(1) });
export const BrowserSetBoundsRequest = z.object({
  tabId: z.string().min(1),
  bounds: BrowserBoundsSchema,
});
export const BrowserSetVisibleRequest = z.object({
  tabId: z.string().min(1),
  visible: z.boolean(),
});
export const BrowserActivateRequest = z.object({ tabId: z.string().min(1) });
export const BrowserDevtoolsRequest = z.object({
  tabId: z.string().min(1),
  mode: z.enum(['detach', 'embed']).default('detach'),
});
export const BrowserFindRequest = z.object({
  tabId: z.string().min(1),
  text: z.string().min(1),
  forward: z.boolean().default(true),
});
export const BrowserFindStopRequest = z.object({ tabId: z.string().min(1) });
/** No payload: clears the whole `persist:browser` partition's storage and cache. */
export const BrowserClearDataResponse = GitOpResultSchema;
/**
 * An absolute zoom factor (Theme G), not a delta — the renderer already owns
 * per-origin persistence, so a delta channel would make main the source of
 * truth for state only the renderer keeps. `0.25..5` mirrors Chromium's own
 * `webContents.setZoomFactor` clamp.
 */
export const BrowserZoomRequest = z.object({
  tabId: z.string().min(1),
  factor: z.number().min(0.25).max(5),
});

/** Phase 84 Theme F — "Keep awake", the per-tab discard opt-out. */
export const BrowserSetKeepAwakeRequest = z.object({
  tabId: z.string().min(1),
  keepAwake: z.boolean(),
});

/** Phase 84 Theme F — the idle-discard threshold; `0` disables discard. */
export const BrowserSetDiscardMsRequest = z.object({
  ms: z.number().int().min(0),
});

/**
 * One loopback port to probe (Phase 71 Theme C).
 *
 * `1..65535` is not decoration: it is half of what stops this channel being a
 * scanner, the other half being the hard-coded `127.0.0.1` in the handler. A
 * payload outside the range fails here, at the boundary, rather than in a
 * handler someone could later "fix".
 */
export const BrowserDevServerProbeRequest = z.object({
  port: z.number().int().min(1).max(65535),
});
/** Whether the connection was accepted inside the deadline. Never an error — a refusal is the answer. */
export const BrowserDevServerProbeResponse = z.object({ listening: z.boolean() });

/** Phase 117 Theme B — user response to an in-tab permission prompt. */
export const BrowserPermissionResponseRequest = z.object({
  requestId: z.string().min(1),
  decision: z.enum(['allow', 'deny', 'dismiss']),
});

/** Phase 117 Theme B — list remembered site permissions. */
export const BrowserPermissionsListResponse = z.array(BrowserPermissionRecordSchema);

/** Phase 117 Theme B — revoke one remembered site permission. */
export const BrowserPermissionRevokeRequest = z.object({
  origin: z.string().min(1),
  permission: z.string().min(1),
});

/** Phase 117 Theme B — toggle spellcheck on the browser partition. */
export const BrowserSetSpellcheckRequest = z.object({
  enabled: z.boolean(),
});

/**
 * Phase 117 Theme C — the site-safety switches main needs, pushed on mount and on change.
 * `allowProceed` (Settings ▸ Browser, default off) unlocks "proceed for this session" on a
 * certificate or known-bad interstitial; `feeds` (Settings ▸ Privacy, every one default off)
 * are the reputation feeds main may pull. Off means no request leaves for that feed.
 */
export const BrowserSetSiteSafetyRequest = z.object({
  allowProceed: z.boolean(),
  feeds: z.object({ urlhaus: z.boolean(), openphish: z.boolean() }),
});

/**
 * Phase 117 Theme C — "proceed for this session" on an interstitial. Main honours it only when
 * `allowProceed` is on and the URL is the one that tab's interstitial refused; the bypass lasts
 * until the app quits and covers that host only.
 */
export const BrowserProceedSiteRequest = z.object({
  tabId: z.string().min(1),
  url: z.string().url(),
});

/** Phase 117 Theme D — downloads opt-in; `folder` empty means the default quarantine folder. */
export const BrowserSetDownloadsRequest = z.object({
  enabled: z.boolean(),
  folder: z.string().max(1024).optional(),
});

/** Phase 117 Theme D — answer to a `download-request` confirm. */
export const BrowserDownloadResponseRequest = z.object({
  requestId: z.string().min(1),
  decision: z.enum(['allow', 'deny']),
});

/** Phase 117 Theme E — the four protection switches. */
export const BrowserSetPrivacyRequest = z.object({
  blockTrackers: z.boolean(),
  blockThirdPartyCookies: z.boolean(),
  trimReferrer: z.boolean(),
  reduceUserAgent: z.boolean(),
});

/** Phase 117 Theme G — start an agent session on a tab, with the origins it may use. */
export const BrowserAgentStartRequest = z.object({
  tabId: z.string().min(1),
  goal: z.string().min(1).max(500),
  allowlist: z.array(z.string().min(1).max(2048)).min(1).max(32),
});
export const BrowserAgentStartResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), state: BrowserAgentSessionStateSchema }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export const BrowserAgentStopRequest = z.object({ sessionId: z.string().min(1) });
export const BrowserAgentToolRequest = z.object({ sessionId: z.string().min(1), call: BrowserAgentToolCallSchema });
/** Page content only ever as `UntrustedPageContent` — `browser-agent-boundary.test.ts` walks this. */
export const BrowserAgentToolResponse = BrowserAgentToolResultSchema;
export const BrowserAgentRespondRequest = z.object({
  sessionId: z.string().min(1),
  pendingId: z.string().min(1),
  decision: z.enum(['allow', 'deny']),
});
/** Phase 117 Theme G — the ClickFix bar's one-click clear. */
export const BrowserClipboardClearRequest = z.object({ tabId: z.string().min(1) });
export const BrowserSetClipboardWatchRequest = z.object({ enabled: z.boolean() });

/** Phase 117 Theme E — allow (or re-protect) one site's third-party traffic. */
export const BrowserTrackerSiteExceptionRequest = z.object({
  host: z.string().min(1).max(253),
  allow: z.boolean(),
});

export const BrowserEventPayload = BrowserEventSchema;

export type BrowserEventPayloadType = z.infer<typeof BrowserEventPayload>;
export type BrowserNavErrorType = z.infer<typeof BrowserNavErrorSchema>;

// --- third-party apps rail (Phase 83 Themes A/B) ----------------------------

export const WebAppsEnableRequest = z.object({ id: WebAppIdSchema });
export const WebAppsEnableResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export const WebAppsDisableRequest = z.object({ id: WebAppIdSchema });
/** Reuses `BrowserBoundsSchema` — the same CSS-pixel rect shape, scaled the same way in main. */
export const WebAppsSetBoundsRequest = z.object({
  id: WebAppIdSchema,
  bounds: BrowserBoundsSchema,
});
/**
 * Which enabled app the flyout shows on top (Theme C) — mirrors
 * `BrowserActivateRequest`, except `id` is nullable: `null` means "nothing is
 * active," which is what the flyout closing with no app taking its place
 * sends, so main hides whichever app's view the flyout was last showing
 * rather than leaving a native view floating over the window with no React
 * chrome left to explain it.
 */
export const WebAppsActivateRequest = z.object({ id: WebAppIdSchema.nullable() });

/**
 * Web-app sign-ins (Phase 113 Theme J slice 3) — which `persist:app-<id>` partitions hold cookies,
 * listed by the Vault. `available: false` (with the reason as a sentence) where the answering process
 * cannot see the partitions: the standalone Vault runs under its own userData, so the sign-ins it
 * would list live in Midnite Studio's. Metadata only — see `WebAppSignInSchema`.
 */
export const WebAppsSignInsRequest = z.object({});
export const WebAppsSignInsResponse = z.object({
  available: z.boolean(),
  reason: z.string().optional(),
  apps: z.array(WebAppSignInSchema),
});
/** Sign out of one web app: clear that one partition's storage and cache. Nothing else is touched. */
export const WebAppsSignOutRequest = z.object({ id: WebAppIdSchema });
export const WebAppsSignOutResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);

// --- watch -----------------------------------------------------------------

export const RebaseStartRequest = RepoId.extend({
  targetRef: SafeRefString,
  plan: RebaseSequencePlanSchema,
});
export const RebaseStartResponse = GitOpResultSchema;

export const RebaseContinueRequest = RepoId;
export const RebaseContinueResponse = GitOpResultSchema;

export const RebaseAbortRequest = RepoId;
export const RebaseAbortResponse = GitOpResultSchema;

export const RebaseSkipRequest = RepoId;
export const RebaseSkipResponse = GitOpResultSchema;

export const RebaseStatusStateSchema = z.object({
  inProgress: z.boolean(),
  currentStep: z.number().int().optional(),
  totalSteps: z.number().int().optional(),
  headSha: z.string().optional(),
  ontoSha: z.string().optional(),
  pausedReason: z.enum(['conflict', 'edit', 'break']).optional(),
  backupRef: z.string().optional(),
});
export const RebaseStatusRequest = RepoId;
export const RebaseStatusResponse = RebaseStatusStateSchema;
export type RebaseStatusState = z.infer<typeof RebaseStatusStateSchema>;

export const WatchEventPayload = WatchEventSchema;

/** Renderer → main, one-way (Phase 84 Theme B.4) — see `CHANNELS.settingsSync`. */
export const SettingsSyncRequest = SettingsSyncPayloadSchema;
/** Main → renderer, one-way (Phase 84 Themes B/C) — see `CHANNELS.syncStatus`. */
export const SyncStatusEventPayload = SyncStatusEventSchema;

export type LogBatchEventPayload = z.infer<typeof LogBatchEvent>;
export type LogDoneEventPayload = z.infer<typeof LogDoneEvent>;
export type WindowState = z.infer<typeof WindowStateSchema>;
export type CommitDetail = z.infer<typeof CommitDetailResponse>;
export type BlastRadius = z.infer<typeof BlastRadiusResponse>;

// --- cli (Phase 33) --------------------------------------------------------
export const CliStatusResponse = z.object({
  installed: z.boolean(),
  path: z.string().nullable(),
  target: z.string().nullable(),
  managed: z.boolean(),
  version: z.string().nullable().optional(),
  /**
   * Whether the install target's directory is on the PATH main resolved from
   * the login shell (Phase 98 Theme G). Absent when nothing is installed.
   */
  onPath: z.boolean().optional(),
  /** The `export PATH=…` line to add to a shell profile when `onPath` is false. */
  pathExportLine: z.string().nullable().optional(),
  /** Which command the reported `path` is: the primary `midnite`, or the deprecated `midnite-studio` alias. */
  command: z.enum(['midnite', 'midnite-studio']).optional(),
  /** Whether the deprecated `midnite-studio` alias symlink is installed (and ours) beside the primary one. */
  aliasInstalled: z.boolean().optional(),
  /**
   * Why the install is not the plain case — a foreign `midnite` was left alone
   * and only the alias installed, or an old-name install is awaiting migration.
   */
  notice: z.string().nullable().optional(),
});
export type CliStatusResponse = z.infer<typeof CliStatusResponse>;
export const CliInstallRequest = z.object({ target: z.enum(['auto', 'user']).default('auto') });
export const CliUninstallRequest = z.object({}).optional();
export const CliInstallResponse = GitOpResultOf(CliStatusResponse);
export const CliUninstallResponse = GitOpResultOf(CliStatusResponse);

// --- updates (Phase 33) ----------------------------------------------------
export const UpdateChannelSchema = z.enum(['stable', 'beta']);
export const UpdateSetChannelRequest = z.object({ channel: UpdateChannelSchema });
export const UpdateStateSchema = z.object({
  phase: z.enum(['idle', 'checking', 'available', 'downloading', 'downloaded', 'error']),
  version: z.string().nullable(),
  percent: z.number().nullable(),
  error: z.string().nullable(),
  manualInstall: z.boolean().optional(),
  /** Phase 113 G3: the Midnite Apps launcher owns updates for this install; Studio's own updater is off. */
  managedBy: z.literal('midnite-apps').optional(),
  /** Phase 113 G3: no launcher installed — Settings suggests Midnite Apps while Studio self-updates. */
  offerLauncher: z.boolean().optional(),
});
export type UpdateState = z.infer<typeof UpdateStateSchema>;

/**
 * One version's release notes, read out of the public changelog mirror.
 *
 * `notes: null` is a normal answer, not a failure — a build is published before
 * its section reaches the mirror, and a pre-release build has no section at all.
 * `error` distinguishes "the mirror has nothing for this version" from "we could
 * not reach the mirror", because the popover says different things about each
 * and the links below it stand either way.
 */
export const ReleaseNotesRequest = z.object({
  version: z.string().min(1),
  /** Also return the newest N released sections (1-10); absent keeps the single-version reply. */
  latest: z.number().int().min(1).max(10).optional(),
});
export const ReleaseNotesResponse = z.object({
  version: z.string(),
  notes: z.string().nullable(),
  error: z.string().nullable(),
  /** Newest released sections, only when `latest` was asked for. */
  sections: z
    .array(z.object({ version: z.string(), date: z.string().optional(), body: z.string() }))
    .optional(),
});
export type ReleaseNotes = z.infer<typeof ReleaseNotesResponse>;
/** A suite app's own notes (Phase 131 Theme E): no app or version on the wire, main answers for itself. */
export const SuiteReleaseNotesRequest = z.object({
  latest: z.number().int().min(1).max(10).optional(),
});

// --- system health (Phase 33) ----------------------------------------------
export const ToolchainBinarySchema = z.object({
  path: z.string().nullable(),
  version: z.string().nullable(),
});
export type ToolchainBinary = z.infer<typeof ToolchainBinarySchema>;

export const SystemHealthStartSshAgentResponse = z.object({
  ok: z.boolean(),
  sock: z.string().optional(),
  pid: z.number().optional(),
});
export type SystemHealthStartSshAgentResponse = z.infer<typeof SystemHealthStartSshAgentResponse>;

export const SystemHealthResponse = z.object({
  git: ToolchainBinarySchema,
  shell: z.string().nullable(),
  sshAgent: z.object({ running: z.boolean(), keys: z.number(), version: z.string().nullable().optional() }),
  cli: CliStatusResponse,
  homebrew: ToolchainBinarySchema.optional(),
  node: ToolchainBinarySchema.optional(),
  pnpm: ToolchainBinarySchema.optional(),
  moon: ToolchainBinarySchema.optional(),
  /** The `ollama` binary itself — separate from `ollamaDaemon` below, since a
   *  binary can be installed with its daemon not running. */
  ollama: ToolchainBinarySchema.optional(),
  /** `GET /api/version` through Theme B's client, short-timeout — absent
   *  entirely on a machine `readSystemHealth` hasn't probed Ollama on. */
  ollamaDaemon: OllamaDaemonStatusSchema.optional(),
});
export type SystemHealth = z.infer<typeof SystemHealthResponse>;

/** Summed token counts of one agent transcript. Tokens only — Monitor shows no prices. */
export const AgentTokenTotalsSchema = z.object({
  input: z.number().int().nonnegative(),
  output: z.number().int().nonnegative(),
  cacheRead: z.number().int().nonnegative(),
  cacheCreate: z.number().int().nonnegative(),
  model: z.string().optional(),
});
export type AgentTokenTotals = z.infer<typeof AgentTokenTotalsSchema>;

/**
 * A cross-app hand-off (Phase 113): a `midnite://open` link, refused here unless it parses as one, so
 * the channel can never become "open any URL". Main re-checks before opening it.
 */
export const HandoffOpenRequest = z.object({
  link: z
    .string()
    .min(1)
    .max(8192)
    .refine((link) => parseMidniteLink(link) !== null, { message: 'Only a midnite://open link can be handed off.' }),
});
export const HandoffOpenResponse = z.object({ ok: z.boolean() });
/**
 * Which app on this machine can receive an agent-run hand-off (Phase 113 Theme O) — `studio` when the
 * runtime host record names it, else `null` (the sender then offers the prompt to copy instead).
 */
export const HandoffRunReceiverResponse = z.object({ receiver: z.enum(['studio']).nullable() });

/** Per-session totals for the live agent sessions, plus a per-agent roll-up. */
export const MonitorAgentUsageResponse = z.object({
  sessions: z.array(
    z.object({
      sessionId: z.string().min(1),
      agentId: z.string().min(1),
      title: z.string(),
      /** `null`: no transcript could be matched to this session (yet). */
      totals: AgentTokenTotalsSchema.nullable(),
    }),
  ),
  agents: z.array(z.object({ agentId: z.string().min(1), sessions: z.number().int().nonnegative(), totals: AgentTokenTotalsSchema })),
  /** Phase 115 Theme F: `true` when "Read Claude and Codex history" is off, so nothing was read. */
  disabled: z.boolean().optional(),
});
export type MonitorAgentUsage = z.infer<typeof MonitorAgentUsageResponse>;

// --- ollama (Phase 96 Theme B) -----------------------------------------------

/** Plain, not `GitOpResult` — an unreachable daemon is data, not a failure. */
export const OllamaStatusResponse = OllamaDaemonStatusSchema;

export const OllamaListResponse = GitOpResultOf(z.object({ models: z.array(OllamaModelSchema) }));

export const OllamaShowRequest = z.object({
  model: z.string().min(1),
  verbose: z.boolean().optional(),
});
export const OllamaShowResponse = GitOpResultOf(OllamaModelDetailSchema);

export const OllamaPsResponse = GitOpResultOf(z.object({ models: z.array(OllamaRunningModelSchema) }));

export const OllamaPullRequest = z.object({ model: z.string().min(1) });
/** Resolves immediately with a `pullId` — the pull itself streams on `ollamaPullProgress`. */
export const OllamaPullResponse = GitOpResultOf(
  z.object({ pullId: z.string().min(1), model: z.string().min(1) }),
);

export const OllamaPullCancelRequest = z.object({ pullId: z.string().min(1) });
export const OllamaPullCancelResponse = GitOpResultSchema;

export const OllamaDeleteRequest = z.object({ model: z.string().min(1) });
export const OllamaDeleteResponse = GitOpResultSchema;

export const OllamaCreateRequest = z.object({
  from: z.string().min(1),
  name: z.string().min(1),
  parameters: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});
export const OllamaCreateResponse = GitOpResultOf(z.object({ name: z.string().min(1) }));

export const OllamaUnloadRequest = z.object({ model: z.string().min(1) });
export const OllamaUnloadResponse = GitOpResultSchema;

/** Pushed on `mstudio:ollama:pull-progress`. */
export const OllamaPullProgressPayload = OllamaPullProgressEventSchema;

/** Plain, like `OllamaStatusResponse` — reading persisted settings never fails
 *  in a way worth an envelope. */
export const OllamaSettingsGetResponse = OllamaSettingsSchema;

/** Partial — only the fields a caller sends are changed; the rest keep their
 *  persisted value. */
export const OllamaSettingsSetRequest = z.object({
  host: z.string().nullable().optional(),
  defaultModel: z.string().nullable().optional(),
  launchCli: z.enum(OLLAMA_LAUNCH_CLI_IDS).nullable().optional(),
});
export const OllamaSettingsSetResponse = GitOpResultOf(OllamaSettingsSchema);

/** Plain: "not installed" and "never started" are ordinary states, not failures. */
export const OllamaAppGetResponse = OllamaAppStateSchema;
/** Partial. Applying quits a running Ollama app, writes, and reopens it. */
export const OllamaAppSetRequest = OllamaAppConfigSchema.partial();
export const OllamaAppSetResponse = GitOpResultOf(OllamaAppStateSchema);

/** A CLI the probe got no answer for is absent: unknown, not missing. */
export const OllamaLaunchClisResponse = z.object({
  clis: z.array(z.object({ id: z.enum(OLLAMA_FEATURED_CLI_IDS), installed: z.boolean() })),
});

/** `null` when the configured server is not on this Mac, so its memory is unknown. */
export const OllamaMachineResponse = z.object({ machine: OllamaMachineSchema.nullable() });

export const OllamaSpeedTestRequest = z.object({ model: z.string().min(1) });
export const OllamaSpeedTestResponse = GitOpResultOf(OllamaSpeedTestSchema);

// --- ollama search + cloud (Phase 96 Themes D, F) ----------------------------

const OllamaSearchScopeSchema = z.enum(['local', 'cloud']);

export const OllamaSearchRequest = z.object({
  query: z.string(),
  /** `'local'` fetches `ollama.com/search?q=`; `'cloud'` adds `&c=cloud` — the
   *  same capability checkbox the page's own filter chips use. */
  scope: OllamaSearchScopeSchema.default('local'),
});
export const OllamaSearchResponse = GitOpResultOf(
  z.object({
    items: z.array(OllamaSearchResultItemSchema),
    /** True when this is a stale-cache fallback served after a failed live fetch. */
    stale: z.boolean(),
    /** ISO timestamp of the data actually being served. */
    updatedAt: z.string(),
  }),
);

/** `GET https://ollama.com/api/tags`, key-authenticated when a vault key is set. */
export const OllamaCloudListResponse = GitOpResultOf(z.object({ models: z.array(OllamaModelSchema) }));

/** A cheap `show` probe against a known `:cloud` model, through the local daemon. */
export const OllamaSignInStatusResponse = z.object({ signedIn: z.boolean() });

// --- optimizer (Phase 59) ---------------------------------------------------

export const OptimizerScanRequest = z.object({
  /** One user-chosen extra root per scan — never an unscoped crawl. */
  extraRoot: z.string().optional(),
  /**
   * Ecosystems (Phase 72 Theme E) to skip. Applied in main, before the walk
   * spends its entry budget finding things the user asked not to see —
   * filtering after the walk would be the wrong instinct. Bare `.optional()`,
   * no `.default()`, matching `extraRoot` beside it.
   */
  disabledEcosystems: z.array(EcosystemSchema).optional(),
});
export const OptimizerScanResponse = OptimizerResultOf(ScanResultSchema);

/** `{done, total}` — a stream, not a return value, driving Smart Scan's ring. */
export const OptimizerScanProgressEventSchema = z.object({
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

export const OptimizerCleanRequest = z.object({
  paths: z.array(z.string().min(1)).min(1),
});
export const OptimizerCleanResultSchema = z.object({
  freedBytes: z.number().nonnegative(),
  /** Re-validated at delete time; a path gone/changed since the scan lands here, not thrown. */
  skipped: z.array(z.object({ path: z.string(), reason: z.string() })),
});
export const OptimizerCleanResponse = OptimizerResultOf(OptimizerCleanResultSchema);

export const OptimizerProcessesResponse = OptimizerResultOf(ProcessTableResultSchema);

export const OptimizerKillRequest = z.object({
  pid: z.number().int().positive(),
  /** The PID-reuse guard — refused if the row no longer matches when re-read. */
  expectArgv: z.string(),
  /** User-driven escalation: true sends SIGKILL, false/omitted sends SIGTERM */
  force: z.boolean().optional(),
});
export const OptimizerKillResponse = OptimizerVoidResultSchema;

export const OptimizerGpuResponse = OptimizerResultOf(GpuStatsSchema);

// --- optimizer: Trash (Phase 74) --------------------------------------------

/** Payload-free — the whole contract is the response shape. */
export const OptimizerTrashSummaryResponse = OptimizerResultOf(TrashSummarySchema);
/** Payload-free — `emptyTrash` takes no parameters, so there is nothing to validate. */
export const OptimizerTrashEmptyResponse = OptimizerVoidResultSchema;

// --- system-wide optimizer caches (Phase 73) --------------------------------
// A parallel wire contract, never merged with the repo-scoped one above — see
// `domain/system-optimizer.ts`'s own docblock and the phase doc's Decision 3.

export const OptimizerSystemCatalogueResponse = OptimizerResultOf(
  z.array(SystemCacheCatalogueEntrySchema),
);

/** Empty on purpose — there is no `extraRoot` here and never will be. */
export const OptimizerSystemScanRequest = z.object({});
export const OptimizerSystemScanResponse = OptimizerResultOf(SystemScanResultSchema);

/** `{done, total}`, identical shape to `OptimizerScanProgressEventSchema`. */
export const OptimizerSystemScanProgressEventSchema = z.object({
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

export const OptimizerSystemCleanRequest = z.object({
  /** Which registry entries to clean — never a raw path. Main re-resolves and
   *  re-confines each one fresh at clean time (the TOCTOU rule; see Theme B). */
  entryIds: z.array(z.string().min(1)).min(1),
});
/** Reuses the existing `OptimizerCleanResultSchema` — an outcome carries
 *  `freedBytes`/`skipped[].path` and nothing re-submittable, so Decision 3's
 *  refusal to merge (which is about item/scan shapes a call site could feed
 *  back into a confinement check) does not apply to it. */
export const OptimizerSystemCleanResponse = OptimizerResultOf(OptimizerCleanResultSchema);

export const OptimizerSystemReclaimRequest = z.object({
  entryId: z.string().min(1),
});
export const OptimizerSystemReclaimResponse = OptimizerResultOf(
  z.object({
    stdout: z.string(),
    stderr: z.string(),
    exitCode: z.number().int().nullable(),
  }),
);

/** Phase 148 Theme E: the broker dir's leftovers. Bare file names, never paths. */
export const BrokerSweepEntrySchema = z.object({
  name: z.string().min(1),
  kind: z.enum(['pid', 'token', 'log']),
  bytes: z.number().int().nonnegative(),
});
export const OptimizerBrokerSweepPlanResponse = OptimizerResultOf(
  z.object({
    entries: z.array(BrokerSweepEntrySchema),
    totalBytes: z.number().int().nonnegative(),
  }),
);
export const OptimizerBrokerSweepRequest = z.object({
  /** Names the plan returned; main re-checks each against the rules and refuses any that no longer match. */
  names: z.array(z.string().min(1).max(256)).min(1).max(5000),
});
export const OptimizerBrokerSweepResponse = OptimizerResultOf(
  z.object({
    removed: z.number().int().nonnegative(),
    freedBytes: z.number().int().nonnegative(),
    skipped: z.array(z.object({ name: z.string(), reason: z.string() })),
  }),
);

/**
 * Phase 148 Theme C — Free RAM. A candidate is something main would end or discard. The renderer never
 * names a pid: it echoes back candidate ids, and main re-derives and re-guards each one.
 */
export const FreeRamCandidateSchema = z.object({
  id: z.string().min(1).max(256),
  kind: z.enum(['previous-build-session', 'lost-broker', 'hidden-tab', 'renderer-cache']),
  label: z.string(),
  command: z.string().nullable(),
  rssBytes: z.number().int().nonnegative().nullable(),
  /** Ends a process (pre-checked in the confirm); false means a tab or cache that is rebuilt on demand. */
  destructive: z.boolean(),
});
export const OptimizerFreeRamPlanResponse = OptimizerResultOf(
  z.object({
    candidates: z.array(FreeRamCandidateSchema),
    totalRssBytes: z.number().int().nonnegative(),
  }),
);
export const OptimizerFreeRamRequest = z.object({
  candidateIds: z.array(z.string().min(1).max(256)).min(1).max(5000),
});
export const OptimizerFreeRamResponse = OptimizerResultOf(
  z.object({
    ended: z.array(z.string()),
    measured: z.object({
      /** Σ RSS of Midnite-owned processes before and after; `freedRssBytes` is `max(0, before - after)`. */
      beforeRssBytes: z.number().int().nonnegative(),
      afterRssBytes: z.number().int().nonnegative(),
      freedRssBytes: z.number().int().nonnegative(),
      /** vm_stat free+inactive after minus before; signed, `null` when either read failed. */
      machineFreeDeltaBytes: z.number().int().nullable(),
    }),
    failures: z.array(z.object({ id: z.string(), message: z.string() })),
    /** True when the settle wait or a snapshot threw after the steps ran; `measured` is then not a real measurement. */
    measurementUnavailable: z.boolean().optional(),
  }),
);

// --- deep link (Phase 33) --------------------------------------------------
export const DeepLinkSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('open'), repo: z.string() }),
  z.object({ kind: z.literal('clone'), url: z.string() }),
  /** Phase 112 Theme I — `ref` is `null` for a link whose payload failed validation, so the renderer can toast it. */
  z.object({ kind: z.literal('reveal'), ref: ResourceRefSchema.nullable() }),
  /** `midnite-studio://view?id=…` — the Midnite Apps launcher's tiles (`studio-link.ts`). `notebook` only comes with `science`. */
  z.object({ kind: z.literal('view'), view: z.enum(VIEW_IDS), tab: z.union([MediaTabSchema, z.enum(GAME_ENGINE_TABS), z.enum(VANGUARD_TABS), z.enum(STARTUP_TABS), z.enum(SCIENCE_TABS)]).optional(), page: z.enum(SETTINGS_PAGE_IDS).optional(), notebook: ScienceNotebookIdSchema.optional() }),
  /**
   * `midnite-studio://run?req=…` — an agent-run hand-off (Phase 113 Theme O). `run` is `null` for a
   * payload that failed validation, so the renderer can refuse it with a toast; nothing runs either way
   * until the user confirms.
   */
  z.object({ kind: z.literal('run'), run: AgentRunHandoffSchema.nullable() }),
  /**
   * `midnite-studio://capture?id=<CaptureId>` — Midnite Capture's "Open in Midnite Studio" (Phase 113
   * Theme K). `id` is `null` for a malformed one, so the renderer can toast it; a valid one is still only
   * a proposal — the renderer asks before importing that capture.
   */
  z.object({ kind: z.literal('capture'), id: CaptureIdSchema.nullable() }),
  /** `midnite-studio://git?view=…` — Midnite Git's views (Phase 119 Theme F); `null` lands on the front door. */
  z.object({ kind: z.literal('git'), view: z.enum(GIT_LINK_VIEWS).nullable() }),
]);
export type DeepLink = z.infer<typeof DeepLinkSchema>;
export const DeepLinkEventSchema = z.object({
  link: DeepLinkSchema,
  known: z.boolean(),
  /**
   * Phase 117 Theme G: the origin of the web page that asked for this link (an embedded browser tab's
   * `openExternal`). Absent for a link the OS delivered. The renderer names it in the confirm and never
   * auto-sends a run that came from a page.
   */
  origin: z.string().max(2048).optional(),
});

// --- workflows (Phase 43) --------------------------------------------------

/**
 * Global, so no `repoId` on any of these — the deliberate difference from every
 * git-touching channel in this file, and the same shape councils use.
 */
export const WorkflowListResponse = z.object({ workflows: z.array(WorkflowSchema) });

/**
 * One upsert channel rather than create/update: the canvas edits a whole
 * workflow object and hands it back, and a create is just a save of an id the
 * store has not seen. The renderer mints the id (it needs one to render the
 * node the user just dropped, before any round-trip); `createdAt` is honoured
 * on first sight and preserved after.
 */
export const WorkflowSaveRequest = z.object({ workflow: WorkflowSchema });
export const WorkflowSaveResponse = GitOpResultOf(WorkflowSchema);

export const WorkflowDeleteRequest = z.object({ id: z.string().min(1) });
export const WorkflowDeleteResponse = GitOpResultSchema;

/**
 * Resolves with the freshly-minted run — main owns the id, per
 * `tests-handlers.ts` — not with the finished result. A run can take minutes;
 * progress arrives on `workflowRunChanged`.
 */
export const WorkflowRunRequest = z.object({
  workflowId: z.string().min(1),
  /** The repository (and worktree) the run works in. Main resolves the folder; the renderer never sends a path to trust. */
  repoId: z.string().min(1).optional(),
  worktreePath: z.string().min(1).optional(),
});
export const WorkflowRunResponse = GitOpResultOf(WorkflowRunSchema);

export const WorkflowCancelRequest = z.object({ runId: z.string().min(1) });
export const WorkflowCancelResponse = GitOpResultSchema;

/** Phase 97 Theme G — resume a run left `interrupted`. Resolves with the resumed run, the same shape `WorkflowRunResponse` uses. */
export const WorkflowResumeRequest = z.object({ runId: z.string().min(1) });
export const WorkflowResumeResponse = GitOpResultOf(WorkflowRunSchema);

/**
 * Phase 97 Theme L — the gallery's **user** section: templates saved from the
 * editor's "Save as template", kept in main beside `workflows.json`. The five
 * built-ins are not on the wire — they are data in `shared`, read directly.
 */
export const WorkflowTemplatesListResponse = z.object({ templates: z.array(WorkflowTemplateSchema) });
/** Upsert by `template.id`, the same one-channel shape `WorkflowSaveRequest` uses. */
export const WorkflowTemplateSaveRequest = z.object({ template: WorkflowTemplateSchema });
export const WorkflowTemplateSaveResponse = GitOpResultOf(WorkflowTemplateSchema);
export const WorkflowTemplateDeleteRequest = z.object({ id: z.string().min(1) });
export const WorkflowTemplateDeleteResponse = GitOpResultSchema;

export const WorkflowRunsListRequest = z.object({ workflowId: z.string().min(1) });
export const WorkflowRunsListResponse = z.object({ runs: z.array(WorkflowRunSchema) });

export const WorkflowRunsGetRequest = z.object({ runId: z.string().min(1) });
export const WorkflowRunsGetResponse = z.object({ run: WorkflowRunSchema.nullable() });

/**
 * Phase 97 Theme D — decide a `gate` node currently `waiting`. `note` is the
 * approver's optional free text, carried into `{{gate.note}}` downstream
 * (the phase doc's own bullet). `decision` reuses {@link WorkflowGateDecisionSchema}
 * so the wire vocabulary and the gate's own out-port ids can never drift.
 */
export const WorkflowGateDecideRequest = z.object({
  runId: z.string().min(1),
  nodeId: z.string().min(1),
  decision: WorkflowGateDecisionSchema,
  note: z.string().optional(),
});
export const WorkflowGateDecideResponse = GitOpResultSchema;

/**
 * `workflowRunChanged`'s payload (Phase 95 Theme I) — the run itself, not a
 * bare ping. Every `emitChanged` call site in `workflow-engine.ts` already
 * has the just-mutated `WorkflowRun` in hand (it is what it just
 * `saveRun`'d), so carrying it costs nothing extra to produce and is what
 * lets the editing canvas show **live per-node status while a run is in
 * flight** — Theme G's history view already re-fetches by id on any ping;
 * this is what the *editing* canvas (Theme I) reads instead, without a
 * second round trip per settle. `workflowId` is redundant with
 * `run.workflowId` but kept top-level so a listener can filter by it without
 * reaching into the payload's own shape first.
 */
export const WorkflowRunChangedEventSchema = z.object({
  workflowId: z.string().min(1),
  run: WorkflowRunSchema,
});
export type WorkflowRunChangedEvent = z.infer<typeof WorkflowRunChangedEventSchema>;

/**
 * `workflowNodeSessionStarted`'s payload (Phase 95 Theme J) — mirrors
 * `RestoredTerminalSession`'s `live` shape (minus `activity`, which the
 * renderer's own detector announces separately on `pty:activity` once
 * something is actually tracked) rather than inventing a second one, since
 * this is the same "here is a session, and here is the live pty behind it"
 * fact `terminal:list` answers for a restored row.
 */
export const WorkflowNodeSessionStartedEvent = z.object({
  session: TerminalSessionSchema,
  live: z.object({
    ptyId: z.string().min(1),
    pid: z.number().int().positive(),
    cols: z.number().int().positive(),
    rows: z.number().int().positive(),
  }),
});
export type WorkflowNodeSessionStartedEvent = z.infer<typeof WorkflowNodeSessionStartedEvent>;

/**
 * The Workflows settings page (Theme I), one-way like `updateSetChannel` —
 * `ipcMain.on`, not `invoke`. Bounded here too, not just in the UI: a
 * mistyped value must fail to parse rather than park every run for ten
 * minutes or silently disable the run-history cap.
 */
export const WorkflowSetDefaultsRequest = z.object({
  defaultTimeoutMs: z.number().int().positive().max(WORKFLOW_MAX_NODE_TIMEOUT_MS),
  runHistoryCap: z.number().int().min(1).max(100),
});

// --- workflow demo API (Phase 43 Theme D) -----------------------------------

/**
 * The port is always reported, never chosen: the server binds `listen(0)` so a
 * fixed port cannot collide with whatever else the developer is running, and
 * the renderer reads it back from here rather than hard-coding one.
 */
export const DemoApiStatusSchema = z.discriminatedUnion('running', [
  z.object({ running: z.literal(false) }),
  z.object({ running: z.literal(true), port: z.number().int().positive() }),
]);
export type DemoApiStatus = z.infer<typeof DemoApiStatusSchema>;

export const DemoApiStartResponse = GitOpResultOf(DemoApiStatusSchema);
export const DemoApiStopResponse = GitOpResultSchema;
export const DemoApiStatusResponse = DemoApiStatusSchema;

// --- video (Phase 44) --------------------------------------------------------

/**
 * Global, so no `repoId` on any of these — the deliberate difference from
 * every git-touching channel in this file, and the same shape workflows and
 * councils use.
 */
export const VideoProjectListResponse = z.object({ projects: z.array(VideoProjectSchema) });

export const VideoProjectGetRequest = z.object({ id: z.string().min(1) });
export const VideoProjectGetResponse = z.object({ project: VideoProjectSchema.nullable() });

/**
 * Copies `<root>/projects/_template/` — the mechanism `ekko-videos` already
 * documents — or, with `template`, that template's folder
 * (`templates/<brand>/<name>`, minus its renders).
 */
export const VideoProjectCreateRequest = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  template: z.string().min(1).optional(),
});
export const VideoProjectCreateResponse = GitOpResultOf(VideoProjectSchema);

export const VideoProjectRemoveRequest = z.object({ id: z.string().min(1) });
export const VideoProjectRemoveResponse = GitOpResultSchema;

export const VideoStudioStartRequest = z.object({ projectId: z.string().min(1) });
export const VideoStudioStartResponse = GitOpResultOf(VideoStudioStatusSchema);

export const VideoStudioStopRequest = z.object({ projectId: z.string().min(1) });
export const VideoStudioStopResponse = GitOpResultSchema;

export const VideoStudioStatusRequest = z.object({ projectId: z.string().min(1) });
export const VideoStudioStatusResponse = z.object({ status: VideoStudioStatusSchema });

/**
 * Resolves with the freshly-minted render, exactly as `WorkflowRunResponse`
 * does — a render can take minutes, and its progress arrives on
 * `videoRenderProgress`.
 */
export const VideoRenderStartRequest = z.object({
  projectId: z.string().min(1),
  compositionId: z.string().min(1),
  /** Phase 99 Theme D's render dialog. Omitted = Phase 44's h264 render through the wrapper. */
  options: VideoRenderOptionsSchema.optional(),
});
export const VideoRenderStartResponse = GitOpResultOf(VideoRenderSchema);

export const VideoRenderCancelRequest = z.object({ renderId: z.string().min(1) });
export const VideoRenderCancelResponse = GitOpResultSchema;

export const VideoRenderListRequest = z.object({ projectId: z.string().min(1) });
export const VideoRenderListResponse = z.object({ renders: z.array(VideoRenderSchema) });

export const VideoToolchainRequest = z.object({ projectId: z.string().min(1) });
export const VideoToolchainResponse = z.object({ toolchain: VideoToolchainSchema });

/** `'assets'` is root-wide; `'input'`/`'output'` are one project's own subfolder. */
export const VideoFileAreaSchema = z.enum(['assets', 'input', 'output', 'notes']);
export const VideoProjectFilesRequest = z.object({
  projectId: z.string().min(1),
  area: VideoFileAreaSchema,
  /** Phase 99 Theme D's Assets tree: walk subfolders, `name` becomes a `/`-separated relative path. */
  recursive: z.boolean().optional(),
});
export const VideoFileEntrySchema = z.object({
  name: z.string().min(1),
  isDir: z.boolean(),
  size: z.number().int().nonnegative(),
  mtimeMs: z.number().nonnegative(),
});
export const VideoProjectFilesResponse = z.object({ entries: z.array(VideoFileEntrySchema) });

/**
 * One text file's content, read-only, for `BRIEF.md`/`EDITORIAL_SCRIPT.md`
 * rendered through the existing markdown pipeline (Theme F). `relPath` is
 * one project's own field value (`project.brief`/`project.script`), already
 * containment-checked once by `readProject` — this channel re-checks anyway,
 * since a renderer request is never trusted on the strength of an earlier one.
 */
export const VideoProjectReadFileRequest = z.object({
  projectId: z.string().min(1),
  relPath: z.string().min(1),
});
export const VideoProjectReadFileResponse = z.object({ content: z.string().nullable() });

/**
 * Reveal-in-Finder / play-in-default-app on a listed file (Theme E) —
 * `{area, projectId, name}` re-resolved and re-confined against the video
 * root itself, the same distrust `VideoProjectReadFileRequest` applies to
 * `relPath`, rather than trusting a path the renderer already listed once.
 */
export const VideoFileHandoffRequest = z.object({
  projectId: z.string().min(1),
  area: VideoFileAreaSchema,
  name: z.string().min(1),
});
/** Mirrors `ShowItemInFolderResponse` — a hand-off outcome, not a `GitOpResult`. */
export const VideoFileHandoffResponse = z.object({
  ok: z.boolean(),
  message: z.string().optional(),
});

export const VideoRootGetResponse = z.object({ root: z.string().nullable() });
export const VideoRootSetRequest = z.object({ root: z.string().nullable() });
export const VideoRootSetResponse = z.object({ root: z.string().nullable() });

/**
 * Phase 99 Theme D — resolve the Video tab's root for the active repo (in-repo
 * layout → `<repo>/.midnite/media/video` → the global root) and make it the
 * root every other `video*` channel reads. The one video request that names a
 * repo; `null` means no repo is open and only the global root applies.
 */
export const VideoRootResolveRequest = z.object({ repoId: z.string().min(1).nullable() });
export const VideoRootResolveResponse = VideoRootResolutionSchema;

/** Scaffold `templates/media-video/` into `<repo>/.midnite/media/video/` (Setup Video). */
export const VideoSetupRequest = z.object({
  repoId: z.string().min(1),
  /** Phase 99 Theme H — which engine to scaffold; absent = Remotion, as before the choice existed. */
  engine: VideoEngineSchema.optional(),
});
export const VideoSetupResponse = GitOpResultOf(VideoRootResolutionSchema);

/**
 * Phase 99 Theme H — read / switch a video root's engine. `active` is the root
 * the Video tab resolved; `global` is Settings ▸ Media's own root, which a
 * Settings page can address without disturbing the tab's adopted repo.
 */
export const VideoEngineTargetSchema = z.enum(['active', 'global']);
export const VideoEngineGetRequest = z.object({ target: VideoEngineTargetSchema });
export const VideoEngineGetResponse = VideoEngineStateSchema;
export const VideoEngineSetRequest = z.object({ target: VideoEngineTargetSchema, engine: VideoEngineSchema });
export const VideoEngineSetResponse = GitOpResultOf(VideoEngineStateSchema);

/**
 * Re-exported under the `ipc/schemas` namespace so `bridge.ts` can reference
 * it as `S.*`, the way `BrowserEventPayload` does for `BrowserEventSchema` —
 * `Payload` rather than the domain module's own name, since `../video`
 * already exports a same-named inferred TYPE and the barrel in `index.ts`
 * cannot re-export both.
 */
export const VideoStudioChangedPayload = VideoStudioChangedEventSchema;
export const VideoRenderProgressPayload = VideoRenderProgressEventSchema;

// --- media (Phase 99 Theme A) ------------------------------------------------

/** Every media op names its repo and tab; main resolves `<repo>/.midnite/media/<tab>`. */
const MediaScope = { repoId: z.string().min(1), tab: MediaTabSchema };

export const MediaProjectListRequest = z.object(MediaScope);
export const MediaProjectListResponse = GitOpResultOf(z.array(MediaProjectSchema));

export const MediaProjectCreateRequest = z.object({ ...MediaScope, project: MediaProjectNameSchema });
export const MediaProjectCreateResponse = GitOpResultOf(MediaProjectSchema);

export const MediaProjectRenameRequest = z.object({
  ...MediaScope,
  project: MediaProjectNameSchema,
  to: MediaProjectNameSchema,
});
export const MediaProjectRenameResponse = GitOpResultSchema;

export const MediaProjectRemoveRequest = z.object({ ...MediaScope, project: MediaProjectNameSchema });
export const MediaProjectRemoveResponse = GitOpResultSchema;

export const MediaFileListRequest = z.object({ ...MediaScope, project: MediaProjectNameSchema });
export const MediaFileListResponse = GitOpResultOf(z.array(MediaFileEntrySchema));

/** `utf8` for docs/sidecars, `base64` for binary payloads. */
export const MediaEncodingSchema = z.enum(['utf8', 'base64']);

export const MediaFileReadRequest = z.object({
  ...MediaScope,
  project: MediaProjectNameSchema,
  path: MediaRelPathSchema,
  encoding: MediaEncodingSchema.default('utf8'),
});
export const MediaFileReadResponse = GitOpResultOf(z.string());

/** Creates the project folder and any intermediate dirs inside it. */
export const MediaFileWriteRequest = z.object({
  ...MediaScope,
  project: MediaProjectNameSchema,
  path: MediaRelPathSchema,
  content: z.string(),
  encoding: MediaEncodingSchema.default('utf8'),
});
/** `largeFile` is past `MEDIA_LARGE_FILE_BYTES` — the renderer's cue for the LFS hint. */
export const MediaFileWriteResponse = GitOpResultOf(
  z.object({ size: z.number().int().nonnegative(), largeFile: z.boolean() }),
);

export const MediaFileRenameRequest = z.object({
  ...MediaScope,
  project: MediaProjectNameSchema,
  path: MediaRelPathSchema,
  to: MediaRelPathSchema,
});
export const MediaFileRenameResponse = GitOpResultSchema;

export const MediaFileRemoveRequest = z.object({
  ...MediaScope,
  project: MediaProjectNameSchema,
  path: MediaRelPathSchema,
});
export const MediaFileRemoveResponse = GitOpResultSchema;

export const MediaRevealRequest = z.object({
  ...MediaScope,
  project: MediaProjectNameSchema,
  path: MediaRelPathSchema.optional(),
});
export const MediaRevealResponse = GitOpResultSchema;

// Images (Theme C)
export const MediaImageProvidersResponse = z.object({ providers: z.array(ImageProviderStatusSchema) });
/** Resolves once every image has landed (or the run failed / was cancelled). */
export const MediaImageGenerateRequest = ImageGenerateRequestSchema;
export const MediaImageGenerateResponse = GitOpResultOf(z.object({ files: z.array(z.string()) }));
export const MediaImageCancelRequest = z.object({ generationId: z.string().min(1) });
export const MediaImageCancelResponse = GitOpResultSchema;
export const MediaImageProgressPayload = ImageGenerateProgressEventSchema;

// Library (Phase 113 Theme R) — the local media library (`media-library.ts`).
export const MediaLibraryRootsResponse = LibraryRootsResponseSchema;
/** The folder picker runs in main; a dismissed picker answers `ok` with `root: null`. */
export const MediaLibraryAddRootResponse = GitOpResultOf(z.object({ root: LibraryRootSchema.nullable() }));
export const MediaLibraryRemoveRootRequest = LibraryRemoveRootRequestSchema;
export const MediaLibraryRemoveRootResponse = GitOpResultSchema;
/** Resolves once the scan finished; progress streams on `mediaLibraryScanProgress`. */
export const MediaLibraryScanRequest = LibraryScanRequestSchema;
export const MediaLibraryScanResponse = GitOpResultOf(LibraryScanSummarySchema);
export const MediaLibraryItemsRequest = LibraryItemsRequestSchema;
export const MediaLibraryItemsResponse = LibraryItemsResponseSchema;
export const MediaLibraryProgressRequest = LibraryProgressRequestSchema;
export const MediaLibraryProgressResponse = GitOpResultSchema;
export const MediaLibraryClearProgressRequest = LibraryClearProgressRequestSchema;
export const MediaLibraryClearProgressResponse = GitOpResultSchema;
export const MediaLibrarySettingsResponse = LibrarySettingsResponseSchema;
export const MediaLibrarySettingsSetRequest = LibrarySettingsSchema.partial();
export const MediaLibrarySettingsSetResponse = GitOpResultSchema;
export const MediaLibraryChangedPayload = LibraryChangedSchema;
export const MediaLibraryScanProgressPayload = LibraryScanProgressSchema;
// Library playlists and LAN sharing (Phase 113 Theme R slice 2).
export const MediaLibraryPlaylistsResponse = LibraryPlaylistsResponseSchema;
export const MediaLibraryPlaylistCreateRequest = LibraryPlaylistCreateRequestSchema;
export const MediaLibraryPlaylistCreateResponse = GitOpResultOf(z.object({ playlist: LibraryPlaylistSchema }));
export const MediaLibraryPlaylistRenameRequest = LibraryPlaylistRenameRequestSchema;
export const MediaLibraryPlaylistRenameResponse = GitOpResultSchema;
export const MediaLibraryPlaylistSetItemsRequest = LibraryPlaylistSetItemsRequestSchema;
export const MediaLibraryPlaylistSetItemsResponse = GitOpResultSchema;
export const MediaLibraryPlaylistDeleteRequest = LibraryPlaylistDeleteRequestSchema;
export const MediaLibraryPlaylistDeleteResponse = GitOpResultSchema;
/** The server's state, the interfaces it may bind and who is connected; the URL carries the sharing token. */
export const MediaLibraryLanStatusResponse = LibraryLanStatusSchema;
/** Binds `address` (or the saved one) — refused unless it is one of this computer's private IPv4 addresses. */
export const MediaLibraryLanStartRequest = LibraryLanStartRequestSchema;
export const MediaLibraryLanStartResponse = GitOpResultOf(LibraryLanStatusSchema);
export const MediaLibraryLanStopResponse = GitOpResultSchema;
/** A new access token; every link handed out before stops working and open streams are cut. */
export const MediaLibraryLanRegenerateResponse = GitOpResultSchema;
export const MediaLibraryLanSettingsSetRequest = LibraryLanSettingsPatchSchema;
export const MediaLibraryLanSettingsSetResponse = GitOpResultSchema;
export const MediaLibraryLanDetectFfmpegResponse = LibraryFfmpegStatusSchema;
/** No payload: main opens its own file dialog, and only a runnable file named `ffmpeg` is saved. */
export const MediaLibraryLanChooseFfmpegResponse = GitOpResultOf(LibraryFfmpegStatusSchema);

// Capture (Phase 113 Theme K) — `capture.ts`. Every op answers a GitOpResult envelope; none throws.
export const CaptureStatusResponse = CaptureStatusSchema;
/** Asks macOS once, only while the permission is undetermined; answers the status it reads after. */
export const CaptureRequestPermissionResponse = z.object({ permission: CapturePermissionSchema });
export const CaptureOpenPermissionSettingsResponse = GitOpResultSchema;
export const CaptureSourcesRequest = CaptureSourcesRequestSchema;
export const CaptureSourcesResponse = GitOpResultOf(CaptureSourcesResponseSchema);
export const CaptureStillRequest = CaptureStillRequestSchema;
export const CaptureStillResponse = GitOpResultOf(CaptureItemSchema);
export const CaptureRegionBeginRequest = CaptureRegionBeginRequestSchema;
export const CaptureRegionBeginResponse = GitOpResultOf(CaptureRegionFrameSchema);
export const CaptureRegionPendingResponse = CaptureRegionPendingResponseSchema;
export const CaptureRegionFinishRequest = CaptureRegionFinishRequestSchema;
export const CaptureRegionFinishResponse = GitOpResultOf(CaptureItemSchema);
export const CaptureRegionCancelRequest = CaptureRegionCancelRequestSchema;
export const CaptureRegionCancelResponse = GitOpResultSchema;
export const CaptureRecordingArmRequest = CaptureRecordingArmRequestSchema;
export const CaptureRecordingArmResponse = GitOpResultSchema;
export const CaptureRecordingBeginRequest = CaptureRecordingBeginRequestSchema;
export const CaptureRecordingBeginResponse = GitOpResultOf(z.object({ recordingId: CaptureRecordingIdSchema }));
export const CaptureRecordingChunkRequest = CaptureRecordingChunkRequestSchema;
export const CaptureRecordingChunkResponse = GitOpResultSchema;
export const CaptureRecordingFinishRequest = CaptureRecordingFinishRequestSchema;
export const CaptureRecordingFinishResponse = GitOpResultOf(CaptureItemSchema);
export const CaptureRecordingAbortRequest = CaptureRecordingAbortRequestSchema;
export const CaptureRecordingAbortResponse = GitOpResultSchema;
export const CaptureListResponse = CaptureListResponseSchema;
export const CaptureDeleteRequest = CaptureIdRequestSchema;
export const CaptureDeleteResponse = GitOpResultSchema;
export const CaptureRevealRequest = CaptureIdRequestSchema;
export const CaptureRevealResponse = GitOpResultSchema;
export const CaptureCopyRequest = CaptureIdRequestSchema;
export const CaptureCopyResponse = GitOpResultSchema;
export const CaptureSettingsSetRequest = CaptureSettingsSetRequestSchema;
export const CaptureSettingsSetResponse = GitOpResultOf(CaptureStatusSchema);
export const CaptureClipboardListResponse = ClipboardHistoryResponseSchema;
export const CaptureClipboardCopyRequest = ClipboardEntryRequestSchema;
export const CaptureClipboardCopyResponse = GitOpResultSchema;
export const CaptureClipboardDeleteRequest = ClipboardEntryRequestSchema;
export const CaptureClipboardDeleteResponse = GitOpResultSchema;
export const CaptureClipboardClearResponse = GitOpResultSchema;
export const CaptureAttachmentRequest = CaptureIdRequestSchema;
export const CaptureAttachmentResponse = GitOpResultOf(CaptureAttachmentResponseSchema);
export const CaptureSendToCreatorRequest = CaptureSendToCreatorRequestSchema;
export const CaptureSendToCreatorResponse = GitOpResultOf(CaptureSendToCreatorResultSchema);
export const CaptureChangedPayload = CaptureChangedSchema;
// Slice 2: the region overlay, Midnite Capture's "Open in Midnite Studio" and Studio's import of it.
export const CaptureRegionStartResponse = GitOpResultOf(CaptureRegionStartResultSchema);
export const CaptureOverlayFrameRequest = CaptureOverlayFrameRequestSchema;
export const CaptureOverlayFrameResponse = GitOpResultOf(CaptureOverlayFrameSchema);
export const CaptureOverlayConfirmRequest = CaptureOverlayConfirmRequestSchema;
export const CaptureOverlayConfirmResponse = GitOpResultOf(CaptureItemSchema);
export const CaptureOverlayCancelRequest = CaptureOverlayCancelRequestSchema;
export const CaptureOverlayCancelResponse = GitOpResultSchema;
export const CaptureOpenInStudioRequest = CaptureIdRequestSchema;
export const CaptureOpenInStudioResponse = GitOpResultSchema;
export const CaptureImportRequest = CaptureImportRequestSchema;
export const CaptureImportResponse = GitOpResultOf(CaptureItemSchema);

// Audio (Theme E)
export const MediaAudioProvidersResponse = z.object({ providers: z.array(AudioProviderStatusSchema) });
/** Resolves once every picked file has landed; a dismissed dialog answers `cancelled`. */
export const MediaAudioImportRequest = AudioImportRequestSchema;
export const MediaAudioImportResponse = GitOpResultOf(
  z.object({ sessionId: z.string().min(1), files: z.array(z.string()) }),
);
export const MediaAudioProgressPayload = AudioProgressEventSchema;
export const MediaAudioGenerateRequest = AudioGenerateRequestSchema;
export const MediaAudioGenerateResponse = MediaAudioImportResponse;
export const MediaAudioCancelRequest = z.object({ importId: z.string().min(1) });
export const MediaAudioCancelResponse = GitOpResultSchema;
export const MediaAudioEngineResponse = z.object({ engine: AudioEngineStatusSchema });
export const MediaAudioEngineInstallResponse = GitOpResultSchema;
export const MediaAudioEngineProgressPayload = AudioEngineProgressSchema;
/**
 * Media ▸ SFX (Stable Audio Open Small): status / consent / install / cancel / uninstall / generate / cancel
 * as one `op` union, each answering the `GitOpResult` envelope; progress on `mediaSfxProgress`.
 */
export const MediaSfxRequest = SfxRequestSchema;
export const MediaSfxResponse = z.union([GitOpResultOf(z.union([SfxStatusSchema, SfxGenerateResultSchema])), GitOpResultSchema]);
export const MediaSfxProgressPayload = SfxProgressEventSchema;
/**
 * Media ▸ Animations (Phase 125): list / import / update / remove / read as one `op` union, each answering the
 * `GitOpResult` envelope; a bulk import's progress and the library's changes arrive as events.
 */
export const MediaAnimationRequest = AnimationRequestSchema;
export const MediaAnimationResponse = z.union([
  GitOpResultOf(z.union([AnimationListResultSchema, AnimationImportResultSchema, AnimationClipResultSchema, AnimationReadResultSchema])),
  GitOpResultSchema,
]);
export const MediaAnimationChangedPayload = AnimationChangedEventSchema;
export const MediaAnimationProgressPayload = AnimationProgressEventSchema;
export const MediaAudioExpandRequest = AudioExpandRequestSchema;
export const MediaAudioExpandResponse = GitOpResultOf(AudioExpandResultSchema);

// General MIDI sample cache (Phase 101 Theme D)
export const MediaGmStatusResponse = GmStatusResponseSchema;
export const MediaGmEnsureRequest = GmProgramRequestSchema;
export const MediaGmEnsureResponse = GitOpResultSchema;
export const MediaGmLoadRequest = GmProgramRequestSchema;
export const MediaGmLoadResponse = GitOpResultOf(GmLoadResultSchema);
export const MediaGmProgressPayload = GmProgressSchema;
// Music editor (Phase 101 Theme B)
export const MediaMusicListRequest = MusicListRequestSchema;
export const MediaMusicListResponse = MusicResultSchemas.list;
export const MediaMusicReadRequest = MusicReadRequestSchema;
export const MediaMusicReadResponse = MusicResultSchemas.read;
export const MediaMusicWriteRequest = MusicWriteRequestSchema;
export const MediaMusicWriteResponse = MusicResultSchemas.write;
export const MediaMusicImportRequest = MusicImportRequestSchema;
export const MediaMusicImportResponse = MusicResultSchemas.import;
export const MediaMusicDeleteRequest = MusicDeleteRequestSchema;
export const MediaMusicDeleteResponse = MusicResultSchemas.delete;
export const MediaMusicExportRequest = MusicExportRequestSchema;
export const MediaMusicExportResponse = MusicExportResultSchemas.export;
export const MediaMusicSendToGeneratorRequest = MusicSendToGeneratorRequestSchema;
export const MediaMusicSendToGeneratorResponse = MusicExportResultSchemas.sendToGenerator;
export const MediaMusicChangedPayload = MusicChangedEventSchema;
export const MediaMusicOpenPayload = MusicOpenEventSchema;
export const MediaMusicAgentRunRequest = MusicAgentRunRequestSchema;
export const MediaMusicAgentRunResponse = MusicAgentResultSchemas.run;
export const MediaMusicAgentCancelRequest = MusicAgentCancelRequestSchema;
export const MediaMusicAgentCancelResponse = GitOpResultSchema;
export const MediaMusicAgentProgressPayload = MusicAgentProgressEventSchema;
/** Antigravity registration (Settings ▸ MCP): one channel, three ops. */
export const MediaMusicAgyRequest = z.discriminatedUnion('op', [
  z.object({ op: z.literal('status') }),
  z.object({ op: z.literal('register'), ...MusicAgyRegisterRequestSchema.shape }),
  z.object({ op: z.literal('unregister') }),
]);
export const MediaMusicAgyResponse = MusicAgentResultSchemas.agyStatus;
/** The song chat (Phase 101 Theme I): read or write `<song>.chat.json`. */
export const MediaMusicChatRequest = MusicChatRequestSchema;
export const MediaMusicChatResponse = MusicChatResultSchema;

// Models (3D)
export const MediaModelProvidersResponse = z.object({ providers: ModelProvidersSchema });
/** Resolves once the files are written (or the run failed / was cancelled). */
export const MediaModelGenerateRequest = ModelGenerateRequestSchema;
export const MediaModelGenerateResponse = GitOpResultOf(ModelGenerateResultSchema);
export const MediaModelCancelRequest = z.object({ generationId: z.string().min(1) });
export const MediaModelCancelResponse = GitOpResultSchema;
/** Native save dialog → one of the two formats; a dismissed dialog answers `cancelled`. */
export const MediaModelExportRequest = ModelExportRequestSchema;
export const MediaModelExportResponse = GitOpResultOf(z.object({ dest: z.string() }));
/** Rewrites the sidecar spec and the obj/mtl/fbx trio from an edited design. */
export const MediaModelSaveEditRequest = ModelSaveEditRequestSchema;
export const MediaModelSaveEditResponse = GitOpResultOf(z.object({ files: z.array(z.string()) }));
/** The library: list / migrate / rename / move / delete / duplicate / newGroup — one channel, an `op` union. */
export const MediaModelLibraryRequest = ModelLibraryRequestSchema;
export const MediaModelLibraryResponse = GitOpResultOf(
  z.object({
    tree: z.array(ModelLibraryNodeSchema).optional(),
    path: z.string().optional(),
    migrated: z.number().int().nonnegative().optional(),
    skipped: z.number().int().nonnegative().optional(),
  }),
);
/** Sculpt meshes (Phase 104): read / write `.mesh.bin`, append / read the op log — one channel, an `op` union. */
export const MediaModelMeshRequest = ModelMeshRequestSchema;
export const MediaModelMeshResponse = GitOpResultOf(ModelMeshResultSchema);
// Terrain (Phase 105)
export const MediaTerrainLibraryRequest = TerrainLibraryRequestSchema;
export const MediaTerrainLibraryResponse = TerrainResultSchemas.library;
export const MediaTerrainGetRequest = TerrainTargetSchema;
export const MediaTerrainGetResponse = TerrainResultSchemas.get;
export const MediaTerrainSetSpecRequest = TerrainSetSpecRequestSchema;
export const MediaTerrainSetSpecResponse = TerrainResultSchemas.setSpec;
export const MediaTerrainSetInputRequest = TerrainSetInputRequestSchema;
export const MediaTerrainSetInputResponse = TerrainResultSchemas.setInput;
/** Resolves when the build ends: `built`, `needs-height-source`, or a failure (a cancel is `Build cancelled.`). */
export const MediaTerrainBuildRequest = TerrainBuildRequestSchema;
export const MediaTerrainBuildResponse = TerrainResultSchemas.build;
export const MediaTerrainCancelRequest = TerrainCancelRequestSchema;
export const MediaTerrainCancelResponse = TerrainResultSchemas.generic;
export const MediaTerrainPaintRequest = TerrainPaintRequestSchema;
export const MediaTerrainPaintResponse = TerrainResultSchemas.generic;
export const MediaTerrainRoadKeyRequest = TerrainRoadKeyRequestSchema;
export const MediaTerrainRoadKeyResponse = TerrainResultSchemas.roadKey;
export const MediaTerrainExportRequest = TerrainExportRequestSchema;
export const MediaTerrainExportResponse = TerrainResultSchemas.export;
export const MediaTerrainProgressPayload = TerrainProgressEventSchema;
export const MediaTerrainChangedPayload = TerrainChangedEventSchema;
export const MediaTerrainOpenPayload = TerrainOpenEventSchema;

// Sprites (Phase 106)
export const MediaSpriteLibraryRequest = SpriteLibraryRequestSchema;
export const MediaSpriteLibraryResponse = SpriteResultSchemas.library;
export const MediaSpriteGetRequest = SpriteTargetSchema;
export const MediaSpriteGetResponse = SpriteResultSchemas.get;
export const MediaSpriteSetSpecRequest = SpriteSetSpecRequestSchema;
export const MediaSpriteSetSpecResponse = SpriteResultSchemas.setSpec;
export const MediaSpriteSetReferenceRequest = SpriteSetReferenceRequestSchema;
export const MediaSpriteSetReferenceResponse = SpriteResultSchemas.generic;
export const MediaSpriteGenerateRequest = SpriteGenerateRequestSchema;
export const MediaSpriteGenerateResponse = SpriteResultSchemas.generate;
export const MediaSpriteCancelRequest = SpriteCancelRequestSchema;
export const MediaSpriteCancelResponse = SpriteResultSchemas.generic;
export const MediaSpritePatchFramesRequest = SpritePatchFramesRequestSchema;
export const MediaSpritePatchFramesResponse = SpriteResultSchemas.patchFrames;
export const MediaSpriteExportRequest = SpriteExportRequestSchema;
export const MediaSpriteExportResponse = SpriteResultSchemas.export;
export const MediaSpriteImportMapRequest = SpriteImportMapRequestSchema;
export const MediaSpriteImportMapResponse = SpriteResultSchemas.library;
export const MediaSpriteProgressPayload = SpriteProgressEventSchema;
export const MediaSpriteChangedPayload = SpriteChangedEventSchema;
export const MediaSpriteOpenPayload = SpriteOpenEventSchema;
export const MediaSpriteRenderReadyRequest = SpriteRenderReadyRequestSchema;
export const MediaSpriteRenderReadyResponse = SpriteResultSchemas.generic;
export const MediaSpriteRenderFramesRequest = SpriteRenderFramesRequestSchema;
export const MediaSpriteRenderFramesResponse = SpriteResultSchemas.generic;

// Maps (Phase 108)
export const MediaMapGetRequest = MapTargetSchema;
export const MediaMapGetResponse = MapResultSchemas.get;
export const MediaMapSetViewRequest = MapSetViewRequestSchema;
export const MediaMapSetViewResponse = MapResultSchemas.setView;
export const MediaMapSourcesResponse = MapSourcesResponseSchema;
export const MediaMapCacheRequest = MapCacheRequestSchema;
export const MediaMapCacheResponse = MapResultSchemas.cache;
export const MediaMapCaptureRequest = MapCaptureRequestSchema;
export const MediaMapCaptureResponse = GitOpResultOf(MapCaptureResultSchema);
export const MediaMapCaptureCancelRequest = MapCaptureCancelRequestSchema;
export const MediaMapCaptureCancelResponse = GitOpResultOf(z.object({ cancelled: z.boolean() }));
export const MediaMapCaptureProgressPayload = MapCaptureProgressEventSchema;
export const MediaMapOpenPayload = MapOpenEventSchema;
export const MediaSpriteRenderRequestPayload = SpriteRenderRequestEventSchema;
export const MediaModelProgressPayload = ModelGenerateProgressEventSchema;
export const MediaModelChangedPayload = ModelChangedEventSchema;
export const MediaModelOpenPayload = ModelOpenEventSchema;
/**
 * SF3D, the opt-in Tier 1 (Phase 103 Theme J): status / consent / install / cancel / uninstall /
 * generate — one channel, an `op` union, every answer a `GitOpResult`.
 */
export const MediaModelSf3dRequest = Sf3dRequestSchema;
export const MediaModelSf3dResponse = z.union([GitOpResultOf(z.union([Sf3dStatusSchema, Sf3dGenerateResultSchema])), GitOpResultSchema]);
export const MediaModelSf3dProgressPayload = Sf3dProgressEventSchema;

export const MediaFfmpegStatusResponse = z.object({ ffmpeg: FfmpegStatusSchema });

/**
 * `exportId` is minted by the renderer so it can cancel before the invoke
 * resolves. `defaultDir` seeds the save dialog (Settings ▸ Media's export
 * folder). Resolves `{dest}` on success; a dismissed dialog is `{ok:false,
 * kind:'error', message:'cancelled'}`.
 */
export const MediaExportRequest = z.object({
  exportId: z.string().min(1),
  source: MediaExportSourceSchema,
  format: MediaExportFormatSchema,
  options: MediaExportOptionsSchema.prefault({}),
  defaultDir: z.string().min(1).optional(),
});
export const MediaExportResponse = GitOpResultOf(z.object({ dest: z.string() }));

export const MediaExportCancelRequest = z.object({ exportId: z.string().min(1) });
export const MediaExportCancelResponse = GitOpResultSchema;

/**
 * Docs (Theme B) — one AI edit through the primary agent's headless CLI (the
 * `improve-field.ts` seam, generalised). The renderer sends the live markdown,
 * so unsaved edits are what the agent sees; `selection` scopes the edit.
 * Answers replacement markdown only — nothing is written until Accept.
 */
export const MediaDocEditRequest = z.object({
  repoId: z.string().min(1),
  project: MediaProjectNameSchema,
  path: MediaRelPathSchema,
  markdown: z.string().max(200_000),
  selection: z.string().max(50_000).optional(),
  prompt: z.string().trim().min(1).max(4000),
  agentId: z.string().min(1).optional(),
  /** A `LOOP_MODELS` id; mapped through `loopModelArgs` (claude only). */
  model: LoopModelSchema.optional(),
  ollamaModel: z.string().min(1).max(200).optional(),
});
export const MediaDocEditResponse = GitOpResultOf(z.object({ replacement: z.string() }));

/**
 * `content` is the raw markdown for `md` and the standalone HTML for `html`
 * and `pdf` (main prints it in a hidden window). A dismissed dialog answers
 * `{ok:false, message:'cancelled'}`, as `MediaExportRequest` does.
 */
export const MediaDocExportRequest = z.object({
  format: DocExportFormatSchema,
  /** File stem the save dialog proposes. */
  name: z.string().min(1).max(200),
  content: z.string().max(20_000_000),
  defaultDir: z.string().min(1).optional(),
});
export const MediaDocExportResponse = GitOpResultOf(z.object({ dest: z.string() }));

export const MediaChangedPayload = MediaChangedEventSchema;
export const MediaExportProgressPayload = MediaExportProgressEventSchema;

// --- chats (the Chats page) ----------------------------------------------------

const ChatIdSchema = z.string().min(1).max(120);

export const ChatsListResponse = z.object({ chats: z.array(ChatSummarySchema) });
export const ChatsGetRequest = z.object({ id: ChatIdSchema });
export const ChatsGetResponse = GitOpResultOf(z.object({ chat: ChatSchema }));
export const ChatsCreateRequest = z.object({
  engine: z.string().min(1).max(80),
  /** A custom agent to run as; `engine` is then its base CLI. */
  agentProfileId: z.string().regex(/^profile-[A-Za-z0-9_-]+$/).nullable().default(null),
  model: z.string().min(1).max(200).nullable().default(null),
  mode: ChatModeSchema.default(DEFAULT_CHAT_MODE),
  repoId: z.string().min(1).nullable().default(null),
  /**
   * A throwaway chat (Phase 110 Theme F, the Prompt Lab's comparison run): kept in memory only, never listed or
   * announced, and removed by main as soon as its turn ends.
   */
  ephemeral: z.boolean().optional(),
});
export const ChatsCreateResponse = GitOpResultOf(z.object({ chat: ChatSchema }));
export const ChatsUpdateRequest = z.object({
  id: ChatIdSchema,
  title: z.string().trim().min(1).max(200).optional(),
  pinned: z.boolean().optional(),
  engine: z.string().min(1).max(80).optional(),
  /** Set with `engine` (the base CLI) to run as a custom agent; `null` clears it. Absent leaves it unless `engine` changes. */
  agentProfileId: z.string().regex(/^profile-[A-Za-z0-9_-]+$/).nullable().optional(),
  model: z.string().min(1).max(200).nullable().optional(),
  mode: ChatModeSchema.optional(),
  repoId: z.string().min(1).nullable().optional(),
});
export const ChatsUpdateResponse = GitOpResultOf(z.object({ chat: ChatSchema }));
export const ChatsDeleteRequest = z.object({ ids: z.array(ChatIdSchema).min(1).max(500) });
export const ChatsDeleteResponse = GitOpResultSchema;
/**
 * `fromMessageId` rewinds the thread to that USER message before sending:
 * everything from it onward is dropped, and `text` (when given) replaces its
 * content — "edit" is `fromMessageId` + new text, "retry" is `fromMessageId`
 * alone.
 */
export const ChatsSendRequest = z.object({
  chatId: ChatIdSchema,
  text: z.string().max(200_000).optional(),
  attachments: z.array(ChatAttachmentSchema).max(10).optional(),
  fromMessageId: z.string().min(1).max(120).optional(),
});
export const ChatsSendResponse = GitOpResultOf(z.object({ messageId: z.string() }));
export const ChatsCancelRequest = z.object({ chatId: ChatIdSchema });
export const ChatsCancelResponse = GitOpResultSchema;
export const ChatsChangeDiffsRequest = z.object({ chatId: ChatIdSchema, changeSetId: z.string().min(1) });
export const ChatsChangeDiffsResponse = GitOpResultOf(
  z.object({ files: z.array(z.object({ path: z.string(), diff: FileDiffSchema })) }),
);
export const ChatsResolveChangesRequest = z.object({
  chatId: ChatIdSchema,
  changeSetId: z.string().min(1),
  decisions: z.array(ChatChangeDecisionSchema).min(1).max(1000),
});
export const ChatsResolveChangesResponse = GitOpResultOf(z.object({ changeSet: ChatChangeSetSchema }));
/** The skills the composer's `/` picker offers for `engine` (and the repo's own, when there is one). */
export const ChatsSkillsRequest = z.object({
  engine: z.string().min(1).max(80),
  repoId: z.string().min(1).nullable().default(null),
});
export const ChatsSkillsResponse = GitOpResultOf(z.object({ skills: z.array(ChatSkillSchema) }));
/**
 * The files the composer's `@` picker offers: the repo's tracked plus
 * untracked-not-ignored paths, or the chat's scratch directory when it has no
 * repo. Relative, `/`-separated; `truncated` when the cap was hit.
 */
export const ChatsFilesRequest = z.object({
  repoId: z.string().min(1).nullable().default(null),
  chatId: ChatIdSchema.nullable().default(null),
});
export const ChatsFilesResponse = GitOpResultOf(z.object({ files: z.array(z.string()), truncated: z.boolean() }));
export const ChatsEventPayload = ChatEventSchema;

// --- unified session view (Phase 146) -----------------------------------------

export const SessionHandoffModeSchema = z.enum(['auto', 'resume', 'handoff', 'fresh']);
export type SessionHandoffMode = z.infer<typeof SessionHandoffModeSchema>;

export const SessionSwitchViewRequest = z.object({
  sessionId: z.string().min(1).max(120),
  targetView: UnifiedSessionViewModeSchema,
  handoffMode: SessionHandoffModeSchema.default('auto'),
});
export const SessionSwitchViewResponse = GitOpResultOf(
  z.object({
    targetView: UnifiedSessionViewModeSchema,
    chatId: z.string().min(1).optional(),
    terminalId: z.string().min(1).optional(),
    syncTier: ProviderSyncTierSchema.optional(),
  }),
);

// --- database (Phase 61) -----------------------------------------------------

/**
 * Save (create or update) a connection.
 *
 * `password` is the one place a plaintext secret is allowed to cross IPC: it
 * is optional (omitted, an edit keeps the existing stored password unchanged)
 * and is handed to `credential-vault.ts` immediately on the main side — see
 * `ConnectionConfigSchema`'s own doc comment for why the persisted shape never
 * carries it.
 */
export const DbSaveConnectionRequest = z.object({
  connection: ConnectionConfigSchema,
  password: z.string().optional(),
});
export const DbSaveConnectionResponse = DbOpResultOf(ConnectionConfigSchema);

/**
 * `dbListConnections` answers the plain metadata array — name, provider, host, user; never a
 * password (`ConnectionConfigSchema` has no such field). Named here so the Vault's no-value test can hold it.
 */
export const DbListConnectionsResponse = z.array(ConnectionConfigSchema);

export const DbDeleteConnectionRequest = z.object({ id: z.string().min(1) });
export const DbDeleteConnectionResponse = DbOpResultSchema;

/**
 * Test a connection before (or instead of) saving it — there is no
 * test-connection UX anywhere else in the app today, so this is a new shape
 * rather than a reuse. Shares `DbSaveConnectionRequest`'s payload: testing an
 * unsaved edit needs the same not-yet-persisted password.
 */
export const DbTestConnectionRequest = DbSaveConnectionRequest;
export const DbTestConnectionResponse = DbOpResultSchema;

export const DbGetSchemaRequest = z.object({ connectionId: z.string().min(1) });
export const DbGetSchemaResponse = DbOpResultOf(SchemaTreeSchema);

/**
 * `dbQueryStart` resolves `void` immediately, exactly like `logStart` —
 * results stream over `dbQueryBatch`/`dbQueryDone`. A connection that cannot
 * be found or opened surfaces as a `dbQueryDone` carrying `error`, not as a
 * rejected `invoke`, so a failure to even begin is not a special case for the
 * caller.
 */
export const DbQueryStartRequest = z.object({
  connectionId: z.string().min(1),
  /** Correlates batches with the request that produced them, like `LogStartRequest`. */
  requestId: z.string().min(1),
  sql: z.string().min(1),
  /** Positional bind parameters for a parameterised statement (Phase 61 Theme H). */
  params: z.array(z.unknown()).optional(),
});
export const DbQueryCancelRequest = z.object({ requestId: z.string().min(1) });

export const DbQueryBatchEvent = z.object({
  requestId: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.unknown())),
});
export const DbQueryDoneEvent = z.object({
  requestId: z.string(),
  rowCount: z.number().int().nonnegative(),
  /** True when the stream stopped at the row cap rather than exhausting the result set. */
  truncated: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  /** Set when the query failed or the connection could not be reached. */
  error: z.string().optional(),
});

// --- knowledge (Phase 87) -----------------------------------------------------
//
// Read-only over the active repo's own `graphify-out/graph.json` — the app
// never runs graphify (phase doc, Decision 4). `knowledgeGetGraph` resolves
// once with the full lean-projected, laid-out graph, from `@midnite/studio-
// knowledge`'s cache when `built_at_commit` matches, or after a cold
// ForceAtlas2 pass in a `worker_threads` worker otherwise (Decision 3) — the
// cold-pass case reports progress on `EVENT_CHANNELS.knowledgeLayoutProgress`
// while the caller's `invoke` promise is still pending, exactly as
// `dbQueryStart` streams over `dbQueryBatch` while its own promise resolves
// immediately — except here the single `invoke` genuinely waits for the
// result, since Theme D has nothing paintable until a layout exists at all.

export const KnowledgeGetGraphRequest = RepoId.extend({
  /**
   * Which worker-computed layout to use (Phase 89 Theme E) — optional so a
   * caller from before this theme still gets ForceAtlas2 (`main`'s handler
   * defaults it the same way `layout-worker.ts` does). Requesting the same
   * `layoutId` twice for an unchanged graph is a cache hit, not a second
   * cold pass — see `@midnite/studio-knowledge`'s `layoutCacheKey`.
   */
  layoutId: KnowledgeLayoutIdSchema.optional(),
});
export const KnowledgeGetGraphResponse = KnowledgeResultOf(KnowledgeGraphPayloadSchema);

export const KnowledgeGetNodeDetailRequest = RepoId.extend({ nodeId: z.string().min(1) });
export const KnowledgeGetNodeDetailResponse = z.union([
  z.object({ ok: z.literal(true), value: KnowledgeNodeDetailSchema }),
  KnowledgeNodeDetailFailureSchema,
]);

/**
 * Theme F's greying check — a `stat`, not a `knowledgeGetGraph` call, so a
 * rail row can ask "does this repo have a graph at all" without paying for a
 * parse or, worse, a cold ForceAtlas2 layout it may never need. See
 * `CHANNELS.knowledgeCheckGraph`'s own doc comment.
 */
export const KnowledgeCheckGraphRequest = RepoId;
export const KnowledgeCheckGraphResponse = KnowledgeGraphExistsSchema;

/** `{repoId, done, total}` — a cold ForceAtlas2 pass advancing (Theme D's progress bar). */
export const KnowledgeLayoutProgressEvent = RepoId.extend({
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

// --- api client (Phase 66) ---------------------------------------------------
//
// Collections live repo-local under `.midnite/api/` in the *open* repository,
// so every one of these carries a `repoId`, resolved through the repo
// registry exactly as `repo-handlers.ts` does — never a raw path. Payload
// schemas here follow the `Db*` group's convention: a plain `export const X =
// z.object(…)`, no sibling `z.infer` type.

export const ApiListCollectionsRequest = z.object({ repoId: z.string().min(1) });
export const ApiListCollectionsResponse = ApiOpResultOf(z.array(ApiCollectionSummarySchema));

export const ApiReadCollectionRequest = z.object({
  repoId: z.string().min(1),
  collectionId: z.string().min(1),
});
export const ApiReadCollectionResponse = ApiOpResultOf(PostmanCollectionSchema);

export const ApiSaveCollectionRequest = z.object({
  repoId: z.string().min(1),
  collectionId: z.string().min(1),
  collection: PostmanCollectionSchema,
});
export const ApiSaveCollectionResponse = ApiOpResultSchema;

/**
 * No file path — `apiImportCollection` opens the native file picker in main
 * (`repoPickDirectory`'s `showOpenDialog` shape), the renderer never sees one.
 * A `value` of `null` on success is a cancelled dialog, not a failure.
 */
export const ApiImportCollectionRequest = z.object({ repoId: z.string().min(1) });
export const ApiImportCollectionResponse = ApiOpResultOf(ApiCollectionSummarySchema.nullable());

export const ApiDeleteCollectionRequest = z.object({
  repoId: z.string().min(1),
  collectionId: z.string().min(1),
});
export const ApiDeleteCollectionResponse = ApiOpResultSchema;

/**
 * No destination path — `apiExportCollection` opens the native save dialog in
 * main (`dialog.showSaveDialog`, defaulted to the collection's own file name),
 * the renderer never sees or picks one. Writes the identical bytes
 * `apiSaveCollection` would; there is no separate serialiser.
 */
export const ApiExportCollectionRequest = z.object({
  repoId: z.string().min(1),
  collectionId: z.string().min(1),
});
export const ApiExportCollectionResponse = ApiOpResultSchema;

/**
 * `requestId` mirrors `DbQueryStartRequest` — how `apiCancelRequest` finds the
 * in-flight operation to abort. `collectionVariables` is the collection's own
 * `variable[]`, the first of the two `{{var}}` tiers this resolves.
 * `environmentId` (Phase 70 Theme A) names the second, higher-precedence
 * tier — `null` for "no environment selected", never a variable *value*: main
 * loads the merged environment from disk itself, which is the whole reason a
 * secret survives only as far as the outgoing request and never reaches
 * renderer memory through this channel.
 */
/**
 * `collectionId`/`itemPath` are carried here purely so the send engine can
 * hand them to Theme D's history recorder alongside the resolved URL and the
 * secret-typed environment values it already has in scope at the exact
 * moment they are needed — nothing about *sending* the request reads either
 * field. Both default `null`: a send with no known collection item (there is
 * none today, but nothing requires one) still records a history row, just
 * one that cannot be re-opened as a tab.
 */
export const ApiSendRequestRequest = z.object({
  repoId: z.string().min(1),
  requestId: z.string().min(1),
  draft: ApiRequestDraftSchema,
  collectionVariables: z.array(PostmanVariableSchema),
  environmentId: z.string().nullable().default(null),
  timeoutMs: z.number().int().positive().optional(),
  collectionId: z.string().nullable().default(null),
  itemPath: z.array(z.string()).nullable().default(null),
});
export const ApiSendRequestResponse = ApiOpResultOf(ApiResponseSchema);

/**
 * No payload — `apiPickBinaryFile` opens the native file picker in main with
 * no repo-scoped filter, the same as `apiImportCollection`'s dialog. A
 * `value` of `null` on success is a cancelled dialog, not a failure.
 */
export const ApiPickBinaryFileResponse = ApiOpResultOf(z.string().nullable());

export const ApiCancelRequestRequest = z.object({ requestId: z.string().min(1) });
/** A cancel on an unknown id is a no-op `{ok:true}`, not an error. */
export const ApiCancelRequestResponse = ApiOpResultSchema;

// --- api client environments (Phase 70 Theme A) ------------------------------
//
// Mirrors the collection group immediately above it: every op takes a
// `repoId`, resolved through the repo registry, never a raw path.
// `environmentId` is the file name — `apiListEnvironments`/`apiSaveEnvironment`
// (on create) are the only source of one, exactly as `collectionId` works.

export const ApiListEnvironmentsRequest = z.object({ repoId: z.string().min(1) });
export const ApiListEnvironmentsResponse = ApiOpResultOf(z.array(ApiEnvironmentSummarySchema));

export const ApiReadEnvironmentRequest = z.object({
  repoId: z.string().min(1),
  environmentId: z.string().min(1),
});
export const ApiReadEnvironmentResponse = ApiOpResultOf(PostmanEnvironmentSchema);

/**
 * `environmentId: null` creates a new environment file (`saveEnvironment`
 * slugifies `environment.name`, de-duplicating exactly as `importCollection`
 * does); non-null overwrites the existing one. `confirmed` defaults `false` —
 * the renderer only ever sets it `true` on the resend that follows a
 * `needs-confirm` outcome the user accepted.
 */
export const ApiSaveEnvironmentRequest = z.object({
  repoId: z.string().min(1),
  environmentId: z.string().min(1).nullable(),
  environment: PostmanEnvironmentSchema,
  confirmed: z.boolean().optional().default(false),
});
export const ApiSaveEnvironmentResponse = ApiOpResultOf(SaveEnvironmentOutcomeSchema);

export const ApiDeleteEnvironmentRequest = z.object({
  repoId: z.string().min(1),
  environmentId: z.string().min(1),
});
export const ApiDeleteEnvironmentResponse = ApiOpResultSchema;

// --- api client request history (Phase 70 Theme D) ---------------------------
//
// `.midnite/api/history.local.json` — gitignored by Theme A's `.gitignore`
// (it lives beside the environment overlays under `.midnite/api/`), 200
// entries capped, evicting oldest-first. Recording itself is not its own
// channel: `sendApiRequest`'s own handler appends a row after every settled
// response, since only main ever has the resolved URL and the secret-typed
// environment values a row's redaction needs. These two are the renderer's
// only way to read or clear what accumulates.

export const ApiListHistoryRequest = z.object({ repoId: z.string().min(1) });
export const ApiListHistoryResponse = ApiOpResultOf(z.array(ApiHistoryEntrySchema));

export const ApiClearHistoryRequest = z.object({ repoId: z.string().min(1) });
export const ApiClearHistoryResponse = ApiOpResultSchema;

// --- api client scripts (Phase 70 Theme B) -----------------------------------
//
// `collectionId` is what the trust check (`collection-trust.ts`) reads —
// **every** collection is checked, however it arrived on this machine
// (Decision 2: an imported collection is not trusted by that act alone).
// `environmentId`/`collectionVariables` name the same two `{{var}}` tiers
// `ApiSendRequestRequest` already carries, for the identical reason: the
// renderer hands over an id, never a variable *value*, so a secret-typed
// environment row is loaded fresh in main immediately before the run and
// never crosses the wire from the renderer's side.

/**
 * `runAnyway` is what lets *Run once* skip the trust gate for exactly this
 * one call without writing a marker anywhere — `apiSetScriptTrust` is the
 * only thing that persists a decision, and *Run once* deliberately never
 * calls it. Defaulted `false`: every call site but the consent bar's own
 * "Run once" button omits it entirely.
 */
export const ApiRunScriptRequest = z.object({
  repoId: z.string().min(1),
  collectionId: z.string().min(1),
  source: z.string(),
  environmentId: z.string().nullable(),
  collectionVariables: z.array(PostmanVariableSchema),
  request: z.object({
    method: z.string(),
    url: z.string(),
    headers: z.record(z.string(), z.string()),
  }),
  response: ApiResponseSchema.pick({
    status: true,
    statusText: true,
    headers: true,
    body: true,
    bodyIsJson: true,
  }).nullable(),
  timeoutMs: z.number().int().positive().optional(),
  runAnyway: z.boolean().optional().default(false),
});
export const ApiRunScriptResponse = ApiOpResultOf(ScriptRunOutcomeSchema);

/** `trusted: true` is *Always for this collection*; `false` is *Never* — both
 *  are an explicit, persisted decision the consent bar stops asking about;
 *  there is no `null`/unset arm here because unset is simply "no marker
 *  written yet", which is the read side's (`collection-trust.ts`) concern,
 *  not a value this write ever sends. */
export const ApiSetScriptTrustRequest = z.object({
  repoId: z.string().min(1),
  collectionId: z.string().min(1),
  trusted: z.boolean(),
});
export const ApiSetScriptTrustResponse = ApiOpResultSchema;

// --- api client collection runner (Phase 70 Theme C) -------------------------
//
// `runId` is generated by the renderer (a fresh id per Run click), exactly as
// `requestId` is for `apiSendRequest` — it is what `apiCancelRun` and the two
// `EVENT_CHANNELS` entries below correlate against, and what lets the store
// tell a superseded run's late events apart from the current one.
// `environmentId`/`runAnyway` mirror `ApiSendRequestRequest`/`ApiRunScriptRequest`
// exactly, for the identical reasons named on each of those.

export const ApiRunCollectionRequest = z.object({
  runId: z.string().min(1),
  repoId: z.string().min(1),
  collectionId: z.string().min(1),
  environmentId: z.string().nullable(),
  target: ApiRunTargetSchema,
  timeoutMs: z.number().int().positive().optional(),
  runAnyway: z.boolean().optional().default(false),
});
export const ApiRunCollectionResponse = ApiOpResultOf(ApiRunStartOutcomeSchema);

export const ApiCancelRunRequest = z.object({ runId: z.string().min(1) });
/** An abort on an unknown/already-finished `runId` is a no-op `{ok:true}`,
 *  the same race `apiCancelRequest` already treats as normal. */
export const ApiCancelRunResponse = ApiOpResultSchema;

/* --- crash & error reporting (Phase 65) ---------------------------------- */

/**
 * Where a report came from.
 *
 * Three, and only three, because each is a distinct place the renderer can
 * learn about a failure: a React error boundary's `componentDidCatch`, the
 * window's `error` event, and its `unhandledrejection` event. A `source` that
 * meant "somewhere" would make the field decoration rather than triage.
 */
export const ErrorReportSourceSchema = z.enum(['boundary', 'window-error', 'unhandled-rejection']);
export type ErrorReportSource = z.infer<typeof ErrorReportSourceSchema>;

/**
 * One crash, renderer → main.
 *
 * **Every string is capped**, the way `PerfMarkSchema` caps its `name`. This is
 * not tidiness: an unbounded string arriving over IPC from a renderer that is
 * already misbehaving is a second failure mode layered on the first, and the
 * renderer truncates to these same limits before sending (see
 * `app/src/lib/report.ts`) so a cap is never the reason a report is rejected.
 *
 * `role` is `'main' | 'popout'` rather than the full `WindowRole` union: what a
 * triage needs to know is whether the surface that blanked was the app or a
 * satellite of it, and `view` already says which surface.
 */
export const ErrorReportSchema = z.object({
  source: ErrorReportSourceSchema,
  /** The error's constructor name — `TypeError`, `ZodError`, … */
  name: z.string().max(128),
  message: z.string().max(1024),
  /** May be empty: a thrown non-`Error` has no stack, and the report is still worth having. */
  stack: z.string().max(8192),
  /** React's own frame list, present only on a `'boundary'` report. */
  componentStack: z.string().max(8192).optional(),
  /** The `ViewId` on screen at send time, so a report says which surface blanked. */
  view: z.string().max(64).optional(),
  role: z.enum(['main', 'popout']),
  /** Epoch milliseconds, taken in the renderer — main's clock is the same one. */
  at: z.number(),
});
export type ErrorReport = z.infer<typeof ErrorReportSchema>;

/** `null` when the sink never opened — a read-only volume, or a boot that failed before it. */
export const ReportLogPathResponse = z.object({ path: z.string().nullable() });

/** The diagnostics block, already redacted. Empty when there is nothing to report. */
export const ReportBundleResponse = z.object({ text: z.string() });

/** An app's slug on midnite-apps' tracker — `midnite-studio`. It becomes a `--label`, so its shape is fixed. */
export const AppIssueAppSchema = z.string().max(64).regex(ISSUE_APP_PATTERN, 'not a midnite app slug');

/**
 * File an issue on `bilo-io/midnite-apps` — Phase 93.
 *
 * `title` is capped the same 1 KB `ErrorReportSchema.message` is; `body` reuses
 * `FORGE_BODY_MAX` (65,536), the same generous ceiling every other forge write
 * body carries, since it is a description plus a diagnostics block rather than
 * a short line. `kind` picks the label pair (`features/report/main/app-issue.ts`, with `app`) and the
 * composer's default title prefix — it never reaches `gh` as a flag of its own.
 */
export const AppIssueSubmitRequestSchema = z.object({
  title: z.string().trim().min(1, 'a title is required').max(1024),
  body: z.string().max(FORGE_BODY_MAX),
  kind: z.enum(['bug', 'feature']),
  /**
   * Which app the issue is about (Report feature, PR B of the suite-wide reporter): its `app: <slug>`
   * label. Optional on the wire — Studio's reports predate it — and defaulted to Studio's slug.
   */
  app: AppIssueAppSchema.default(DEFAULT_ISSUE_APP),
});
export type AppIssueSubmitRequest = z.infer<typeof AppIssueSubmitRequestSchema>;

/**
 * What filing an app issue answers with.
 *
 * Extends {@link ForgeWriteResultSchema} rather than introducing a new result
 * shape — this write can fail exactly the way every other `gh` write can (not
 * installed, not authenticated, refused), so the envelope that already covers
 * that earns its keep here too. `url` is the one addition: `gh issue create`
 * prints the created issue's URL on success, parsed defensively, so a parse
 * miss on some future `gh` version is a missing convenience link, not a
 * reported failure for an issue that was in fact filed.
 */
export const AppIssueSubmitResultSchema = ForgeWriteResultSchema.extend({
  url: z.string().nullable().default(null),
});
export type AppIssueSubmitResult = z.infer<typeof AppIssueSubmitResultSchema>;

/*
  The rest of the report bridge (the report feature, `packages/features/report`). The dialog reaches
  main through `report.*` and nothing else, so an app wires one namespace, not four: these three
  stand in for `forge.cliStatus`, `shell.openExternal` and `clipboard.writeText`, each narrowed to
  what reporting needs.
*/

/** `gh`'s readiness, for the dialog to choose between Submit and Continue on GitHub. */
export const ReportGhStatusResponse = ForgeCliStatusSchema;

/**
 * Open one of midnite-apps' issue pages — the prefilled form, or the issue just filed. Jailed to
 * {@link APP_ISSUES_URL_PREFIX} here AND re-checked in the handler, unlike `OpenExternalRequest`'s
 * protocol-only allowlist: an app with nothing else to open gets no general-purpose opener.
 */
export const ReportOpenUrlRequest = z.object({
  url: z
    .string()
    .max(APP_ISSUE_URL_MAX)
    .refine(isAppIssuesUrl, { message: `only ${APP_ISSUES_URL_PREFIX} pages can be opened` }),
});
export const ReportOpenUrlResponse = GitOpResultSchema;

/**
 * Copy report: the whole title and body, so it is capped like a body rather than at
 * `CLIPBOARD_MAX_LENGTH` — a report with its diagnostics tail runs far past 8 KB.
 */
export const ReportCopyRequest = z.object({
  text: z.string().min(1).max(FORGE_BODY_MAX + 1026),
});
export const ReportCopyResponse = ClipboardWriteTextResponse;

// --- MCP server (Phase 57 Themes E, F) --------------------------------------
//
// The tool contract itself (`MCP_TOOLS`, `McpRequest`/`McpResponse`) lives in
// `../mcp.ts`, not here — these three are the Settings page's own read/write
// of main's enable flag and diagnostics, mirroring `VideoRootGetResponse`'s
// shape exactly, and are served over `ipcMain` like every other Settings
// control (the MCP tool socket itself is a separate transport entirely).

/**
 * `enabled` is the persisted flag; `running`/`socketPath` are live facts a
 * crashed-then-restarted bind can disagree with the flag about. `shimPath` is
 * the on-disk `mcp-shim.js` this build actually ships — resolved the same way
 * the packaged app resolves it, so the Settings page's printed
 * `claude mcp add` line is never a guess. `allowUi` (Phase 81 Theme F) is the
 * second, narrower switch under this one — whether `ui.navigate`/`ui.command`
 * may actually act, never widening what `enabled` alone already exposed.
 */
export const McpGetResponse = z.object({
  enabled: z.boolean(),
  running: z.boolean(),
  socketPath: z.string().nullable(),
  shimPath: z.string().nullable(),
  allowUi: z.boolean(),
  /** Phase 97 Theme D's third switch — whether `workflow_gate_decide` may actually decide anything. */
  allowGateDecide: z.boolean(),
  /** Phase 99 Theme G's fourth switch — whether the `model_*` tools that change a model may act. */
  allowModels: z.boolean(),
  /** Phase 107 Theme D's fifth switch — whether the `game_*` tools that create, run or drive a game may act. */
  allowGames: z.boolean(),
  /** Phase 105 Theme J's sixth switch — whether the `terrain_*` tools that change a terrain, build or export may act. */
  allowTerrains: z.boolean(),
  /** Phase 106 Theme K's seventh switch — whether the sprite tools that change an asset, start a job or export may act. */
  allowSprites: z.boolean(),
  /** Phase 108 Theme I's eighth switch — whether `map_goto` and `map_capture_terrain` may move the view or capture a map. */
  allowMaps: z.boolean(),
  /** Phase 101 Theme H's ninth switch — whether the `music_*` tools that change a song may act. */
  allowMusic: z.boolean(),
  /** Phase 109 Theme D's tenth switch — whether any `companion_*` tool answers, reads included. */
  allowCompanionSettings: z.boolean(),
  /** Phase 114 Theme E's eleventh switch — whether any `settings_*` tool answers, reads included. */
  allowSettings: z.boolean(),
});
/**
 * All three fields optional so the master switch and the two narrower
 * switches stay independent controls over one channel rather than needing
 * three: a request touches only the field it means to change, and the
 * handler (`mcp-handlers.ts`) reads the current value of whichever field is
 * absent.
 */
export const McpSetRequest = z.object({
  enabled: z.boolean().optional(),
  allowUi: z.boolean().optional(),
  allowGateDecide: z.boolean().optional(),
  allowModels: z.boolean().optional(),
  allowGames: z.boolean().optional(),
  allowTerrains: z.boolean().optional(),
  allowSprites: z.boolean().optional(),
  allowMaps: z.boolean().optional(),
  allowMusic: z.boolean().optional(),
  allowCompanionSettings: z.boolean().optional(),
  allowSettings: z.boolean().optional(),
});
/** `error` is set when turning a switch on failed to bind (e.g. the 104-byte `sun_path` ceiling) — the flags are still persisted either way. */
export const McpSetResponse = McpGetResponse.extend({ error: z.string().optional() });

/** One row of the last-50 audit ring (`main/mcp/audit.ts`). `tool` stays a plain string here — see `McpCallEntry` in `../mcp.ts` for the `McpToolId`-typed shape main actually keeps. */
export const McpCallEntrySchema = z.object({
  at: z.number(),
  tool: z.string(),
  repoPath: z.string(),
  ok: z.boolean(),
  ms: z.number(),
});
export const McpCallsResponse = z.object({ calls: z.array(McpCallEntrySchema) });

// --- the companion's grounding (Phase 79 Theme B) ---------------------------
//
// The response shapes themselves live in `../companion.ts` beside the state
// machine and the phrase banks — `summariseDigest` reads a `CompanionDigest`,
// so the schema and the function that speaks it belong in one module. Only
// the two request shapes are here, where every other channel's are.

/**
 * `repoPath` rather than a `RepoId` extension, and nullable.
 *
 * Nullable because "no repo open" is a real state the companion still greets
 * in — the snapshot comes back with `repo: null` and a `repos` count, which is
 * exactly what the "shall I open one?" branch of the script needs.
 *
 * A path rather than an id for the reason `McpRepoTarget` gives (`../mcp.ts`):
 * the handler resolves it through the same registry check every MCP tool
 * makes, and it may name a linked worktree whose branch differs from the
 * repo's own `headRef`.
 */
export const CompanionSnapshotRequest = z.object({
  repoPath: z.string().min(1).nullable(),
});

/**
 * The digest always needs a repository — there is nothing to summarise
 * without one — so unlike the snapshot this path is required.
 *
 * `since` is optional and, when absent, main reads the per-repo "last
 * greeted" mark from `companion.json` under `userData` (Decision 11), falling
 * back to seven days for a repo it has never greeted. A caller may pass one to
 * ask for a specific window; `mark` says whether answering also *moves* that
 * mark forward, so a script that re-reads the same digest twice does not
 * silently narrow its own window to nothing.
 */
export const CompanionDigestRequest = z.object({
  repoPath: z.string().min(1),
  since: z.number().nonnegative().optional(),
  mark: z.boolean().optional(),
});

/**
 * One headless question for the installed agent CLI (Phase 79 Theme E).
 *
 * `kind` chooses the system prompt main builds, not a different channel: both
 * jobs spawn the same CLI the same way and differ only in what they ask it
 * for, so a second channel would be two registrations of one handler.
 * `'route'` asks for an intent, `'summarise'` asks for two to four sentences
 * of speech.
 *
 * `snapshot` is the grounding, passed *in* rather than re-composed in the
 * handler: the renderer already has the snapshot it greeted with, and asking
 * main to rebuild one would put five subprocesses on the path of a sentence
 * the user just typed. `null` is the honest value when the companion has none.
 *
 * `agentId` names the roster entry to run. It comes from the renderer because
 * `primaryAgent` is a *renderer* preference (`ui-store.ts`), which main has no
 * copy of; an absent or unrunnable id falls back to the first roster entry
 * with a known print mode, and to a `{ok:false}` envelope when there is none.
 *
 * `personality`/`aboutUser` are Settings ▸ Companion ▸ Personality's two
 * free-text fields (Ad Hoc), the same reason `agentId` travels here rather
 * than being read in main: both are *renderer* preferences (`ui-store.ts`).
 * Optional and, via their schemas, already trimmed and capped at the IPC
 * boundary — `buildAskPrompt` (`main/companion/ask.ts`) still treats an empty
 * or absent value as "not set" rather than assuming a validated caller.
 */
export const CompanionAskRequest = z.object({
  kind: z.enum(COMPANION_ASK_KINDS),
  text: z.string().min(1),
  /** Where to run the CLI. `null` runs it in the home directory — no repo is open. */
  repoPath: z.string().min(1).nullable(),
  agentId: z.string().min(1).optional(),
  /**
   * Phase 154 Theme H: the custom agent the companion thinks through, when one is chosen. Main runs it with
   * the profile's model, prompt file and private MCP socket; a deleted one falls back to `agentId`.
   */
  agentProfileId: z.string().regex(/^profile-[A-Za-z0-9_-]+$/).optional(),
  snapshot: CompanionSnapshotSchema.nullable().optional(),
  personality: CompanionPersonalitySchema.optional(),
  aboutUser: CompanionAboutUserSchema.optional(),
  /**
   * Views, settings pages, commands (by tier) and skills — Phase 81 Theme E.
   * Optional so an older renderer, or a test that skips it, gets the `route`
   * prompt exactly as it read before this field existed: `buildAskPrompt`
   * treats an absent vocabulary as "say nothing about it", not as an empty one.
   */
  vocabulary: CompanionVocabularySchema.optional(),
  /**
   * What a `'persona'` ask writes from (Phase 109 Theme H): an interview's
   * answers or a tweak's instruction, the target field and its current text.
   * Required by that kind and ignored by the others — `askCompanion` answers a
   * `'persona'` ask without it with a `{ok:false}` rather than a guess.
   */
  persona: CompanionPersonaRequestSchema.optional(),
});

/**
 * The reply, in the envelope.
 *
 * `{ok:false, kind:'error'}` is what "no agent CLI is installed", "it timed
 * out" and "it printed something that was not the shape it was asked for" all
 * come back as — every one of which the script has a spoken line for, and none
 * of which is an exception. See `main/companion/ask.ts`.
 */
export const CompanionAskResponse = GitOpResultOf(CompanionAskReplySchema);

// --- steering the window: the ui.* MCP tools (Phase 81 Theme F) ------------

/**
 * One action an agent may ask the main window to take, shared between the
 * MCP `ui.state`/`ui.navigate`/`ui.command` tools' own inputs and the
 * main→renderer request that actually carries an action out
 * ({@link CompanionUiRequestSchema} below).
 *
 * `command`'s `id` is checked against `isCommandId` here — the same total
 * `CommandId` union `ui.command`'s own input schema uses (`mcp.ts`) — so an
 * id that is not even a real `CommandId` is refused before it ever reaches
 * `ui-bridge.ts`'s pending map. Whether a *real* id's tier
 * (`direct`/`confirm`/`never`) allows it is a renderer-only decision
 * (`COMMAND_ACCESS`, `features/palette/safety.ts`) — never checked here or
 * in main, so main can never be talked into a different table (Finding 6 /
 * the phase's own guardrail).
 */
export const CompanionUiActionSchema = z.discriminatedUnion('kind', [
  /** `ui.state`'s request — no fields, since the answer is read entirely from the renderer's own stores. */
  z.object({ kind: z.literal('state') }),
  z.object({
    kind: z.literal('navigate'),
    view: z.enum(VIEW_IDS),
    page: z.enum(SETTINGS_PAGE_IDS).optional(),
    issue: z.number().int().positive().optional(),
  }),
  z.object({
    kind: z.literal('command'),
    id: z.string().refine(isCommandId, 'not a known command id'),
  }),
  /*
   * Phase 109 Theme D — the `companion_*` MCP tools. `setting` goes through
   * `settings-apply.ts`'s `applyCompanionSetting` with `source: 'mcp'`, so its
   * tier, guards and value schema are checked in the renderer — never here,
   * and never in main. `value` stays `unknown` on the wire for that reason.
   */
  z.object({
    kind: z.literal('setting'),
    key: CompanionSettingKeySchema,
    value: z.unknown(),
    /**
     * Phase 114 Theme C: main's `allowUi` switch. A change may reveal its control (open the page, ring
     * it) only when this is `true`, because `ui.reveal` and `ui.navigate` refuse without it. Absent is
     * read as off, so an older sender never navigates the window.
     */
    reveal: z.boolean().optional(),
  }),
  /** `companion_settings_get`'s request — every settable key's current value. */
  z.object({ kind: z.literal('settingsState') }),
  /** `companion_voices_list`'s request — the system voices, which only the renderer can list. */
  z.object({ kind: z.literal('voices') }),
  /*
   * Phase 109 Theme G — the `companion_profile_*` tools. Profiles live in the
   * renderer's store like every companion setting, so each tool is one of
   * these arms; the renderer's `profiles.ts` does the work, and asks the user
   * before a delete or an overwrite.
   */
  z.object({ kind: z.literal('profileList') }),
  CompanionProfileNameInputSchema.extend({ kind: z.literal('profileSave') }),
  CompanionProfileNameInputSchema.extend({ kind: z.literal('profileSwitch') }),
  CompanionProfileNameInputSchema.extend({ kind: z.literal('profileDelete') }),
  /* Phase 111 Theme E — the `companion_agent_*` tools and `companion_models_list`, answered by the renderer's `ui-requests.ts`. */
  z.object({ kind: z.literal('agentState') }),
  CompanionAgentSetInputSchema.extend({ kind: z.literal('agentSet') }),
  CompanionModelsListInputSchema.extend({ kind: z.literal('modelsList') }),
  /*
   * Phase 114 Theme E — the `settings_*` tools. `settingsList` answers `settings_list` (optionally one
   * page) and `settings_get` (one `key`); `settingApply` answers `settings_set` (`value`) and
   * `settings_reset` (`reset: true`, the spec's own default). The key is checked against the live
   * registry and the value against its spec by the renderer's setter (`source: 'mcp'`), never here.
   */
  z.object({
    kind: z.literal('settingsList'),
    page: z.enum(SETTINGS_PAGE_IDS).optional(),
    key: SettingKeyInputSchema.optional(),
    /** Main's `allowCompanionSettings`: the companion's own keys are listed only when it is on. Absent is off. */
    companion: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('settingApply'),
    key: SettingKeyInputSchema,
    value: z.unknown(),
    reset: z.boolean().optional(),
    /** Main's `allowUi`, as on `setting`: the control is revealed only when `ui.navigate` could. */
    reveal: z.boolean().optional(),
    /** Main's `allowCompanionSettings`: a companion key is refused unless it is on. Absent is off. */
    companion: z.boolean().optional(),
  }),
  /*
   * Phase 112 Theme A — reveal one resource, or find candidates for a
   * description. Both ride `companionUiRequest`; no new channel. The MCP tools
   * that send them (`ui.reveal`/`ui.find`) are Theme I's.
   */
  z.object({ kind: z.literal('reveal'), ref: ResourceRefSchema }),
  z.object({
    kind: z.literal('find'),
    query: z.string().min(1),
    kinds: z.array(ResourceKindSchema).optional(),
    limit: z.number().int().positive().max(20).optional(),
  }),
]);
export type CompanionUiAction = z.infer<typeof CompanionUiActionSchema>;

/**
 * The success value a reply carries — shaped per action, discriminated on
 * `did` rather than folded into one loose `{ did: string }`: `ui.state`'s
 * answer is the whole window-state snapshot (`mcp.ts`'s `ui.state` output),
 * not a verb, and giving it its own arm keeps every reply fully typed end to
 * end rather than trusting an `unknown` cast at the tool boundary.
 */
export const CompanionUiResultValueSchema = z.union([
  z.object({
    did: z.literal('state'),
    activeView: z.enum(VIEW_IDS),
    settingsPage: z.enum(SETTINGS_PAGE_IDS).nullable(),
    detached: z.array(WindowRoleSchema),
    repoPath: z.string().nullable(),
    locked: z.boolean(),
    lastRevealed: ResourceRefSchema.nullable().optional(),
  }),
  z.object({ did: z.enum(['navigated', 'focused-window']), view: z.enum(VIEW_IDS) }),
  z.object({ did: z.literal('ran'), label: z.string() }),
  /** A `setting` action's outcome — the `companion_settings_set` answer as it stands. */
  CompanionSettingsSetOutputSchema.extend({ did: z.literal('setting') }),
  z.object({
    did: z.literal('settingsState'),
    values: z.partialRecord(CompanionSettingKeySchema, z.unknown()),
    locked: z.boolean(),
  }),
  z.object({
    did: z.literal('voices'),
    system: z.array(CompanionSystemVoiceSchema),
    selected: z.object({ local: CompanionLocalVoiceIdSchema.nullable(), system: z.string().nullable() }),
  }),
  /** `companion_profile_list`'s answer, built in the renderer (Phase 109 Theme G). */
  CompanionProfileListOutputSchema.extend({ did: z.literal('profileList') }),
  /** A profile write's outcome — `companion_profile_save`/`_switch`/`_delete`'s answer as it stands. */
  CompanionProfileOpOutputSchema.extend({ did: z.enum(['profileSave', 'profileSwitch', 'profileDelete']) }),
  CompanionAgentGetOutputSchema.extend({ did: z.literal('agentState') }),
  CompanionAgentSetOutputSchema.extend({ did: z.literal('agentSet') }),
  CompanionModelsListOutputSchema.extend({ did: z.literal('modelsList') }),
  /* Phase 114 Theme E — `settings_list`/`settings_get` (with `help` per row) and a `settingApply`'s outcome. */
  SettingsListOutputSchema.extend({
    did: z.literal('settingsList'),
    settings: z.array(SettingsMcpEntrySchema.extend({ help: z.string() })),
  }),
  SettingsSetOutputSchema.extend({ did: z.literal('settingApply') }),
  /* Phase 112 — a `reveal` that landed, and a `find`'s candidates (titles and ids only, never bodies). */
  /* `did` stays `revealed` even when a detached page was focused — `focused-window` is `navigate`'s own arm, keyed on `view`. */
  z.object({ did: z.literal('revealed'), ref: ResourceRefSchema, label: z.string(), focusedWindow: z.boolean() }),
  z.object({
    did: z.literal('found'),
    matches: z.array(z.object({ ref: ResourceRefSchema, title: z.string(), detail: z.string().optional() })),
  }),
]);
export type CompanionUiResultValue = z.infer<typeof CompanionUiResultValueSchema>;

/**
 * The tree's first main→renderer request/reply (Phase 81 Theme F, Decision
 * 12) — everything else crossing this direction is `menu.ts`'s one-way
 * `webContents.send(EVENT_CHANNELS.menuCommand, …)`, with no reply at all.
 * Sent only to `getMainWindow()` (`main/companion/ui-bridge.ts`), never the
 * focused window — a menu item is by definition on the focused window; an
 * agent's request is not (Finding 6 / the IPC-pair bullet).
 */
export const CompanionUiRequestSchema = z.object({
  id: z.string().min(1),
  action: CompanionUiActionSchema,
});
export type CompanionUiRequest = z.infer<typeof CompanionUiRequestSchema>;

/**
 * The renderer's one-way reply (`ipcRenderer.send`, not `invoke`): main is
 * already holding a pending promise keyed by `id` (`ui-bridge.ts`), so a
 * second return value from `invoke` would carry nothing `send` cannot.
 */
export const CompanionUiReplySchema = z.object({
  id: z.string().min(1),
  result: GitOpResultOf(CompanionUiResultValueSchema),
});
export type CompanionUiReply = z.infer<typeof CompanionUiReplySchema>;
/**
 * `CompanionUiReply['result']` on its own — named because `GitOpResult<T>`'s
 * conditional-type definition *distributes* over a union `T`
 * (`CompanionUiResultValue` is one), which yields a differently-shaped type
 * than this schema's own `z.infer` (one `{ ok: true; value: A | B | C }`
 * rather than three separate `{ ok: true; value: A }` members) — structurally
 * overlapping but not mutually assignable. `ui-bridge.ts` and `tools.ts` both
 * use this alias rather than `GitOpResult<CompanionUiResultValue>` so every
 * hand and every `req.result` off `CompanionUiReplySchema.safeParse` agree on
 * the same one.
 */
export type CompanionUiReplyResult = CompanionUiReply['result'];

// --- the companion's voice (Phase 79 Theme F) -------------------------------

/**
 * One recorded utterance, on its way to a cloud recogniser.
 *
 * `z.instanceof(Uint8Array)` for the reason `PtySnapshotResponse` and
 * `SessionsTranscriptResponse` give: the bytes are structured-cloned across
 * the boundary, and base64 would cost a third more wire and two copies of a
 * payload that is already megabytes at its cap.
 *
 * `mime` travels with the bytes rather than being assumed, because the
 * provider is told what it is being sent and `MediaRecorder` does not always
 * honour the type it was asked for — Chromium may hand back plain
 * `audio/webm` where `audio/webm;codecs=opus` was requested, and a provider
 * told the wrong container answers 400.
 *
 * `providerId` is optional: absent means "whichever provider the user
 * configured", which is what the mic button sends. Settings sends it
 * explicitly so a Test can target the provider being edited.
 */
export const CompanionTranscribeRequest = z.object({
  audio: z.instanceof(Uint8Array),
  mime: z.string().min(1),
  providerId: SttProviderIdSchema.optional(),
});
export const CompanionTranscribeResponse = GitOpResultOf(z.object({ text: z.string() }));

/**
 * One chunk of text to speak, already produced by `chunkForSpeech` — the
 * local voice engine synthesizes one utterance at a time, matching
 * `speechSynthesis`'s own per-utterance granularity (Phase 80 Theme C).
 *
 * `voice` is optional and defaults to `COMPANION_LOCAL_VOICE_DEFAULT`
 * (`af_heart`) in `tts.ts` when absent or unrecognised — Ad Hoc: a per-engine
 * voice selection joined `companionVoice`'s existing `speechSynthesis` picker.
 */
export const CompanionTtsSynthesizeRequest = z.object({
  text: z.string().min(1),
  voice: CompanionLocalVoiceIdSchema.optional(),
});

/**
 * A WAV clip, or the reason there isn't one.
 *
 * `mime` travels with the bytes for the same reason `CompanionTranscribeRequest`
 * sends one: a consumer should be told what it's holding rather than assuming.
 * The failure arm covers everything from "the native module isn't available on
 * this platform" to "the model failed to load" to "synthesis threw" — all of
 * which `speaker.ts` treats identically, by falling back to `speechSynthesis`.
 */
export const CompanionTtsSynthesizeResponse = GitOpResultOf(
  z.object({ audio: z.instanceof(Uint8Array), mime: z.string() }),
);

/**
 * `retry: true` forces a fresh provisioning attempt even after a prior
 * download failure — Settings' Retry control, over the transient failure
 * mode `tts.ts` already retries on every synthesis call but which a status
 * check alone must not hammer on every render.
 */
export const CompanionTtsStatusRequest = z.object({ retry: z.boolean().optional() });

/** No payload — `companionTtsCancel` is a bare signal, `ForgeCliStatusRequest`'s own precedent for "nothing to send but the channel itself". */
export const CompanionTtsCancelRequest = z.object({});

/**
 * No payload — `companionTtsReload` (Ad Hoc: recover a crashed worker from
 * Settings) needs nothing but the channel itself, `CompanionTtsCancelRequest`'s
 * own precedent. The response reuses `CompanionTtsStatusResponse` below
 * rather than a payload of its own.
 */
export const CompanionTtsReloadRequest = z.object({});

/** No payload — `companionTtsModelOnDisk` (Phase 109 Theme F) is a bare question, like `companionTtsReload`. */
export const CompanionTtsModelOnDiskRequest = z.object({});
export const CompanionTtsModelOnDiskResponse = GitOpResultOf(z.object({ onDisk: z.boolean() }));

/**
 * Always `{ok:true}` — this is a query, not an operation with a failure of
 * its own, so the state lives in the value rather than in `ok`
 * (`companionSttStatus`'s own precedent). `engine` is this *process's* own
 * view of which tier it can currently offer; the renderer's `useLocal`
 * stickiness in `speaker.ts` is a separate, session-local decision layered on
 * top. `reason` and `message` are populated only once `voice` is `'failed'`,
 * mirroring `synthesizeSpeech`'s three failure modes one for one.
 */
export const CompanionTtsStatusResponse = GitOpResultOf(
  z.object({
    engine: z.enum(['local', 'system']),
    voice: z.enum(['idle', 'downloading', 'ready', 'failed']),
    reason: z.enum(['native-module-missing', 'download-failed', 'synthesis-error']).nullable(),
    message: z.string().nullable(),
  }),
);

/**
 * Store or clear one provider's key.
 *
 * An empty `key` clears it, rather than a separate delete channel — the
 * Settings field is a text input, and emptying it *is* the gesture that means
 * "forget this". The key crosses the boundary exactly once, in this
 * direction, and never comes back: `companionSttStatus` answers with a
 * boolean.
 */
export const CompanionSttSetRequest = z.object({
  providerId: SttProviderIdSchema,
  key: z.string(),
});

/**
 * `retry: true` forces a fresh provisioning attempt for the local model after
 * a prior download failure — `CompanionTtsStatusRequest`'s own precedent, one
 * request field for the one control ("Retry download") that needs it.
 */
export const CompanionSttStatusRequest = z.object({ retry: z.boolean().optional() });

/**
 * Which providers hold a key here, whether the OS keychain is usable at all,
 * and which providers main can actually transcribe with.
 *
 * `implemented` exists so a renderer never has to hardcode "which provider ids
 * are real" — that list lives exactly once, next to `STT_PROVIDER_FACTORIES`
 * in main. Without it, saving a key for a provider `STT_PROVIDER_LABELS`
 * itself marks "(not yet implemented)" — Deepgram, today — reads back as
 * `configured` and the mic button lights up for a provider that will fail
 * every time it is actually pressed.
 *
 * `localModel` is `whisper-local`'s own health, the same shape
 * `CompanionTtsStatusResponse` reports for the local voice engine — a
 * one-time model download has to be a visible state, not a mic press that
 * silently hangs for however long a ~100 MB fetch takes.
 *
 * `microphoneAccess` is the OS's own answer
 * (`systemPreferences.getMediaAccessStatus('microphone')`), read when a press
 * is refused. A `NotAllowedError` looks identical whether macOS refused or the
 * app's own permission handler did, and telling a user to flip a System
 * Settings switch that is already on is how the second case hid for weeks.
 * Optional, so a bridge that predates it reads as "unknown".
 */
export const MicrophoneAccessSchema = z.enum([
  'granted',
  'denied',
  'restricted',
  'not-determined',
  'unknown',
]);
export type MicrophoneAccess = z.infer<typeof MicrophoneAccessSchema>;

export const CompanionSttStatusResponse = z.object({
  configured: z.array(SttProviderIdSchema),
  /** `safeStorage.isEncryptionAvailable()`. False means a key cannot be persisted at all. */
  encryptionAvailable: z.boolean(),
  /** Providers with a real factory behind them — a subset of `SttProviderId`. */
  implemented: z.array(SttProviderIdSchema),
  localModel: z.object({
    state: z.enum(['idle', 'downloading', 'ready', 'failed']),
    reason: z.enum(['native-module-missing', 'download-failed', 'recognition-error']).nullable(),
    message: z.string().nullable(),
  }),
  microphoneAccess: MicrophoneAccessSchema.optional(),
});

/** Which provider to prove reachable. */
export const CompanionSttTestRequest = z.object({ providerId: SttProviderIdSchema });

/**
 * The round-trip time, and whatever the provider made of one second of
 * silence — usually the empty string, which is a *pass*: the request was
 * authenticated and answered. The point of the Test button is the 401/429/DNS
 * failure it rules out, not the transcript.
 */
export const CompanionSttTestResponse = GitOpResultOf(
  z.object({ ms: z.number(), text: z.string() }),
);

// --- secrets (Phase 76 Theme D) ---------------------------------------------

export const SecretKeySchema = z.enum(SECRET_KEYS);

export const SecretsGetRequest = z.object({ key: SecretKeySchema });
export const SecretsGetResponse = z.object({ value: z.string().nullable() });

export const SecretsSetRequest = z.object({
  key: SecretKeySchema,
  value: z.string(),
});

/**
 * Whether a secret is set, without the value ever crossing back to the
 * renderer (Phase 96 Theme F) — `ollama.apiKey`'s own Settings page uses
 * this, never `secretsGet`.
 */
export const SecretsHasRequest = z.object({ key: SecretKeySchema });
export const SecretsHasResponse = z.object({ hasKey: z.boolean() });
/** `secretsSet` answers nothing — written once so the Vault's no-value test can name it (Phase 113 Theme J). */
export const SecretsSetResponse = z.void();

// --- vault grants (Phase 113 Theme J slice 2) ---------------------------------
// Metadata only: an app id, a namespace and entry *names*. No schema here carries a stored value.

export const VaultNamespaceSchema = z.enum(['secrets', 'forge-accounts', 'db-credentials']);
/** `'*'` = every entry in the namespace; otherwise the entry names the app may use. */
export const VaultGrantScopeSchema = z.union([z.literal('*'), z.array(z.string().min(1)).max(500)]);
/** Apps that need no grant (Studio, Vault) are never grantees. */
export const VaultGranteeSchema = z.enum(PLACEMENT_APP_IDS).exclude(['vault']);
export const VaultGrantsSchema = z.record(z.string(), z.partialRecord(VaultNamespaceSchema, VaultGrantScopeSchema));

export const VaultGrantsListRequest = z.object({});
export const VaultGrantsListResponse = z.object({
  grants: VaultGrantsSchema,
  /** The grants file exists but is unreadable — every non-Studio app is denied until a grant is set again. */
  corrupt: z.boolean(),
});
export const VaultGrantSetRequest = z.object({
  appId: VaultGranteeSchema,
  namespace: VaultNamespaceSchema,
  scope: VaultGrantScopeSchema,
});
export const VaultGrantSetResponse = z.object({ ok: z.boolean() });
export const VaultGrantRevokeRequest = z.object({
  appId: VaultGranteeSchema,
  /** Omitted: every grant the app holds. */
  namespace: VaultNamespaceSchema.optional(),
});
export const VaultGrantRevokeResponse = z.object({ ok: z.boolean() });

/**
 * Guest pairing (docs/APPS.md, "Pairing"): every app that has paired with the vault host, when, and
 * the latest refused hello under a different key — a pairing conflict. Names and times; never a key.
 */
export const VaultPairingsListRequest = z.object({});
export const VaultPairingsListResponse = z.object({
  apps: z.array(
    z.object({
      appId: z.enum(PLACEMENT_APP_IDS),
      pairedAt: z.number().int().nonnegative(),
      conflict: z.object({ at: z.number().int().nonnegative(), count: z.number().int().positive() }).nullable(),
    }),
  ),
});
/** Unpair: user-initiated only, and the only way an app re-pairs. Vault itself can be unpaired too. */
export const VaultPairingUnpairRequest = z.object({ appId: z.enum(PLACEMENT_APP_IDS) });
export const VaultPairingUnpairResponse = z.object({ ok: z.boolean() });

// --- vault lock, audit & breach (Phase 118) -----------------------------------

export const VaultLockStatusRequest = z.object({});
export const VaultLockStatusResponse = z.object({
  locked: z.boolean(),
  hasPasscode: z.boolean(),
  recentUnlockAt: z.number().int().nonnegative().nullable(),
  canPromptTouchId: z.boolean().default(false),
  tamperedFile: z.string().nullable().default(null),
  /** False when the OS keychain cannot encrypt: secrets then last until quit (Phase 115 Theme D). */
  keychainAvailable: z.boolean().default(true),
});

export const VaultLockRequest = z.object({});
export const VaultLockResponse = z.object({ ok: z.boolean() });

export const VaultUnlockRequest = z.object({
  passcode: z.string().optional(),
  useTouchId: z.boolean().optional(),
});
export const VaultUnlockResponse = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
});

export const VaultAuditEntrySchema = z.object({
  t: z.number().int().nonnegative(),
  seq: z.number().int().positive(),
  prev: z.string(),
  op: z.enum([
    'get',
    'set',
    'delete',
    'grant',
    'revoke',
    'pair',
    'unpair',
    'unlock',
    'unlock-failed',
    'lock',
    'reveal',
    'copy',
    'export',
    'import',
    'tamper',
  ]),
  namespace: z.string().optional(),
  id: z.string().optional(),
  app: z.string(),
  principal: z.string(),
  result: z.enum(['ok', 'denied', 'locked', 'failed']),
  reason: z.string().optional(),
  count: z.number().int().positive().optional(),
});

export const VaultAuditListRequest = z.object({
  limit: z.number().int().positive().default(200),
  app: z.string().optional(),
  op: z.string().optional(),
});
export const VaultAuditListResponse = z.object({
  entries: z.array(VaultAuditEntrySchema),
  valid: z.boolean(),
  total: z.number().int().nonnegative(),
});

export const VaultAuditVerifyRequest = z.object({});
export const VaultAuditVerifyResponse = z.object({
  valid: z.boolean(),
  total: z.number().int().nonnegative(),
  brokenSeq: z.number().int().positive().optional(),
});

export const VaultAuditExportRequest = z.object({});
export const VaultAuditExportResponse = z.object({
  ok: z.boolean(),
  path: z.string().optional(),
  error: z.string().optional(),
});

export const VaultBreachCheckRequest = z.object({
  password: z.string().min(1),
  saveToCache: z.boolean().default(true),
});
export const VaultBreachCheckResponse = z.object({
  breached: z.boolean(),
  count: z.number().int().nonnegative(),
  checkedAt: z.number().int().nonnegative(),
});

export const VaultRevealOnceRequest = z.object({
  namespace: VaultNamespaceSchema.default('secrets'),
  key: z.string().min(1).max(512),
});
export const VaultRevealOnceResponse = z.object({
  ok: z.boolean(),
  revealed: z.string().optional(),
  error: z.string().optional(),
});

export const VaultCopyOnceRequest = z.object({
  namespace: VaultNamespaceSchema.default('secrets'),
  key: z.string().min(1).max(512),
  timeoutSeconds: z.number().int().min(1).max(300).optional(),
});
export const VaultCopyOnceResponse = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  timeoutSeconds: z.number().int().optional(),
});

export const VaultScanHistoryRequest = z.object({
  repoPath: z.string().min(1),
  maxCommits: z.number().int().positive().optional(),
});
export const VaultScanHistoryResponse = z.object({
  ok: z.boolean(),
  scannedCommits: z.number().int().nonnegative(),
  findings: z.array(SecretFindingSchema),
  advice: z.string(),
  error: z.string().optional(),
});

export const VaultHookStatusRequest = z.object({
  repoPath: z.string().min(1),
});
export const VaultHookStatusResponse = z.object({
  installed: z.boolean(),
  hookPath: z.string().optional(),
});

export const VaultHookInstallRequest = z.object({
  repoPath: z.string().min(1),
});
export const VaultHookInstallResponse = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
});

export const VaultHookUninstallRequest = z.object({
  repoPath: z.string().min(1),
});
export const VaultHookUninstallResponse = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
});

export const VaultExportRequest = z.object({
  passphrase: z.string().min(12),
  outputPath: z.string().optional(),
});
export const VaultExportResponse = z.object({
  ok: z.boolean(),
  path: z.string().optional(),
  entryCount: z.number().int().nonnegative().optional(),
  error: z.string().optional(),
});

export const VaultImportPreviewEntrySchema = z.object({
  namespace: z.string(),
  key: z.string(),
  existsLocally: z.boolean(),
  hasFingerprint: z.boolean(),
});

export const VaultImportPreviewRequest = z.object({
  passphrase: z.string().min(1),
  inputPath: z.string().optional(),
});
export const VaultImportPreviewResponse = z.object({
  ok: z.boolean(),
  totalEntries: z.number().int().nonnegative().optional(),
  entries: z.array(VaultImportPreviewEntrySchema).optional(),
  error: z.string().optional(),
});

export const VaultImportRequest = z.object({
  passphrase: z.string().min(1),
  inputPath: z.string().optional(),
  overwriteExisting: z.boolean().default(false),
});
export const VaultImportResponse = z.object({
  ok: z.boolean(),
  importedCount: z.number().int().nonnegative().optional(),
  skippedCount: z.number().int().nonnegative().optional(),
  error: z.string().optional(),
});

export const VaultPickExportPathRequest = z.object({
  defaultFileName: z.string().optional(),
}).optional();
export const VaultPickExportPathResponse = z.object({
  path: z.string().nullable(),
});

export const VaultPickImportPathRequest = z.object({}).optional();
export const VaultPickImportPathResponse = z.object({
  path: z.string().nullable(),
});

// --- finance proxy (Phase 76 Theme D) -----------------------------------------

const FinanceAssetKindSchema = z.enum(['crypto', 'stock']);

export const FinanceSearchResultSchema = z.object({
  kind: FinanceAssetKindSchema,
  symbol: z.string(),
  name: z.string(),
  exchange: z.string().optional(),
});

export const FinanceQuoteSchema = z.object({
  price: z.number(),
  currency: z.string(),
});

export const FinanceHistoryPointSchema = z.object({
  t: z.number(),
  c: z.number(),
});

export const FinanceSearchRequest = z.object({
  kind: FinanceAssetKindSchema,
  query: z.string(),
});

export const FinanceQuoteRequest = z.object({
  kind: FinanceAssetKindSchema,
  symbol: z.string(),
});

export const FinanceHistoryRequest = z.object({
  kind: FinanceAssetKindSchema,
  symbol: z.string(),
});

export const FinanceSearchResponse = GitOpResultOf(z.array(FinanceSearchResultSchema));
export const FinanceQuoteResponse = GitOpResultOf(FinanceQuoteSchema);
export const FinanceHistoryResponse = GitOpResultOf(z.array(FinanceHistoryPointSchema));

// --- finance accounts: read-only brokerage and exchange connectors (Phase 113 Theme P slice 2) -----

/** The write-only credential bag: keyed by the connector's declared field names, values never echoed. */
const AccountFieldsSchema = z.record(z.string().min(1).max(40), z.string().min(1).max(4096));

export const FinanceAccountsListResponse = GitOpResultOf(
  z.object({
    connectors: z.array(AccountConnectorInfoSchema),
    accounts: z.array(BrokerAccountSchema),
  }),
);
export const FinanceAccountTestRequest = z.object({
  connector: AccountConnectorIdSchema,
  environment: AccountEnvironmentSchema.default('paper'),
  fields: AccountFieldsSchema,
});
export const FinanceAccountTestResponse = GitOpResultOf(z.object({ summary: z.string() }));
export const FinanceAccountAddRequest = FinanceAccountTestRequest.extend({
  label: z.string().trim().min(1).max(60),
});
export const FinanceAccountAddResponse = GitOpResultOf(z.object({ account: BrokerAccountSchema }));
export const FinanceAccountRemoveRequest = z.object({ id: AccountIdSchema });
export const FinanceAccountRemoveResponse = GitOpResultOf(z.object({ removed: z.boolean() }));
export const FinanceAccountSnapshotsRequest = z.object({
  /** Bypass the TTL cache once. */
  refresh: z.boolean().optional(),
  /** Limit to one account. */
  id: AccountIdSchema.optional(),
});
export const FinanceAccountSnapshotsResponse = GitOpResultOf(
  z.object({
    snapshots: z.array(AccountSnapshotSchema),
    /** Allocation across the accounts returned, one slice per account (errored accounts drop out). */
    byAccount: z.array(AllocationSliceSchema),
  }),
);

// --- markets: the Finance dashboard (key-free, USD-denominated) -----------------

/** Up to this many assets per batch — the catalogue plus a generous watchlist. */
export const MARKETS_MAX_ASSETS = 80;

/** Candles for a batch of assets over one timescale. USD, keyed by symbol. */
export const MarketsSeriesRequest = z.object({
  assets: z.array(MarketAssetSchema).min(1).max(MARKETS_MAX_ASSETS),
  timescale: MarketTimescaleSchema,
  /** Skip the cache's freshness check once — the header's Refresh button. A provider cooldown still applies. */
  refresh: z.boolean().optional(),
});
export const MarketsSeriesResponse = GitOpResultOf(
  z.object({ series: z.record(z.string(), MarketSeriesEntrySchema) }),
);

/** Latest price for a batch of assets, in USD, keyed by symbol. */
export const MarketsQuotesRequest = z.object({
  assets: z.array(MarketAssetSchema).min(1).max(MARKETS_MAX_ASSETS),
  refresh: z.boolean().optional(),
});
export const MarketsQuotesResponse = GitOpResultOf(
  z.object({ quotes: z.record(z.string(), MarketQuoteEntrySchema) }),
);

export const MarketsSearchRequest = z.object({ query: z.string().trim().min(1).max(60) });
export const MarketsSearchResponse = GitOpResultOf(
  z.array(MarketAssetSchema.extend({ exchange: z.string().optional() })),
);

/** The exchange-rate table: units of each currency per one US dollar. */
export const MarketsRatesResponse = GitOpResultOf(
  z.object({
    base: z.literal('USD'),
    rates: z.record(z.string(), z.number()),
    fetchedAt: z.number().nullable(),
    stale: z.boolean(),
  }),
);

export const MarketsPortfolioResponse = GitOpResultOf(MarketPortfolioSchema);
export const MarketsPortfolioOpRequest = MarketPortfolioOpSchema;

export const MarketsNewsRequest = z.object({
  sources: z.array(MarketNewsSourceSchema).min(1).max(40),
  limit: z.number().int().min(1).max(200).default(60),
});
export const MarketsNewsResponse = GitOpResultOf(
  z.object({
    items: z.array(MarketNewsItemSchema),
    /** True when some source failed and its cached items were served instead. */
    stale: z.boolean(),
    /** Labels of the sources that produced nothing at all. */
    failed: z.array(z.string()),
  }),
);

// --- games (Phase 107 Themes A + B) -------------------------------------------
// The shapes live in `../media-game`; these aliases give each channel its
// request/response name in the `schemas` namespace, as every other domain does.

export const GamesSettingsGetResponse = GamesSettingsReadSchema;
export const GamesSettingsSetRequest = GamesSettingsPatchSchema;
export const GamesSettingsSetResponse = GitOpResultOf(GamesSettingsReadSchema);
export const GamesListResponse = GamesListSchema;
export const GamesCreateRequest = GameCreateRequestSchema;
export const GamesCreateResponse = GitOpResultOf(GameCreateResultSchema);
export const GamesAddRequest = GameAddRequestSchema;
export const GamesAddResponse = GitOpResultOf(GameAddResultSchema);
export const GamesRenameRequest = GameRenameRequestSchema;
export const GamesForgetRequest = GameIdRequestSchema;
export const GamesRevealRequest = GameIdRequestSchema;
export const GamesDeleteInfoRequest = GameIdRequestSchema;
export const GamesDeleteInfoResponse = GitOpResultOf(GameDeleteInfoSchema);
export const GamesDeleteRequest = GameDeleteRequestSchema;
export const GamesGetManifestRequest = GameIdRequestSchema;
export const GamesGetManifestResponse = GameManifestGetResponseSchema;
export const GamesSetManifestRequest = GameManifestSetRequestSchema;
export const GamesRunRequest = GameIdRequestSchema;
export const GamesRunResponse = GitOpResultOf(GameRunResultSchema);
export const GamesStopRequest = GameIdRequestSchema;
export const GamesReloadRequest = GameIdRequestSchema;
export const GamesSetBoundsRequest = GameBoundsRequestSchema;
export const GamesSetVisibleRequest = GameVisibleRequestSchema;
export const GamesToolbarRequest = GameToolbarRequestSchema;
export const GamesJuiceRequest = GameJuiceRequestSchema;
export const GamesJuiceResponse = GitOpResultOf(GameJuiceSettingsSchema);
export const GamesLogsRequest = GameLogsRequestSchema;
export const GamesLogsResponse = GameLogsResponseSchema;
export const GamesChangedPayload = GamesChangedSchema;
export const GamesOpenPayload = GamesOpenEventSchema;
export const GamesRunStatePayload = GameRunStatePayloadSchema;
export const GamesConsolePayload = GameConsolePayloadSchema;
export const GamesKitUpgradeRequest = GameIdRequestSchema;
export const GamesKitUpgradeResultSchema = z.object({ branch: z.string() });
export const GamesKitUpgradeResponse = GitOpResultOf(GamesKitUpgradeResultSchema);
// Phase 149 Theme C — the game doctor.
export const GamesDoctorRequest = GameDoctorRequestSchema;
export const GamesDoctorResponse = GitOpResultOf(GameDiagnosisSchema);
// Phase 149 Theme D — safe doctor fixes.
export const GamesDoctorFixRequest = GameFixRequestSchema;
export const GamesDoctorFixResponse = GitOpResultOf(GameFixResultSchema);
export const GamesLevelsRequest = GameLevelsRequestSchema;
export const GamesLevelsResponse = GitOpResultOf(GameLevelsResultSchema);
export const GamesLevelGetRequest = GameLevelGetRequestSchema;
export const GamesLevelGetResponse = GitOpResultOf(GameLevelGetResultSchema);
export const GamesLevelModelRequest = GameLevelModelRequestSchema;
export const GamesLevelModelResponse = GitOpResultOf(GameLevelModelResultSchema);
// Phase 139 Theme F — prefabs.
export const GamesLevelPrefabsRequest = GamePrefabsRequestSchema;
export const GamesLevelPrefabsResponse = GitOpResultOf(GamePrefabsResultSchema);
export const GamesLevelPrefabGetRequest = GamePrefabGetRequestSchema;
export const GamesLevelPrefabGetResponse = GitOpResultOf(GamePrefabGetResultSchema);
export const GamesLevelPrefabSetRequest = GamePrefabSetRequestSchema;
export const GamesLevelPrefabSetResponse = GitOpResultOf(GamePrefabWriteResultSchema);
export const GamesLevelPrefabDeleteRequest = GamePrefabDeleteRequestSchema;
export const GamesLevelPrefabDeleteResponse = GitOpResultOf(GamePrefabWriteResultSchema);
export const GamesLevelTerrainDetailRequest = GameLevelTerrainDetailRequestSchema;
export const GamesLevelTerrainDetailResponse = GitOpResultOf(GameLevelTerrainDetailResultSchema);
export const GamesLevelAssetThumbRequest = GameLevelAssetThumbRequestSchema;
export const GamesLevelAssetThumbResponse = GitOpResultOf(GameLevelAssetThumbResultSchema);
export const GamesLevelPreviewRequest = GameLevelPreviewRequestSchema;
export const GamesLevelPreviewResponse = GitOpResultOf(GameLevelPreviewResultSchema);
export const GamesLevelPreviewEndRequest = GameLevelPreviewEndRequestSchema;
export const GamesLevelSetRequest = GameLevelSetRequestSchema;
export const GamesLevelSetResponse = GitOpResultOf(GameLevelSetResultSchema);
export const GamesLevelHistoryRequest = GameLevelHistoryRequestSchema;
export const GamesLevelHistoryResponse = GitOpResultOf(GameLevelHistoryResultSchema);
export const GamesLevelAtRequest = GameLevelAtRequestSchema;
export const GamesLevelNotesGetRequest = GameLevelNotesGetRequestSchema;
export const GamesLevelNotesGetResponse = GitOpResultOf(GameLevelNotesGetResultSchema);
export const GamesLevelNotesSetRequest = GameLevelNotesSetRequestSchema;
export const GamesLevelNotesSetResponse = GitOpResultOf(GameLevelNotesSetResultSchema);
export const GamesLevelAtResponse = GitOpResultOf(GameLevelAtResultSchema);
export const GamesLevelMapAssetRequest = GameLevelMapAssetRequestSchema;
export const GamesLevelMapAssetResponse = GitOpResultOf(GameLevelMapAssetResultSchema);
// Phase 138 Theme C — the main -> renderer level-editor bridge.
export { GamesLevelEditorRequestPayload, GamesLevelEditorReply, GamesLevelEditorOpenPayload } from '../game-level-editor-bridge';
export const GamesEntitiesRequest = GameIdRequestSchema;
export const GamesEntitiesResponse = GitOpResultOf(GameEntitiesResultSchema);
export const GamesEntitiesWatchRequest = GameEntitiesWatchRequestSchema;
export const GamesDebugRequest = GameDebugRequestSchema;
export const GamesDebugResponse = GitOpResultOf(GameDebugOptionsSchema);
export const GamesNavMeshRequest = GameIdRequestSchema;
export const GamesNavMeshResponse = GitOpResultOf(GameNavMeshSchema);
export const GamesEntityStatePayload = GameEntityStatePayloadSchema;
export const GamesGotoRequest = GameGotoRequestSchema;
export const GamesGotoResponse = GitOpResultOf(GameGotoResultSchema);
export const GamesPopOutRequest = GameIdRequestSchema;
export const GamesPoppedResponse = GamePoppedResponseSchema;
export const GamesPopStatePayload = GamePopStateSchema;
export const GamesAgentRunRequest = GameAgentRunRequestSchema;
export const GamesAgentRunResponse = GitOpResultOf(GameAgentRunResultSchema);
export const GamesAgentCancelRequest = GameIdRequestSchema;
export const GamesAgentUndoRequest = GameAgentUndoRequestSchema;
export const GamesAgentProgressPayload = GameAgentProgressSchema;
export const GamesLibraryReadRequest = GameLibraryReadRequestSchema;
export const GamesLibraryListResponse = GitOpResultOf(GameLibraryListingSchema);
export const GamesLibraryReadResponse = GitOpResultOf(GameLibraryFileSchema);
export const GamesLibraryImportRequest = GameLibraryImportRequestSchema;
export const GamesAssetSourcesRequest = GameAssetSourcesRequestSchema;
export const GamesAssetSourcesResponse = GitOpResultOf(GameAssetSourcesResultSchema);
export const GamesImportAssetRequest = GameImportAssetRequestSchema;
export const GamesImportAssetResponse = GitOpResultOf(GameImportAssetResultSchema);
export const GamesResyncRequest = GameResyncRequestSchema;
export const GamesResyncResponse = GitOpResultOf(GameResyncResultSchema);
// Play-tests (Theme O): the runner toolbar's Playtests menu.
export const GamesPlaytestsRequest = GameIdRequestSchema;
export const GamesPlaytestsResponse = GitOpResultOf(GamePlaytestListSchema);
export const GamesPlaytestRunRequest = GamePlaytestRunRequestSchema;
export const GamesPlaytestRunResponse = GitOpResultOf(GamePlaytestRunResultSchema);
// Web export (Theme P).
export const GamesExportRequest = GameExportRequestSchema;
export const GamesExportResponse = GitOpResultOf(GameExportResultSchema);

// The agent audit trail (Phase 121 Theme G).
export {
  AgentAuditExportRequest,
  AgentAuditExportResponse,
  AgentAuditListRequest,
  AgentAuditListResponse,
} from '../agent-audit';

// Confined sessions (Phase 121 Theme E).
export { ConfinementStatusSchema as ConfinementStatusResponse } from '../confinement';

// Agent limits and the breaker's toast answer (Phase 121 Theme F).
export { AgentLimitResolveRequest } from '../agent-limits';

// MCP trust: the allowlist's list and approve (Phase 121 Theme C).
export { McpTrustApproveRequest, McpTrustListRequest, McpTrustListResponse } from '../mcp-trust';

// Security findings (Phase 120 Theme A).
export * from './security-findings';

// Vanguard sensors and settings (Phase 120 Theme B).
export * from '../vanguard';
export * from '../vanguard-network';
export * from '../cyber-threats';

// The tool-call policy and its approval card (Phase 121 Theme B).
export {
  ToolApprovalAnswerRequest,
  type ToolApprovalHookInfo,
  ToolApprovalHookInfoSchema,
  ToolApprovalRequestSchema,
  ToolApprovalResolvedSchema,
  ToolPolicySchema,
  formatClaudeHookSnippet,
  formatCodexHookSnippet,
} from '../tool-policy';

// Midnite Startup's one channel (Phase 130 Theme B).
export {
  StartupChangedEventSchema as StartupChangedPayload,
  StartupRequestSchema as StartupOpRequest,
  StartupSnapshotSchema as StartupSnapshotResponse,
} from '../startup';

/** Midnite Git's one `forgeHost` channel (Phase 119 Theme C): its `op` union, validated in main. */
export const ForgeHostOpRequest = ForgeHostRequestSchema;

// --- workspaces (Phase 155 Theme A) ----------------------------------------

/**
 * Valid `.code-workspace` stem name: non-empty after trim, no path separators or
 * NUL bytes, not `.` or `..`, and not a bare `.code-workspace` extension.
 */
export const WorkspaceNameSchema = z
  .string()
  .trim()
  .min(1, 'Workspace name cannot be empty')
  .refine(
    (s) =>
      !s.includes('/') &&
      !s.includes('\\') &&
      !s.includes('\0') &&
      s !== '.' &&
      s !== '..' &&
      s.toLowerCase() !== '.code-workspace',
    'Workspace name cannot contain path separators',
  );

export const WorkspaceListResponse = GitOpResultOf(z.array(WorkspaceDescriptorSchema));

export const WorkspaceCreateRequest = z.object({
  folderPath: z.string().min(1),
  name: WorkspaceNameSchema,
});
export const WorkspaceCreateResponse = GitOpResultOf(WorkspaceDescriptorSchema);

export const WorkspaceOpenRequest = z
  .object({
    filePath: z.string().min(1).optional(),
  })
  .optional();
export const WorkspaceOpenResponse = GitOpResultOf(WorkspaceDescriptorSchema.nullable());

export const WorkspaceForgetRequest = z.object({
  id: z.string().min(1),
});
export const WorkspaceForgetResponse = GitOpResultSchema;

export const WorkspaceDeleteRequest = z.object({
  id: z.string().min(1),
});
export const WorkspaceDeleteResponse = GitOpResultSchema;

export const WorkspaceRenameRequest = z.object({
  id: z.string().min(1),
  name: WorkspaceNameSchema,
});
export const WorkspaceRenameResponse = GitOpResultOf(WorkspaceDescriptorSchema);

export const WorkspaceSetMetaRequest = z.object({
  id: z.string().min(1),
  icon: z.string().nullable().optional(),
  color: z.string().nullable().optional(),
});
export const WorkspaceSetMetaResponse = GitOpResultOf(WorkspaceDescriptorSchema);

export const WorkspaceAddRepoRequest = z.object({
  id: z.string().min(1),
  repoId: z.string().min(1),
});
export const WorkspaceAddRepoResponse = GitOpResultOf(WorkspaceDescriptorSchema);

export const WorkspaceRemoveRepoRequest = z.object({
  id: z.string().min(1),
  repoId: z.string().min(1),
});
export const WorkspaceRemoveRepoResponse = GitOpResultOf(WorkspaceDescriptorSchema);

export const WorkspacePickIconRequest = z.object({
  id: z.string().min(1),
});
export const WorkspacePickIconResponse = GitOpResultOf(WorkspaceDescriptorSchema.nullable());

export const WorkspaceChangedPayload = z.array(WorkspaceDescriptorSchema);
