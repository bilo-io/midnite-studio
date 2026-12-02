import { defineFeatureMain } from '@midnite/studio-runtime';
import {
  CHANNELS,
  failure,
  gameSlug,
  MEDIA_EXPORT_FORMAT_INFO,
  ok,
  schemas,
  type GameAgentRunRequest,
  type GameAgentRunResult,
  type GamePlaytestEntry,
  type GamePlaytestResult,
  type GitOpResult,
} from '@midnite/studio-shared';

import { mediaGameManifest } from '../manifest';
import { listLibrary, readLibraryFile } from './games/asset-library';
import type { GamesRuntime } from './games/games-runtime';
import type { Logger } from './games/logger';

export { mediaGameManifest, type MediaGameManifest } from '../manifest';
export { createGamesRuntime, type GamesRuntime, type GamesRuntimeDeps } from './games/games-runtime';
export type { Logger } from './games/logger';
export type {
  GameDownloadItem,
  GameElectron,
  GameListener,
  GamePopoutWindow,
  GameSession,
  GameView,
  GameViewOptions,
  GameWebContents,
  GameWindow,
} from './games/game-electron';
export type { GameFileFetch } from './games/game-protocol';
export { createGameService, type GameService, type GameServiceDeps } from './games/game-service';
export { createGameRunner, gameEntryUrl, type GameRunner, type GameRunnerDeps, type RunnableGame, type ToolbarAction } from './games/game-runner';
export { createGamePopout, type GamePopout } from './games/game-popout';
export { createAssetBridge, type AssetBridge, type ExportTerrain } from './games/asset-bridge';
export { createGameExport, type GameExport } from './games/game-export';
export { createGamesSettingsStore, type GamesSettingsStore } from './games/games-settings-store';
export { listGames } from './games/game-list';
export { effectiveGamesRoot } from './games/games-root';
// The play-test loop (Phase 107 Themes D/M/O), moved here from the desktop in Phase 113 Theme S slice 3.
export { clipError, evalWithTimeout, GAME_STATE_TIMEOUT_MS, readGameState } from './games/game-state';
export { createPlaytests, PLAYTEST_READY_TIMEOUT_MS, PLAYTEST_SEEK_CHUNK, type PlaytestDeps, type PlaytestPage, type Playtests } from './games/playtest';
export {
  createGameMcpTools,
  GAME_INPUT_SETTLE_MS,
  GAME_SCREENSHOT_BYTES_MAX,
  toElectronKeyCode,
  toInputEvent,
  type GameImage,
  type GameMcpDeps,
  type GameMcpTools,
  type GameNativeInputEvent,
  type GamePageContents,
} from './games/game-mcp';
export {
  agentCommitSubject,
  allowedGameClaudeTools,
  applyOllamaEnvelope,
  buildGameCliArgs,
  buildGamePassPrompt,
  buildOllamaPrompt,
  createGameAgentDispatch,
  GAME_AGENT_FILE_TOOLS,
  GAME_AGENT_TOOL_IDS,
  gatherOllamaContext,
  runGameAgent,
  runGameOllama,
  runGameTurns,
  type GameAgentGit,
  type GameAgentOutcome,
  type GameOllamaCall,
  type GameRef,
} from './games/game-agent';
export { createGameAgentService, gitEngineGameAgentGit, type GameAgentService, type GameAgentServiceDeps } from './games/game-agent-service';
export { createGameLoop, type GameLoop, type GameLoopDeps } from './games/game-loop';

/**
 * Create and iterate (Theme M): an agent edits a game repo in passes, one commit per changing pass. The
 * service is this feature's (`createGameAgentService`), but a run needs an agent host — a roster and a
 * private MCP server (the runtime's `IterativeHost`) — which is the app's, so the channels take the
 * service as a port: an app that composes one passes it, one without passes nothing and the three
 * channels answer "not available".
 */
export type GameAgentsPort = {
  run(req: GameAgentRunRequest): Promise<GitOpResult<GameAgentRunResult>>;
  cancel(gameId: string): GitOpResult | Promise<GitOpResult>;
  undo(gameId: string, sha: string): Promise<GitOpResult>;
};

/** Play-tests (Theme O): the toolbar's Playtests menu — `createPlaytests` over the running game's page, which the app supplies. */
export type GamePlaytestsPort = {
  list(gameId: string): Promise<GamePlaytestEntry[]>;
  run(gameId: string, opts: { names?: readonly string[] }): Promise<{ passed: boolean; runs: GamePlaytestResult[] }>;
};

export type MediaGameMainServices = {
  runtime: Pick<GamesRuntime, 'service' | 'assets' | 'exporter'>;
  log: Logger;
  /** The native "Save as" for a single-file web export — absolute path, or null when dismissed. Main's, never the renderer's. */
  pickSavePath: (options: { defaultPath: string; filters: { name: string; extensions: string[] }[] }) => Promise<string | null>;
  agents?: GameAgentsPort;
  playtests?: GamePlaytestsPort;
};

const AGENTS_UNAVAILABLE = 'Agents are not available in this app.';
const PLAYTESTS_UNAVAILABLE = 'Play-tests are not available in this app.';

/**
 * The games feature's main half (Phase 113 Theme S): `mstudio:games:*` — thin adapters over one
 * `GameService`. `setBounds`/`setVisible` are one-way like `apps.setBounds`: a bounds push fires every
 * resize frame and a round trip would only add latency. `games-runtime.ts` wires the services.
 */
export const mediaGameMain = defineFeatureMain<MediaGameMainServices>({
  feature: mediaGameManifest.feature,
  channels: mediaGameManifest.ipc,
  register(ctx, { runtime, log, pickSavePath, agents, playtests }) {
    const { handle, handleBare, send } = ctx.ipc;
    const { service, assets, exporter } = runtime;
    const warnInvalid = (issue: string): void => {
      log.warn(issue);
    };

    handleBare(CHANNELS.gamesSettingsGet, () => service.settings.get());
    handle(CHANNELS.gamesSettingsSet, schemas.GamesSettingsSetRequest, (patch) => service.settings.set(patch), (issue) => failure(issue));
    handleBare(CHANNELS.gamesList, async () => ({ games: await service.list() }));
    handle(CHANNELS.gamesCreate, schemas.GamesCreateRequest, (req) => service.create(req), (issue) => failure(issue));
    handle(CHANNELS.gamesAdd, schemas.GamesAddRequest, ({ path, confirmManifest }) => service.add(path, confirmManifest), (issue) => failure(issue));
    // Game management (Phase 149 Theme I).
    handle(CHANNELS.gamesRename, schemas.GamesRenameRequest, ({ gameId, name }) => service.rename(gameId, name), (issue) => failure(issue));
    handle(CHANNELS.gamesForget, schemas.GamesForgetRequest, ({ gameId }) => service.forget(gameId), (issue) => failure(issue));
    handle(CHANNELS.gamesReveal, schemas.GamesRevealRequest, ({ gameId }) => service.reveal(gameId), (issue) => failure(issue));
    handle(CHANNELS.gamesDeleteInfo, schemas.GamesDeleteInfoRequest, ({ gameId }) => service.deleteInfo(gameId), (issue) => failure(issue));
    handle(CHANNELS.gamesDelete, schemas.GamesDeleteRequest, ({ gameId, confirmName }) => service.delete(gameId, confirmName), (issue) => failure(issue));
    handle(
      CHANNELS.gamesGetManifest,
      schemas.GamesGetManifestRequest,
      ({ gameId }) => service.manifestGet(gameId),
      (issue) => ({ manifest: null, issues: [{ path: '(root)', message: issue }] }),
    );
    handle(
      CHANNELS.gamesSetManifest,
      schemas.GamesSetManifestRequest,
      ({ gameId, patch }) => service.manifestSet(gameId, patch),
      (issue) => failure(issue),
    );
    handle(CHANNELS.gamesRun, schemas.GamesRunRequest, ({ gameId }) => service.run(gameId), (issue) => failure(issue));
    handle(CHANNELS.gamesStop, schemas.GamesStopRequest, ({ gameId }) => service.stop(gameId), (issue) => failure(issue));
    handle(CHANNELS.gamesReload, schemas.GamesReloadRequest, ({ gameId }) => service.reload(gameId), (issue) => failure(issue));

    send(CHANNELS.gamesSetBounds, schemas.GamesSetBoundsRequest, ({ gameId, bounds }) => service.setBounds(gameId, bounds), warnInvalid);
    // Phase 138 Theme C: the open level editor's one-way answers and presence.
    send(CHANNELS.gamesLevelEditorReply, schemas.GamesLevelEditorReply, (reply) => service.levelEditor.resolve(reply.id, reply.result), warnInvalid);
    send(CHANNELS.gamesLevelEditorOpen, schemas.GamesLevelEditorOpenPayload, (open) => service.levelEditor.setOpen(open), warnInvalid);
    send(CHANNELS.gamesSetVisible, schemas.GamesSetVisibleRequest, ({ gameId, visible }) => service.setVisible(gameId, visible), warnInvalid);

    handle(
      CHANNELS.gamesToolbar,
      schemas.GamesToolbarRequest,
      ({ gameId, action, value }) => service.toolbar(gameId, action, value),
      (issue) => failure(issue),
    );
    handle(
      CHANNELS.gamesJuice,
      schemas.GamesJuiceRequest,
      ({ gameId, action, patch }) => service.juice(gameId, action, patch),
      (issue) => failure(issue),
    );
    handle(
      CHANNELS.gamesLogs,
      schemas.GamesLogsRequest,
      ({ gameId, since }) => service.logs(gameId, since),
      () => ({ runId: null, entries: [] }),
    );
    handle(CHANNELS.gamesPopOut, schemas.GamesPopOutRequest, ({ gameId }) => service.popOut(gameId), (issue) => failure(issue));
    handleBare(CHANNELS.gamesPopped, () => service.popped());
    handle(CHANNELS.gamesKitUpgrade, schemas.GamesKitUpgradeRequest, ({ gameId }) => service.kitUpgrade(gameId), (issue) => failure(issue));
    // Phase 149 Theme C: the game doctor (read-only).
    handle(CHANNELS.gamesDoctor, schemas.GamesDoctorRequest, (req) => service.doctor(req), (issue) => failure(issue));
    // Phase 149 Theme D: one safe fix, one commit.
    handle(CHANNELS.gamesDoctorFix, schemas.GamesDoctorFixRequest, (req) => service.doctorFix(req), (issue) => failure(issue));

    // Levels (Phase 132 Theme C).
    handle(CHANNELS.gamesLevels, schemas.GamesLevelsRequest, ({ gameId }) => service.levels.list(gameId), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelGet, schemas.GamesLevelGetRequest, ({ gameId, scene }) => service.levels.get(gameId, scene), (issue) => failure(issue));
    // Phase 139 Theme F: prefabs.
    handle(CHANNELS.gamesLevelPrefabs, schemas.GamesLevelPrefabsRequest, ({ gameId }) => service.levels.prefabs.list(gameId), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelPrefabGet, schemas.GamesLevelPrefabGetRequest, ({ gameId, name }) => service.levels.prefabs.get(gameId, name), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelPrefabSet, schemas.GamesLevelPrefabSetRequest, ({ gameId, prefab }) => service.levels.prefabs.set(gameId, prefab), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelPrefabDelete, schemas.GamesLevelPrefabDeleteRequest, ({ gameId, name }) => service.levels.prefabs.delete(gameId, name), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelModel, schemas.GamesLevelModelRequest, ({ gameId, name }) => service.levels.model(gameId, name), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelTerrainDetail, schemas.GamesLevelTerrainDetailRequest, ({ gameId, scene, area }) => service.levels.terrainDetail(gameId, scene, area), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelAssetThumb, schemas.GamesLevelAssetThumbRequest, ({ gameId, name }) => service.levels.assetThumb(gameId, name), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelPreview, schemas.GamesLevelPreviewRequest, (req) => service.levels.preview(req), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelPreviewEnd, schemas.GamesLevelPreviewEndRequest, ({ gameId }) => service.levels.previewEnd(gameId), (issue) => failure(issue));
    handle(
      CHANNELS.gamesLevelSet,
      schemas.GamesLevelSetRequest,
      ({ gameId, scene, level, create }) => service.levels.set(gameId, scene, level, create === undefined ? {} : { create }),
      (issue) => failure(issue),
    );
    // Phase 145 Theme B: a level's git history.
    handle(CHANNELS.gamesLevelHistory, schemas.GamesLevelHistoryRequest, (req) => service.levels.history(req), (issue) => failure(issue));
    // Phase 145 Theme D: a scene's comment pins.
    handle(CHANNELS.gamesLevelNotesGet, schemas.GamesLevelNotesGetRequest, ({ gameId, scene }) => service.levels.notes(gameId, scene), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelNotesSet, schemas.GamesLevelNotesSetRequest, (req) => service.levels.setNotes(req), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelAt, schemas.GamesLevelAtRequest, ({ gameId, scene, sha }) => service.levels.at(gameId, scene, sha), (issue) => failure(issue));
    handle(CHANNELS.gamesLevelMapAsset, schemas.GamesLevelMapAssetRequest, ({ gameId, assetName }) => service.levels.mapAsset(gameId, assetName), (issue) => failure(issue));
    handle(CHANNELS.gamesGoto, schemas.GamesGotoRequest, ({ gameId, scene }) => service.goto(gameId, scene), (issue) => failure(issue));
    // Live entities (Phase 140 Theme D).
    handle(CHANNELS.gamesEntities, schemas.GamesEntitiesRequest, ({ gameId }) => service.entities.get(gameId), (issue) => failure(issue));
    // In-game debug draw and the nav-mesh (Phase 140 Theme G).
    handle(CHANNELS.gamesDebug, schemas.GamesDebugRequest, ({ gameId, ...patch }) => service.debug(gameId, patch), (issue) => failure(issue));
    handle(CHANNELS.gamesNavMesh, schemas.GamesNavMeshRequest, ({ gameId }) => service.navMesh(gameId), (issue) => failure(issue));
    handle(
      CHANNELS.gamesEntitiesWatch,
      schemas.GamesEntitiesWatchRequest,
      ({ gameId, watcherId, on }) => service.entities.watch(gameId, watcherId, on),
      (issue) => failure(issue),
    );

    // Create and iterate (Theme M).
    handle(
      CHANNELS.gamesAgentRun,
      schemas.GamesAgentRunRequest,
      (req) => (agents ? agents.run(req) : failure(AGENTS_UNAVAILABLE)),
      (issue) => failure(issue),
    );
    handle(
      CHANNELS.gamesAgentCancel,
      schemas.GamesAgentCancelRequest,
      ({ gameId }) => (agents ? agents.cancel(gameId) : failure(AGENTS_UNAVAILABLE)),
      (issue) => failure(issue),
    );
    handle(
      CHANNELS.gamesAgentUndo,
      schemas.GamesAgentUndoRequest,
      ({ gameId, sha }) => (agents ? agents.undo(gameId, sha) : failure(AGENTS_UNAVAILABLE)),
      (issue) => failure(issue),
    );

    // The shared asset library (read-only). The root comes from settings; a failure is an envelope, never a throw.
    handleBare(CHANNELS.gamesLibraryList, async () => {
      try {
        return ok(await listLibrary((await service.settings.get()).resolvedLibraryRoot ?? ''));
      } catch (error) {
        return failure(error instanceof Error ? error.message : 'Could not list the asset library.');
      }
    });
    handle(
      CHANNELS.gamesLibraryRead,
      schemas.GamesLibraryReadRequest,
      async ({ collection, path }) => {
        const result = await readLibraryFile((await service.settings.get()).resolvedLibraryRoot ?? '', collection, path);
        return result.ok ? ok(result.value) : failure(result.message);
      },
      (issue) => failure(issue),
    );

    // The asset bridge (Theme N).
    handle(CHANNELS.gamesAssetSources, schemas.GamesAssetSourcesRequest, async ({ tab }) => ok(await assets.sources(tab)), (issue) => failure(issue));
    handle(CHANNELS.gamesLibraryImport, schemas.GamesLibraryImportRequest, (req) => assets.importLibrary(req), (issue) => failure(issue));
    handle(CHANNELS.gamesImportAsset, schemas.GamesImportAssetRequest, (req) => assets.importAsset(req), (issue) => failure(issue));
    handle(CHANNELS.gamesResync, schemas.GamesResyncRequest, (req) => assets.resync(req), (issue) => failure(issue));

    // Play-tests (Theme O). The service throws named errors; they come back as failures.
    handle(
      CHANNELS.gamesPlaytests,
      schemas.GamesPlaytestsRequest,
      async ({ gameId }) => {
        if (!playtests) return failure(PLAYTESTS_UNAVAILABLE);
        try {
          return ok({ playtests: await playtests.list(gameId) });
        } catch (error) {
          return failure(error instanceof Error ? error.message : String(error));
        }
      },
      (issue) => failure(issue),
    );
    handle(
      CHANNELS.gamesPlaytestRun,
      schemas.GamesPlaytestRunRequest,
      async ({ gameId, names }) => {
        if (!playtests) return failure(PLAYTESTS_UNAVAILABLE);
        try {
          const { passed, runs } = await playtests.run(gameId, names ? { names } : {});
          return ok({ passed, runs });
        } catch (error) {
          return failure(error instanceof Error ? error.message : String(error));
        }
      },
      (issue) => failure(issue),
    );

    // Web export (Theme P): a folder, a zip or one HTML file. A file format with no `dest` asks with the
    // native save dialog (which asks about replacing, so a picked path may be overwritten); a folder's
    // `dest` is its parent and an existing `<slug>-web/` is always refused.
    handle(
      CHANNELS.gamesExport,
      schemas.GamesExportRequest,
      async (req) => {
        try {
          if (req.format === 'game-folder' || req.dest) return await exporter.exportGame(req);
          const game = await service.resolve(req.gameId);
          if (!game) return failure('That game was not found.');
          const { ext, label } = MEDIA_EXPORT_FORMAT_INFO[req.format];
          const picked = await pickSavePath({ defaultPath: `${gameSlug(game.name)}.${ext}`, filters: [{ name: label, extensions: [ext] }] });
          if (!picked) return failure('cancelled');
          return await exporter.exportGame({ ...req, dest: picked, overwrite: true });
        } catch (error) {
          return failure(error instanceof Error ? error.message : String(error));
        }
      },
      (issue) => failure(issue),
    );
  },
});
