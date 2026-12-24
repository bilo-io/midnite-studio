import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import {
  CHANNELS,
  EVENT_CHANNELS,
  resolveSuitePrefs,
  SuitePrefsSetRequestSchema,
  SuiteReleaseNotesRequest,
  WindowReloadRequest,
  WindowSetBackgroundRequest,
  type ChangelogAppId,
  type RepoDescriptor,
  type SuiteLinkLanding,
  type SuitePrefsSnapshot,
} from '@midnite/studio-shared';

import { runtimeDataDirectory } from '../data-directory';
import { createGuardedFetch, type GuardedFetch } from '../net/guarded-fetch';
import { createSuitePrefsService, type SuitePrefsService } from '../suite-prefs';
import { fetchAppReleaseNotes } from './release-notes';
import { landingFromArgv } from './suite-link';
import { attachWindowChrome, toggleMaximize, type ChromeableWindow } from './suite-window';

/** The window an app's main hands over: chrome events plus the one setter the theme retint needs. */
export type SuiteMainWindow = Omit<ChromeableWindow, 'webContents'> & {
  setBackgroundColor(color: string): void;
  webContents: ChromeableWindow['webContents'] & {
    reload?: () => void;
    reloadIgnoringCache?: () => void;
  };
};

export type SuiteMainElectron = {
  ipcMain: {
    handle(channel: string, listener: (event: unknown, raw: unknown) => unknown): void;
    on(channel: string, listener: (event: unknown, raw: unknown) => void): void;
  };
};

export type SuiteMainOptions = SuiteMainElectron & {
  /** `<appData>/Midnite Runtime`, or `<override>/runtime` for a throwaway run — where `suite-prefs.json` lives. */
  runtimeDirectory: string;
  /** The app's one window, or null before it exists / after it closes. */
  getWindow: () => SuiteMainWindow | null;
  warn: (message: string) => void;
  /** `process.argv` of this launch: a `--midnite-link=` on it is where the host first lands. */
  argv?: readonly string[];
  /** Which suite app this is: names the changelog its drop-up reads (Phase 131 Theme E). */
  app: Exclude<ChangelogAppId, 'studio' | 'launcher'>;
  /** `app.getVersion()`: the section of the changelog the renderer is told about. */
  appVersion: string;
  /**
   * The guarded transport for the changelog read. Defaults to a fresh `createGuardedFetch()` — no settings
   * mirror, so the `launcher-updates` default (on) applies until suite apps get a Privacy page.
   */
  fetch?: GuardedFetch;
};

export type SuiteMain = {
  service: SuitePrefsService;
  /** Forward fullscreen/focus/maximize transitions of the window just created. */
  attachWindow(win: SuiteMainWindow): void;
  /**
   * A launcher link reached the running host (`second-instance`'s argv): pushed to the window, or kept
   * for the renderer's `take` when there is none yet. An argv with no valid link is ignored.
   */
  handleArgv(argv: readonly string[]): void;
  close(): void;
};

/**
 * What every suite app's main registers for the shell's two bridge slices (Phase 123 Theme H):
 * `suitePrefs` (get / set / changed over the shared file, watched so another app's write arrives) and
 * the `windowChrome` channels (maximise toggle, window-backing retint), plus the app's own release notes
 * (`suiteReleaseNotes`, Phase 131 Theme E). Studio's main wires the same
 * channels through its own `window-chrome.ts` / `suite-prefs-handlers.ts`; this is the runtime-only
 * form for apps that have no desktop package. Reads never throw into the renderer's boot.
 */
export function registerSuiteMain(options: SuiteMainOptions): SuiteMain {
  const { ipcMain, getWindow, warn } = options;
  const service = createSuitePrefsService({ directory: options.runtimeDirectory, warn });
  service.onChanged((snapshot: SuitePrefsSnapshot) => {
    const win = getWindow();
    if (win !== null && !win.isDestroyed()) win.webContents.send(EVENT_CHANNELS.suitePrefsChanged, snapshot);
  });
  service.watch();

  ipcMain.handle(CHANNELS.suitePrefsGet, async () => {
    try {
      return await service.get();
    } catch (err) {
      warn(`suite-prefs: read failed (${String(err)}); answering defaults`);
      return resolveSuitePrefs({});
    }
  });
  ipcMain.handle(CHANNELS.suitePrefsSet, async (_event, raw) => {
    const parsed = SuitePrefsSetRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false as const, error: `${CHANNELS.suitePrefsSet}: ${parsed.error.issues[0]?.message ?? 'invalid payload'}` };
    }
    return service.set(parsed.data);
  });

  // A landing the renderer has not taken yet: the cold start's argv, or a link that beat the window.
  let pending: SuiteLinkLanding | null = landingFromArgv(options.argv ?? []);
  // Once the renderer has asked, it is mounted and listening: a later link is pushed rather than parked.
  let rendererReady = false;
  ipcMain.handle(CHANNELS.suiteLinkTake, () => {
    rendererReady = true;
    const landing = pending;
    pending = null;
    return landing;
  });
  const handleArgv = (argv: readonly string[]): void => {
    const landing = landingFromArgv(argv);
    if (landing === null) return;
    const win = getWindow();
    if (rendererReady && win !== null && !win.isDestroyed()) win.webContents.send(EVENT_CHANNELS.suiteLinkOpen, landing);
    else pending = landing;
  };

  const guarded = options.fetch ?? createGuardedFetch();
  ipcMain.handle(CHANNELS.suiteReleaseNotes, async (_event, raw) => {
    const parsed = SuiteReleaseNotesRequest.safeParse(raw ?? {});
    if (!parsed.success) return { version: options.appVersion, notes: null, error: 'invalid request' };
    return fetchAppReleaseNotes({ app: options.app, version: options.appVersion, latest: parsed.data.latest, fetch: guarded });
  });

  ipcMain.handle(CHANNELS.suiteReposList, () => readRuntimeRepos(options.runtimeDirectory));

  ipcMain.on(CHANNELS.windowMaximizeToggle, () => {
    const win = getWindow();
    if (win !== null) toggleMaximize(win);
  });
  ipcMain.on(CHANNELS.windowReload, (_event, raw) => {
    const parsed = WindowReloadRequest.safeParse(raw);
    const win = getWindow();
    if (!parsed.success || win === null || win.isDestroyed()) return;
    if (parsed.data === true) win.webContents.reloadIgnoringCache?.();
    else win.webContents.reload?.();
  });
  ipcMain.on(CHANNELS.windowSetBackground, (_event, raw) => {
    const color = WindowSetBackgroundRequest.safeParse(raw);
    const win = getWindow();
    if (color.success && win !== null && !win.isDestroyed()) win.setBackgroundColor(color.data);
  });

  return {
    service,
    attachWindow: (win) => {
      // A new window is a new renderer: a link must wait for its `take` again.
      rendererReady = false;
      attachWindowChrome(win);
    },
    handleArgv,
    close: () => service.close(),
  };
}

/**
 * Where an app finds the shared suite-prefs file: the runtime's data directory, or `<override>/runtime`
 * for a throwaway run (the app's `MIDNITE_<APP>_USER_DATA`), so a proof never touches a real profile.
 */
export function suiteRuntimeDirectory(appData: string, userDataOverride?: string): string {
  if (userDataOverride !== undefined && userDataOverride !== '') return join(userDataOverride, 'runtime');
  return runtimeDataDirectory(appData);
}

async function readHeadRef(repoPath: string): Promise<string | null> {
  try {
    const head = (await readFile(join(repoPath, '.git', 'HEAD'), 'utf8')).trim();
    return head.startsWith('ref: refs/heads/') ? head.slice('ref: refs/heads/'.length) : null;
  } catch {
    return null;
  }
}

async function readRuntimeRepos(runtimeDirectory: string): Promise<RepoDescriptor[]> {
  try {
    const raw = JSON.parse(await readFile(join(runtimeDirectory, 'repos.json'), 'utf8')) as { paths?: unknown };
    if (!Array.isArray(raw.paths)) return [];
    const paths = raw.paths.filter((p): p is string => typeof p === 'string' && p.length > 0);
    return Promise.all(
      paths.map(async (path) => ({
        id: createHash('sha256').update(path).digest('hex').slice(0, 16),
        path,
        name: basename(path) || path,
        headRef: await readHeadRef(path),
        worktrees: [],
      })),
    );
  } catch {
    return [];
  }
}
