import type { ForgeHostBridge } from '@midnite/studio-shared';
import { CHANNELS } from '@midnite/studio-shared/ipc/channels';

/**
 * forge-host's preload half: `window.midniteStudio.forgeHost`, one method per `op` of the `forgeHost`
 * channel. Channel names by source path (the shared barrel would drag every zod schema into the preload);
 * the slice is typed structurally, as `report/bridge.ts` does.
 */
export type ForgeHostBridgeSlice = { call<Req, Res>(channel: string, req?: Req): Promise<Res> };

export function createForgeHostBridge({ call }: ForgeHostBridgeSlice): ForgeHostBridge {
  return {
    status: () => call(CHANNELS.forgeHost, { op: 'status' }),
    picker: () => call(CHANNELS.forgeHost, { op: 'picker' }),
    parseUrl: (req) => call(CHANNELS.forgeHost, { op: 'parseUrl', ...req }),
    saveSelection: (req) => call(CHANNELS.forgeHost, { op: 'saveSelection', ...req }),
    forgeStart: () => call(CHANNELS.forgeHost, { op: 'forgeStart' }),
    forgeStop: () => call(CHANNELS.forgeHost, { op: 'forgeStop' }),
    settings: () => call(CHANNELS.forgeHost, { op: 'settings' }),
    saveSettings: (req) => call(CHANNELS.forgeHost, { op: 'saveSettings', ...req }),
    importMirrors: (req) => call(CHANNELS.forgeHost, { op: 'importMirrors', ...(req ?? {}) }),
    mirrorBlastRadius: (req) => call(CHANNELS.forgeHost, { op: 'mirrorBlastRadius', ...req }),
    deleteMirror: (req) => call(CHANNELS.forgeHost, { op: 'deleteMirror', ...req }),
    removeRunner: (req) => call(CHANNELS.forgeHost, { op: 'removeRunner', ...req }),
    drillRun: () => call(CHANNELS.forgeHost, { op: 'drillRun' }),
    storageInspect: (req) => call(CHANNELS.forgeHost, { op: 'storageInspect', ...req }),
    storageMovePlan: (req) => call(CHANNELS.forgeHost, { op: 'storageMovePlan', ...req }),
    storageMove: (req) => call(CHANNELS.forgeHost, { op: 'storageMove', ...req }),
    storageMoveClear: () => call(CHANNELS.forgeHost, { op: 'storageMoveClear' }),
    restoreMirror: (req) => call(CHANNELS.forgeHost, { op: 'restoreMirror', ...req }),
    replayMetadata: (req) => call(CHANNELS.forgeHost, { op: 'replayMetadata', ...req }),
    createForgeUser: (req) => call(CHANNELS.forgeHost, { op: 'createForgeUser', ...req }),
    runs: (req) => call(CHANNELS.forgeHost, { op: 'runs', ...req }),
    downloadArtifacts: (req) => call(CHANNELS.forgeHost, { op: 'downloadArtifacts', ...req }),
    remoteRunnerSetup: (req) => call(CHANNELS.forgeHost, { op: 'remoteRunnerSetup', ...req }),
    hostRunnerSetup: () => call(CHANNELS.forgeHost, { op: 'hostRunnerSetup' }),
  };
}
