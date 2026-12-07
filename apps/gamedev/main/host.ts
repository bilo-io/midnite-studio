import { pathToFileURL } from 'node:url';

import { effectiveVideoRoot, resolveHandoffPath, stopAllVideoProcesses } from '@midnite/studio-feature-media-video/main';
import { mediaCoreMain } from '@midnite/studio-feature-media-core/main';
import {
  gamedevModuleMain,
  resolveGameDevFileUrl,
  type GameDevElectron,
  type GameDevServices,
} from '@midnite/studio-module-gamedev/main';
import { CREATOR_REPO_ID, creatorModuleMain, resolveCreatorFileUrl, type CreatorElectron } from '@midnite/studio-module-creator/main';
import {
  connectRuntimeVault,
  createIpcContext,
  mountModuleMains,
  vaultHostSocketPath,
  type ModuleMount,
} from '@midnite/studio-runtime';
import { MSTUDIO_FILE_SCHEME } from '@midnite/studio-shared';

/** What GameDev's host hands the Creator module on top of GameDev's own pieces: Report an Issue, printing and Audio's import. */
export type GameDevCreatorPieces = Pick<CreatorElectron, 'report' | 'printToPdf' | 'pickImportFiles' | 'videoTemplateRoot' | 'openPath' | 'fetch'>;

export type GameDevHostElectron = Omit<GameDevElectron, 'extraRepoIds' | 'resolveVideoExportInput'> & { creator: GameDevCreatorPieces };

/**
 * Mounts the GameDev host's modules — GameDev and Creator (Phase 124 Theme E.3) — through `mountModuleMains`. Both
 * serve one media root (`<userData>/media`), so there is one media service and one media-core: GameDev's mount
 * registers it (resolving Creator's repo id too, and Video's outputs for export), and Creator's mount leaves its
 * media-core channels to it (`shared`) and builds on GameDev's service. Report an Issue is Creator's mount's.
 * Returns GameDev's services for the quit path, and the hook that stops Creator's video renders.
 */
export function registerGameDevHost(el: GameDevHostElectron): GameDevServices & { shutdown: () => void } {
  const { creator, ...gamedevEl } = el;
  // Creator's image-provider keys, read in main from the runtime vault as `gamedev` — never sent to the renderer.
  const vault = connectRuntimeVault({ socketPath: vaultHostSocketPath(el.vaultDirectory), appId: 'gamedev', identity: el.pairing });
  let services: GameDevServices | null = null;
  const gamedevElectron: GameDevElectron = {
    ...gamedevEl,
    extraRepoIds: [CREATOR_REPO_ID],
    resolveVideoExportInput: async (projectId, name) => {
      const resolved = await resolveHandoffPath(projectId, 'output', name);
      return resolved.ok ? resolved.path : null;
    },
  };
  const creatorElectron: CreatorElectron = {
    ipcMain: el.ipcMain,
    trashItem: el.trashItem,
    send: el.send,
    mediaRoot: el.mediaRoot,
    videoSettingsDir: el.userData,
    revealPath: el.revealPath,
    pickSavePath: el.pickSavePath,
    ffmpegStatus: el.ffmpegStatus,
    readKey: (key) => vault.get('secrets', key),
    media: () => {
      if (services === null) throw new Error('the GameDev module registers before the Creator module');
      return services.media;
    },
    ...creator,
  };
  const mounts: ModuleMount[] = [
    { module: gamedevModuleMain, services: { electron: gamedevElectron, onRegistered: (s: GameDevServices) => void (services = s) } },
    { module: creatorModuleMain, services: { electron: creatorElectron }, shared: mediaCoreMain.channels },
  ];
  mountModuleMains(createIpcContext(el), mounts);
  if (services === null) throw new Error('the GameDev module did not register');
  const gamedev: GameDevServices = services;
  return {
    ...gamedev,
    close: () => {
      gamedev.close();
      vault.close();
    },
    shutdown: () => stopAllVideoProcesses(),
  };
}

/** The electron pieces the host's one `mstudio-file://` handler needs. */
export type HostProtocolElectron = {
  handle: (scheme: string, handler: (request: { url: string }) => Promise<Response>) => void;
  fetchFile: (fileUrl: string) => Promise<Response>;
};

/**
 * Electron allows one handler per scheme, so the host's is the two modules' resolvers in turn: GameDev's
 * (`repo/<gamedev repo id>/…`), then Creator's (`repo/<creator repo id>/…` and the Video tab's `video/…`). Each
 * answers `null` for a URL that is not its own and jails what it serves to the one media root; no match is a 404.
 */
export function installGameDevHostFileProtocol(el: HostProtocolElectron, mediaRoot: string): void {
  el.handle(MSTUDIO_FILE_SCHEME, async (request) => {
    const target = (await resolveGameDevFileUrl(request.url, mediaRoot)) ?? (await resolveCreatorFileUrl(request.url, mediaRoot, effectiveVideoRoot));
    if (!target) return new Response('not found', { status: 404 });
    return el.fetchFile(pathToFileURL(target).toString());
  });
}
