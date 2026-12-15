import { app, ipcMain, shell, type BrowserWindow } from 'electron';
import { watch, type FSWatcher } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isAllowedBannerCtaHref } from '@midnite/studio-shared/remote-config';
import {
  appendDismissedBanner,
  BannersPrefsSchema,
  SUITE_PREFS_FILE_NAME,
  SUITE_PREFS_VERSION,
} from '@midnite/studio-shared/suite-prefs';

import { LAUNCHER_CHANNELS, type LauncherResult } from '../common/bridge';

/**
 * Reads and writes the `banners` group of `<appData>/Midnite Runtime/suite-prefs.json`
 * so banner dismissals in the launcher hide the same banner in Studio (and vice versa).
 */
export function createLauncherBannersPrefs(runtimeDir: string) {
  const filePath = join(runtimeDir, SUITE_PREFS_FILE_NAME);
  const listeners = new Set<(dismissed: string[]) => void>();
  let watcher: FSWatcher | null = null;
  let lastSerialized = '';

  const readJson = async (): Promise<Record<string, unknown>> => {
    try {
      const raw = await readFile(filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Missing or unreadable file falls back to empty object.
    }
    return {};
  };

  const readDismissed = async (): Promise<string[]> => {
    const doc = await readJson();
    const parsed = BannersPrefsSchema.safeParse(doc.banners ?? {});
    return parsed.success ? parsed.data.dismissed : [];
  };

  const emitIfChanged = async () => {
    const dismissed = await readDismissed();
    const serialized = JSON.stringify(dismissed);
    if (serialized === lastSerialized) return;
    lastSerialized = serialized;
    for (const listener of listeners) listener(dismissed);
  };

  const startWatch = () => {
    if (watcher !== null) return;
    try {
      watcher = watch(runtimeDir, (_event, fileName) => {
        if (fileName !== null && fileName !== SUITE_PREFS_FILE_NAME) return;
        void emitIfChanged();
      });
    } catch {
      // Directory may not exist yet; created on first write.
    }
  };

  return {
    async dismissed(): Promise<string[]> {
      const list = await readDismissed();
      lastSerialized = JSON.stringify(list);
      startWatch();
      return list;
    },
    async dismiss(id: string): Promise<string[]> {
      await mkdir(runtimeDir, { recursive: true });
      const doc = await readJson();
      const current = BannersPrefsSchema.safeParse(doc.banners ?? {});
      const next = appendDismissedBanner(current.success ? current.data.dismissed : [], id);
      const nextDoc = {
        version: SUITE_PREFS_VERSION,
        ...doc,
        banners: { dismissed: next },
      };
      const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
      await writeFile(tmp, `${JSON.stringify(nextDoc, null, 2)}\n`, 'utf8');
      await rename(tmp, filePath);
      lastSerialized = JSON.stringify(next);
      startWatch();
      for (const listener of listeners) listener(next);
      return next;
    },
    onChanged(listener: (dismissed: string[]) => void): () => void {
      listeners.add(listener);
      startWatch();
      return () => {
        listeners.delete(listener);
      };
    },
    close(): void {
      watcher?.close();
      watcher = null;
      listeners.clear();
    },
  };
}

export function registerBannersIpc(getWindow: () => BrowserWindow | null): void {
  const runtimeDir = join(app.getPath('appData'), 'Midnite Runtime');
  const prefs = createLauncherBannersPrefs(runtimeDir);

  prefs.onChanged((dismissed) => {
    const win = getWindow();
    if (win !== null && !win.isDestroyed()) {
      win.webContents.send(LAUNCHER_CHANNELS.bannersChanged, dismissed);
    }
  });

  ipcMain.handle(LAUNCHER_CHANNELS.bannersDismissed, () => prefs.dismissed());
  ipcMain.handle(LAUNCHER_CHANNELS.bannersDismiss, (_event, id: unknown) => {
    if (typeof id !== 'string' || id.length === 0) return prefs.dismissed();
    return prefs.dismiss(id);
  });
  ipcMain.handle(LAUNCHER_CHANNELS.bannersOpenHref, async (_event, href: unknown): Promise<LauncherResult> => {
    if (typeof href !== 'string' || !isAllowedBannerCtaHref(href)) {
      return { ok: false, message: 'Refused: unsupported banner CTA link.' };
    }
    try {
      await shell.openExternal(href);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });

  app.on('will-quit', () => prefs.close());
}
