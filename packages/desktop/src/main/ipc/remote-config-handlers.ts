import { app, BrowserWindow } from 'electron';
import { z } from 'zod';

import { guardedFetchFor } from '@midnite/studio-runtime';
import {
  createRemoteConfigService,
  type RemoteConfigService,
} from '@midnite/studio-runtime/remote-config/remote-config-service';
import { REMOTE_CONFIG_CHANNELS } from '@midnite/studio-shared/remote-config';
import { resolveServerOrigin } from '@midnite/studio-shared/server-origin';

import { broadcastToAllWindows } from '../window-manager';
import { handle } from './handle';

/**
 * Remote config (Phase 157 Theme A): feature flags, banners and ad cadence.
 *
 * `remote-config:get` answers main's cached copy (`<userData>/remote-config.json`
 * or `DEFAULT_REMOTE_CONFIG`), and `remote-config:changed` pushes any update.
 * Refreshes at boot, on window focus (throttled to 15 minutes), and hourly.
 */

let service: RemoteConfigService | null = null;

export function remoteConfigService(): RemoteConfigService | null {
  return service;
}

export function registerRemoteConfigHandlers(): void {
  const origin = resolveServerOrigin(process.env.MIDNITE_SERVER_ORIGIN);
  const fetch = guardedFetchFor('remote-config');
  const created = createRemoteConfigService({
    origin,
    dataDir: app.getPath('userData'),
    fetch,
    isWindowFocused: () => BrowserWindow.getFocusedWindow() !== null,
    onChanged: (config) => broadcastToAllWindows(REMOTE_CONFIG_CHANNELS.changed, config),
  });
  service = created;

  handle(REMOTE_CONFIG_CHANNELS.get, z.undefined(), () => created.current(), () => created.current());
  app.on('browser-window-focus', () => void created.onWindowFocus());
  app.on('before-quit', () => created.stop());
  void created.start();
}
