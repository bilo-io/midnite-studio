import { app, type BrowserWindow, ipcMain } from 'electron';

import { createRemoteConfigService } from '@midnite/studio-runtime/remote-config/remote-config-service';
import { defaultRemoteConfig, REMOTE_CONFIG_CHANNELS } from '@midnite/studio-shared/remote-config';
import { resolveServerOrigin } from '@midnite/studio-shared/server-origin';

import { APP_IDS } from '../common/catalog';

/**
 * Remote config in the launcher (Phase 157 Theme A): feature flags, banners
 * and ad cadence, cached in `<userData>/remote-config.json`.
 */
export function registerRemoteConfigIpc(getWindow: () => BrowserWindow | null): void {
  const origin = resolveServerOrigin(process.env.MIDNITE_SERVER_ORIGIN);
  const service = createRemoteConfigService({
    origin,
    dataDir: app.getPath('userData'),
    fetch: (url, init) => globalThis.fetch(url, init),
    defaults: defaultRemoteConfig({ appIds: APP_IDS }),
    isWindowFocused: () => getWindow()?.isFocused() ?? false,
    onChanged: (config) => {
      const win = getWindow();
      if (win && !win.isDestroyed()) win.webContents.send(REMOTE_CONFIG_CHANNELS.changed, config);
    },
  });

  ipcMain.handle(REMOTE_CONFIG_CHANNELS.get, () => service.current());
  app.on('browser-window-focus', () => void service.onWindowFocus());
  app.on('before-quit', () => service.stop());
  void service.start();
}
