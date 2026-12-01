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
  };
}
