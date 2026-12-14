import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { app, ipcMain, nativeTheme, shell, type BrowserWindow } from 'electron';
import { changelogPageUrl } from '@midnite/studio-shared/release';
import { z } from 'zod';

import { EXTERNAL_LINKS, LAUNCHER_CHANNELS, THEME_SOURCES, type LauncherPrivacy, type LauncherResult, type LauncherSelfStatus } from '../common/bridge';
import { APP_IDS, appById, studioHosts, type AppId } from '../common/catalog';
import { parseChangelog, type ChangelogPayload } from '../common/changelog';
import type { createAppsOps } from './bundles/apps-ops';
import { ChangelogRequestSchema, answerChangelogLatest } from './changelog';
import { CHANGELOG_PAGE_URL, CHANGELOG_RAW_URL, DOWNLOAD_URL, ISSUES_URL, RELEASES_URL, SITE_URL } from './constants';
import { fetchStudioRelease } from './feed';
import { installStudio } from './install';
import { LauncherPrivacySchema } from './privacy';
import { appLink } from './links';
import { findStudio, isStudioRunning, studioStatus } from './studio';

const AppIdSchema = z.object({ id: z.enum(APP_IDS) });
const AppOpenSchema = z.object({ id: z.enum(APP_IDS), featureId: z.string().max(64).optional() });
const LinkSchema = z.enum(EXTERNAL_LINKS);
const ThemeSchema = z.enum(THEME_SOURCES);
/** `manual` is a click on Check again; anything else (including no argument) is an automatic call. */
const StatusOptionsSchema = z.object({ manual: z.boolean().optional() }).optional();
const isManual = (raw: unknown): boolean => StatusOptionsSchema.safeParse(raw).data?.manual === true;

let pendingApp: AppId | null = null;

/** Parks the app a `midnite://` link asked for until the renderer mounts and takes it. */
export function takePendingApp(id?: AppId): AppId | null {
  if (id !== undefined) {
    pendingApp = id;
    return null;
  }
  const taken = pendingApp;
  pendingApp = null;
  return taken;
}

const failure = (message: string): LauncherResult => ({ ok: false, message });

export type AppsIpc = {
  ops: ReturnType<typeof createAppsOps>;
  /** Path of an app's installed bundle stub, or `null` — the router's first step. */
  findBundle(id: AppId): Promise<string | null>;
};

/** The launcher itself (`self-update.ts`). */
export type SelfIpc = {
  status(options: { feedOff: boolean }): Promise<LauncherSelfStatus>;
  update(): LauncherResult;
};

/** Phase 115 Theme A: the launcher's own privacy switches (`privacy.ts`). */
export type PrivacyIpc = {
  /** Whether an automatic call may run for this switch right now. */
  allowed(id: 'launcher-updates' | 'launcher-catalog'): Promise<boolean>;
  get(): Promise<LauncherPrivacy>;
  set(next: LauncherPrivacy): Promise<LauncherPrivacy>;
};

/** Phase 156 Theme D: the account handoff an Open into Studio carries first (`account-ops.ts`). */
export type AccountIpc = { studioHandoffLink(): Promise<string | null> };

export function registerIpc(
  getWindow: () => BrowserWindow | null,
  apps: AppsIpc,
  self: SelfIpc,
  privacy: PrivacyIpc,
  account: AccountIpc = { studioHandoffLink: async () => null },
): void {
  ipcMain.handle(LAUNCHER_CHANNELS.appsStatus, async (_event, raw: unknown) =>
    apps.ops.status({ catalogOff: !isManual(raw) && !(await privacy.allowed('launcher-catalog')) }),
  );

  ipcMain.handle(LAUNCHER_CHANNELS.selfStatus, async (_event, raw: unknown) =>
    self.status({ feedOff: !isManual(raw) && !(await privacy.allowed('launcher-updates')) }),
  );

  ipcMain.handle(LAUNCHER_CHANNELS.privacyGet, () => privacy.get());
  ipcMain.handle(LAUNCHER_CHANNELS.privacySet, async (_event, raw: unknown) => {
    const parsed = LauncherPrivacySchema.safeParse(raw);
    return parsed.success ? privacy.set(parsed.data) : privacy.get();
  });
  ipcMain.handle(LAUNCHER_CHANNELS.selfUpdate, (): LauncherResult => self.update());

  // Ops return the result envelope and never throw; a payload that is not an app id is a failure, not an exception.
  ipcMain.handle(LAUNCHER_CHANNELS.appInstall, async (_event, raw: unknown): Promise<LauncherResult> => {
    const parsed = AppIdSchema.safeParse(raw);
    return parsed.success ? apps.ops.install(parsed.data.id) : failure('Unknown app.');
  });

  ipcMain.handle(LAUNCHER_CHANNELS.appUninstall, async (_event, raw: unknown): Promise<LauncherResult> => {
    const parsed = AppIdSchema.safeParse(raw);
    return parsed.success ? apps.ops.uninstall(parsed.data.id) : failure('Unknown app.');
  });

  ipcMain.on(LAUNCHER_CHANNELS.themeSet, (_event, raw: unknown) => {
    const parsed = ThemeSchema.safeParse(raw);
    if (parsed.success) nativeTheme.themeSource = parsed.data;
  });

  ipcMain.handle(LAUNCHER_CHANNELS.studioStatus, async (_event, raw: unknown) =>
    studioStatus({ feedOff: !isManual(raw) && !(await privacy.allowed('launcher-updates')) }),
  );

  ipcMain.handle(LAUNCHER_CHANNELS.studioInstall, () =>
    installStudio({
      isRunning: isStudioRunning,
      onProgress: (progress) => getWindow()?.webContents.send(LAUNCHER_CHANNELS.studioProgress, progress),
    }),
  );

  // Moves Studio to the Trash, never `rm` — an uninstall from a launcher should be undoable from Finder.
  ipcMain.handle(LAUNCHER_CHANNELS.studioUninstall, async (): Promise<LauncherResult> => {
    const installed = await findStudio();
    if (installed === null) return failure('Midnyte Studio is not installed.');
    if (await isStudioRunning()) return failure('Midnyte Studio is running — quit it first.');
    try {
      await shell.trashItem(installed.path);
      return { ok: true };
    } catch (error) {
      return failure(error instanceof Error ? error.message : String(error));
    }
  });

  ipcMain.handle(LAUNCHER_CHANNELS.studioReveal, async (): Promise<LauncherResult> => {
    const installed = await findStudio();
    if (installed === null) return failure('Midnyte Studio is not installed.');
    shell.showItemInFolder(installed.path);
    return { ok: true };
  });

  ipcMain.handle(LAUNCHER_CHANNELS.appPending, () => takePendingApp());

  ipcMain.handle(LAUNCHER_CHANNELS.appOpen, async (_event, raw: unknown): Promise<LauncherResult> => {
    const parsed = AppOpenSchema.safeParse(raw);
    if (!parsed.success) return failure('Unknown app.');
    // The app's own bundle first; Studio hosts it when that is absent (or will not open).
    if (parsed.data.id !== 'studio') {
      const stub = await apps.findBundle(parsed.data.id);
      if (stub !== null && (await shell.openPath(stub)) === '') return { ok: true };
    }
    const app = appById(parsed.data.id);
    if (!studioHosts(app)) return failure(`Midnyte ${app.name} is not released yet.`);
    if ((await findStudio()) === null) return failure('Install Midnyte Studio first — every app runs in it for now.');
    try {
      await shell.openExternal(appLink(parsed.data.id, parsed.data.featureId));
      // A sign-in here signs Studio in too — after the app's own link and unawaited, so an offline mint
      // never delays the Open (Studio queues a handoff that lands before its account service is up).
      void account
        .studioHandoffLink()
        .then((handoff) => (handoff === null ? undefined : shell.openExternal(handoff)))
        .catch(() => {});
      return { ok: true };
    } catch (error) {
      return failure(error instanceof Error ? error.message : String(error));
    }
  });

  ipcMain.handle(LAUNCHER_CHANNELS.changelogLatest, (_event, raw: unknown) => answerChangelogLatest(raw));

  ipcMain.handle(LAUNCHER_CHANNELS.changelogOpen, async (_event, raw: unknown): Promise<LauncherResult> => {
    const parsed = ChangelogRequestSchema.safeParse(raw);
    if (!parsed.success) return failure('Unknown app.');
    await shell.openExternal(changelogPageUrl(parsed.data.app));
    return { ok: true };
  });

  ipcMain.handle(LAUNCHER_CHANNELS.linkOpen, async (_event, raw: unknown): Promise<LauncherResult> => {
    const parsed = LinkSchema.safeParse(raw);
    if (!parsed.success) return failure('Unknown link.');
    let url: string;
    switch (parsed.data) {
      case 'website':
        url = SITE_URL;
        break;
      case 'releases':
        url = RELEASES_URL;
        break;
      case 'download':
        url = DOWNLOAD_URL;
        break;
      case 'notes':
        url = (await fetchStudioRelease()).release?.notesUrl ?? RELEASES_URL;
        break;
      case 'changelog':
        url = CHANGELOG_PAGE_URL;
        break;
      case 'issues':
        url = ISSUES_URL;
        break;
    }
    await shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle(LAUNCHER_CHANNELS.changelogGet, async (): Promise<ChangelogPayload> => {
    // Dev reads the repo's CHANGELOG.md; a packaged build never trusts cwd and goes to the feed.
    const candidatePaths = app.isPackaged
      ? []
      : [resolve(__dirname, '../../../../CHANGELOG.md'), resolve(__dirname, '../../../CHANGELOG.md')];
    let md: string | null = null;
    for (const p of candidatePaths) {
      try {
        const text = await readFile(p, 'utf8');
        if (text && text.trim().length > 0) {
          md = text;
          break;
        }
      } catch {
        // continue
      }
    }

    if (!md) {
      try {
        const res = await fetch(CHANGELOG_RAW_URL, { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          md = await res.text();
        }
      } catch {
        // network fetch failed
      }
    }

    if (!md) {
      return { releases: [], rawMarkdown: '', error: 'Could not load changelog.' };
    }

    try {
      const releases = parseChangelog(md);
      return { releases, rawMarkdown: md, error: null };
    } catch (err) {
      return {
        releases: [],
        rawMarkdown: md,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
}
