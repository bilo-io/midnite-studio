import { createReportBridge, type ReportBridge } from '@midnite/studio-feature-report/bridge';
import { createBridgeSlice, type RendererIpc } from '@midnite/studio-runtime/app-main/bridge-slice';
import type { MidniteStudioBridge } from '@midnite/studio-shared';
import { CHANNELS, EVENT_CHANNELS } from '@midnite/studio-shared/ipc/channels';

type Media = MidniteStudioBridge['media'];

/**
 * The slice of `window.midniteStudio` GameDev exposes — what media-core and the Maps, Terrain, Sprites, Models
 * and Games tabs read, and nothing else: the media store with its change and export events, the four media
 * namespaces and the whole `games` namespace. No `secrets` namespace at all, so a key cannot be read from
 * the renderer even by accident; no git, pty or browser (`bridge.test.ts` holds the list).
 */
export type GameDevBridge = {
  games: MidniteStudioBridge['games'];
  media: Pick<Media, 'project' | 'file' | 'reveal' | 'ffmpegStatus' | 'export' | 'cancelExport' | 'onChanged' | 'onExportProgress' | 'map' | 'terrain' | 'sprite' | 'model' | 'animation'>;
  /** Report an Issue — the report feature's own bridge half. */
  report: ReportBridge;
};

export type { RendererIpc };

export function createGameDevBridge(ipc: RendererIpc): GameDevBridge {
  const slice = createBridgeSlice(ipc);
  const { call, send, subscribe } = slice;
  return {
    games: {
      settings: {
        get: () => call(CHANNELS.gamesSettingsGet),
        set: (req) => call(CHANNELS.gamesSettingsSet, req),
      },
      list: () => call(CHANNELS.gamesList),
      create: (req) => call(CHANNELS.gamesCreate, req),
      add: (req) => call(CHANNELS.gamesAdd, req),
      manifest: {
        get: (req) => call(CHANNELS.gamesGetManifest, req),
        set: (req) => call(CHANNELS.gamesSetManifest, req),
      },
      run: (req) => call(CHANNELS.gamesRun, req),
      stop: (req) => call(CHANNELS.gamesStop, req),
      reload: (req) => call(CHANNELS.gamesReload, req),
      // One-way: fires every resize frame.
      setBounds: (req) => send(CHANNELS.gamesSetBounds, req),
      setVisible: (req) => send(CHANNELS.gamesSetVisible, req),
      toolbar: (req) => call(CHANNELS.gamesToolbar, req),
      juice: (req) => call(CHANNELS.gamesJuice, req),
      logs: (req) => call(CHANNELS.gamesLogs, req),
      kitUpgrade: (req) => call(CHANNELS.gamesKitUpgrade, req),
      rename: (req) => call(CHANNELS.gamesRename, req),
      forget: (req) => call(CHANNELS.gamesForget, req),
      reveal: (req) => call(CHANNELS.gamesReveal, req),
      deleteInfo: (req) => call(CHANNELS.gamesDeleteInfo, req),
      delete: (req) => call(CHANNELS.gamesDelete, req),
      doctor: (req) => call(CHANNELS.gamesDoctor, req),
      doctorFix: (req) => call(CHANNELS.gamesDoctorFix, req),
      levels: {
        list: (req) => call(CHANNELS.gamesLevels, req),
        get: (req) => call(CHANNELS.gamesLevelGet, req),
        set: (req) => call(CHANNELS.gamesLevelSet, req),
        notes: (req) => call(CHANNELS.gamesLevelNotesGet, req),
        setNotes: (req) => call(CHANNELS.gamesLevelNotesSet, req),
        history: (req) => call(CHANNELS.gamesLevelHistory, req),
        at: (req) => call(CHANNELS.gamesLevelAt, req),
        mapAsset: (req) => call(CHANNELS.gamesLevelMapAsset, req),
        model: (req) => call(CHANNELS.gamesLevelModel, req),
        prefabs: {
          list: (req) => call(CHANNELS.gamesLevelPrefabs, req),
          get: (req) => call(CHANNELS.gamesLevelPrefabGet, req),
          set: (req) => call(CHANNELS.gamesLevelPrefabSet, req),
          delete: (req) => call(CHANNELS.gamesLevelPrefabDelete, req),
        },
        assetThumb: (req) => call(CHANNELS.gamesLevelAssetThumb, req),
        terrainDetail: (req) => call(CHANNELS.gamesLevelTerrainDetail, req),
        preview: (req) => call(CHANNELS.gamesLevelPreview, req),
        previewEnd: (req) => call(CHANNELS.gamesLevelPreviewEnd, req),
        onEditorRequest: (handler) => subscribe(EVENT_CHANNELS.gamesLevelEditorRequest, handler),
        editorReply: (payload) => send(CHANNELS.gamesLevelEditorReply, payload),
        editorOpen: (scene) => send(CHANNELS.gamesLevelEditorOpen, scene),
      },
      goto: (req) => call(CHANNELS.gamesGoto, req),
      entities: {
        get: (req) => call(CHANNELS.gamesEntities, req),
        watch: (req) => {
          const watcherId = `w${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
          void call(CHANNELS.gamesEntitiesWatch, { gameId: req.gameId, watcherId, on: true });
          return () => {
            void call(CHANNELS.gamesEntitiesWatch, { gameId: req.gameId, watcherId, on: false });
          };
        },
      },
      onEntityState: (handler) => subscribe(EVENT_CHANNELS.gamesEntityState, handler),
      debug: (req) => call(CHANNELS.gamesDebug, req),
      navMesh: (req) => call(CHANNELS.gamesNavMesh, req),
      popOut: (req) => call(CHANNELS.gamesPopOut, req),
      popped: () => call(CHANNELS.gamesPopped),
      onPopState: (handler) => subscribe(EVENT_CHANNELS.gamesPopState, handler),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.gamesChanged, handler),
      onOpen: (handler) => subscribe(EVENT_CHANNELS.gamesOpen, handler),
      onRunState: (handler) => subscribe(EVENT_CHANNELS.gamesRunState, handler),
      onConsole: (handler) => subscribe(EVENT_CHANNELS.gamesConsole, handler),
      agent: {
        run: (req) => call(CHANNELS.gamesAgentRun, req),
        cancel: (req) => call(CHANNELS.gamesAgentCancel, req),
        undo: (req) => call(CHANNELS.gamesAgentUndo, req),
        onProgress: (handler) => subscribe(EVENT_CHANNELS.gamesAgentProgress, handler),
      },
      assets: {
        library: {
          list: () => call(CHANNELS.gamesLibraryList),
          read: (req) => call(CHANNELS.gamesLibraryRead, req),
          import: (req) => call(CHANNELS.gamesLibraryImport, req),
        },
        sources: (req) => call(CHANNELS.gamesAssetSources, req),
        import: (req) => call(CHANNELS.gamesImportAsset, req),
        resync: (req) => call(CHANNELS.gamesResync, req),
      },
      playtests: {
        list: (req) => call(CHANNELS.gamesPlaytests, req),
        run: (req) => call(CHANNELS.gamesPlaytestRun, req),
      },
      export: (req) => call(CHANNELS.gamesExport, req),
    },
    media: {
      project: {
        list: (req) => call(CHANNELS.mediaProjectList, req),
        create: (req) => call(CHANNELS.mediaProjectCreate, req),
        rename: (req) => call(CHANNELS.mediaProjectRename, req),
        remove: (req) => call(CHANNELS.mediaProjectRemove, req),
      },
      file: {
        list: (req) => call(CHANNELS.mediaFileList, req),
        read: (req) => call(CHANNELS.mediaFileRead, req),
        write: (req) => call(CHANNELS.mediaFileWrite, req),
        rename: (req) => call(CHANNELS.mediaFileRename, req),
        remove: (req) => call(CHANNELS.mediaFileRemove, req),
      },
      reveal: (req) => call(CHANNELS.mediaReveal, req),
      ffmpegStatus: () => call(CHANNELS.mediaFfmpegStatus),
      export: (req) => call(CHANNELS.mediaExport, req),
      cancelExport: (req) => call(CHANNELS.mediaExportCancel, req),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaChanged, handler),
      onExportProgress: (handler) => subscribe(EVENT_CHANNELS.mediaExportProgress, handler),
      map: {
        get: (req) => call(CHANNELS.mediaMapGet, req),
        setView: (req) => call(CHANNELS.mediaMapSetView, req),
        sources: () => call(CHANNELS.mediaMapSources),
        cache: (req) => call(CHANNELS.mediaMapCache, req),
        capture: (req) => call(CHANNELS.mediaMapCapture, req),
        captureCancel: (req) => call(CHANNELS.mediaMapCaptureCancel, req),
        onCaptureProgress: (handler) => subscribe(EVENT_CHANNELS.mediaMapCaptureProgress, handler),
        onOpen: (handler) => subscribe(EVENT_CHANNELS.mediaMapOpen, handler),
      },
      terrain: {
        library: (req) => call(CHANNELS.mediaTerrainLibrary, req),
        get: (req) => call(CHANNELS.mediaTerrainGet, req),
        setSpec: (req) => call(CHANNELS.mediaTerrainSetSpec, req),
        setInput: (req) => call(CHANNELS.mediaTerrainSetInput, req),
        build: (req) => call(CHANNELS.mediaTerrainBuild, req),
        cancel: (req) => call(CHANNELS.mediaTerrainCancel, req),
        paint: (req) => call(CHANNELS.mediaTerrainPaint, req),
        roadKey: (req) => call(CHANNELS.mediaTerrainRoadKey, req),
        export: (req) => call(CHANNELS.mediaTerrainExport, req),
        onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaTerrainProgress, handler),
        onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaTerrainChanged, handler),
        onOpen: (handler) => subscribe(EVENT_CHANNELS.mediaTerrainOpen, handler),
      },
      animation: {
        list: () => call(CHANNELS.mediaAnimation, { op: 'list' }),
        importFiles: () => call(CHANNELS.mediaAnimation, { op: 'importFiles' }),
        importFolder: () => call(CHANNELS.mediaAnimation, { op: 'importFolder' }),
        importBytes: (req) => call(CHANNELS.mediaAnimation, { op: 'importBytes', ...req }),
        update: (req) => call(CHANNELS.mediaAnimation, { op: 'update', ...req }),
        remove: (req) => call(CHANNELS.mediaAnimation, { op: 'remove', ...req }),
        read: (req) => call(CHANNELS.mediaAnimation, { op: 'read', ...req }),
        sketchfabStatus: () => call(CHANNELS.mediaAnimation, { op: 'sketchfabStatus' }),
        sketchfabSearch: (req) => call(CHANNELS.mediaAnimation, { op: 'sketchfabSearch', ...req }),
        sketchfabDownload: (req) => call(CHANNELS.mediaAnimation, { op: 'sketchfabDownload', ...req }),
        sketchfabCancel: (req) => call(CHANNELS.mediaAnimation, { op: 'sketchfabCancel', ...req }),
        onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaAnimationChanged, handler),
        onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaAnimationProgress, handler),
      },
      model: {
        providers: () => call(CHANNELS.mediaModelProviders),
        generate: (req) => call(CHANNELS.mediaModelGenerate, req),
        cancel: (req) => call(CHANNELS.mediaModelCancel, req),
        export: (req) => call(CHANNELS.mediaModelExport, req),
        saveEdit: (req) => call(CHANNELS.mediaModelSaveEdit, req),
        library: {
          list: (req) => call(CHANNELS.mediaModelLibrary, { op: 'list', ...req }),
          migrate: (req) => call(CHANNELS.mediaModelLibrary, { op: 'migrate', ...req }),
          rename: (req) => call(CHANNELS.mediaModelLibrary, { op: 'rename', ...req }),
          move: (req) => call(CHANNELS.mediaModelLibrary, { op: 'move', ...req }),
          delete: (req) => call(CHANNELS.mediaModelLibrary, { op: 'delete', ...req }),
          duplicate: (req) => call(CHANNELS.mediaModelLibrary, { op: 'duplicate', ...req }),
          newGroup: (req) => call(CHANNELS.mediaModelLibrary, { op: 'newGroup', ...req }),
        },
        mesh: {
          read: (req) => call(CHANNELS.mediaModelMesh, { op: 'read', ...req }),
          write: (req) => call(CHANNELS.mediaModelMesh, { op: 'write', ...req }),
          appendOps: (req) => call(CHANNELS.mediaModelMesh, { op: 'appendOps', ...req }),
          readOps: (req) => call(CHANNELS.mediaModelMesh, { op: 'readOps', ...req }),
          writeTexture: (req) => call(CHANNELS.mediaModelMesh, { op: 'writeTexture', ...req }),
        },
        sf3d: {
          status: () => call(CHANNELS.mediaModelSf3d, { op: 'status' }),
          consent: (req) => call(CHANNELS.mediaModelSf3d, { op: 'consent', ...req }),
          revokeConsent: () => call(CHANNELS.mediaModelSf3d, { op: 'revokeConsent' }),
          install: () => call(CHANNELS.mediaModelSf3d, { op: 'install' }),
          cancelInstall: () => call(CHANNELS.mediaModelSf3d, { op: 'cancelInstall' }),
          uninstall: () => call(CHANNELS.mediaModelSf3d, { op: 'uninstall' }),
          generate: (req) => call(CHANNELS.mediaModelSf3d, { op: 'generate', ...req }),
          cancelGenerate: (req) => call(CHANNELS.mediaModelSf3d, { op: 'cancelGenerate', ...req }),
          onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaModelSf3dProgress, handler),
        },
        onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaModelProgress, handler),
        onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaModelChanged, handler),
        onOpen: (handler) => subscribe(EVENT_CHANNELS.mediaModelOpen, handler),
      },
      sprite: {
        library: (req) => call(CHANNELS.mediaSpriteLibrary, req),
        get: (req) => call(CHANNELS.mediaSpriteGet, req),
        setSpec: (req) => call(CHANNELS.mediaSpriteSetSpec, req),
        setReference: (req) => call(CHANNELS.mediaSpriteSetReference, req),
        generate: (req) => call(CHANNELS.mediaSpriteGenerate, req),
        cancel: (req) => call(CHANNELS.mediaSpriteCancel, req),
        patchFrames: (req) => call(CHANNELS.mediaSpritePatchFrames, req),
        export: (req) => call(CHANNELS.mediaSpriteExport, req),
        importMap: (req) => call(CHANNELS.mediaSpriteImportMap, req),
        onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaSpriteProgress, handler),
        onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaSpriteChanged, handler),
        onOpen: (handler) => subscribe(EVENT_CHANNELS.mediaSpriteOpen, handler),
        onRenderRequest: (handler) => subscribe(EVENT_CHANNELS.mediaSpriteRenderRequest, handler),
        renderReady: (req) => call(CHANNELS.mediaSpriteRenderReady, req),
        renderFrames: (req) => call(CHANNELS.mediaSpriteRenderFrames, req),
      },
    },
    report: createReportBridge(slice),
  };
}
