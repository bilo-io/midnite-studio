import { join } from 'node:path';

import { app, BrowserWindow, ipcMain, shell, clipboard, Menu, type MenuItemConstructorOptions } from 'electron';

import { guardAppWindow, createFileSink, installCrashLogging, connectRuntimeVault, vaultHostSocketPath, type LogSink } from '@midnite/studio-runtime';

import { createContainerExec, createForgejoHost, sharedMirrorFiles, type ForgejoHost } from '@midnite/studio-feature-forge-host/main';

import { configureGitForgeAccounts, registerGitHost, reloadAccountsOnForgeStart, type GitMirrorHost } from './host';
import { GIT_NAME, SMOKE_READY_LINE, USER_DATA_ENV, gitUserData, gitVaultDirectory, isSmoke } from './identity';
import { gitPairing } from './pairing';
import { registerReport, reportMenuTemplate } from './report';
import { bindMetricsToWindow, registerSuiteMain, suiteRuntimeDirectory, suiteWindowOptions, type SuiteMain } from '@midnite/studio-runtime';
import { registerSuiteMonitor, type MetricsService } from '@midnite/studio-feature-monitor/main';

/**
 * Midnite Git's main process (Phase 119 Theme C) — the entry the bundle's `package.json` names (`main.cjs`).
 * One window over forge-host's dashboard and mirror picker, mounted through `registerGitHost`. Its
 * `mirrors.json` is the machine's shared one (`Midnite Runtime/git/`, Studio's too); a minute after launch
 * it polls for the mirror lease and runs the scheduler only while it holds it, and on quit it stops,
 * aborting a run in flight, and lets the lease go.
 */
const smoke = isSmoke(process.env);
let win: BrowserWindow | null = null;
/** The shell's two bridge halves (suite prefs, window chrome), registered once the app is ready. */
let suite: SuiteMain | null = null;
/** Monitor's sampler (the status bar's segment), paused while the window is not in view. */
let metrics: MetricsService | null = null;
let crashLog: LogSink | null = null;
/** forge-host's mirror scheduler over the shared `mirrors.json`, behind the lease Studio also takes. */
let mirrors: GitMirrorHost | null = null;

/** The local forge (Phase 119 Theme B): launched per its start mode, stopped (or released) before quit. */
let forge: ForgejoHost | null = null;
/** Set once the forge has been let go, so the second `before-quit` passes straight through. */
let forgeReleased = false;
/** Quit waits this long for the forge and its runner to stop, then lets go. */
const FORGE_QUIT_BUDGET_MS = 15_000;
/** A container boot stays off the startup path. */
const FORGE_LAUNCH_DELAY_MS = 10_000;

/** Let the window and the first status read settle before the first mirror run starts cloning. */
const MIRROR_START_DELAY_MS = 60_000;

app.setName(GIT_NAME);
// A smoke run is a proof, not a session: keep it out of the Dock and off the screen.
if (smoke) app.dock?.hide();
app.setPath('userData', gitUserData(app.getPath('appData'), process.env[USER_DATA_ENV]));

// A smoke run is one-shot and must not collide with a real Midnite Git's lock.
if (!smoke && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    // A launcher link (`--midnite-link=…`) tells the running host which module and view to land on.
    suite?.handleArgv(argv);
    if (win === null) {
      // Window closed but the app still running (macOS): a link brings it back, as the Dock icon does.
      if (suite !== null) openWindow();
      return;
    }
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  void app.whenReady().then(() => {
    suite = registerSuiteMain({
      ipcMain,
      app: 'git',
      appVersion: app.getVersion(),
      runtimeDirectory: suiteRuntimeDirectory(app.getPath('appData'), process.env[USER_DATA_ENV]),
      getWindow: () => win,
      argv: process.argv,
      warn: (message) => process.stderr.write(`${message}\n`),
    });
    // The prefs file watcher is a live handle: let go of it with the app.
    app.on('will-quit', () => suite?.close());
    // The status bar's monitor segment (Phase 123 Theme H): the sampler, system health and token spend.
    registerSuiteMonitor({
      ipcMain,
      trashItem: (path) => shell.trashItem(path),
      send: (channel, payload) => {
        if (win !== null && !win.isDestroyed()) win.webContents.send(channel, payload);
      },
      homeDir: app.getPath('home'),
      warn: (message) => process.stderr.write(`${message}\n`),
      openExternal: (url) => shell.openExternal(url),
      onMetricsService: (service) => {
        metrics = service;
      },
    });
    // The runtime's crash-log sink (NDJSON, rotated, redacted) — what Report an Issue reads.
    crashLog = createFileSink({ dir: app.getPath('userData'), name: 'git.log', homeDir: app.getPath('home') });
    installCrashLogging((level, message) => crashLog?.write(level, message));
    crashLog.write('info', `${GIT_NAME} ${app.getVersion()} started`);
    const sendToWindow = (channel: string, payload: unknown): void => {
      if (win !== null && !win.isDestroyed()) win.webContents.send(channel, payload);
    };
    registerReport(
      { ipcMain, trashItem: (path) => shell.trashItem(path), send: sendToWindow },
      {
        sink: () => crashLog,
        homeDir: () => app.getPath('home'),
        bootLine: () => `${GIT_NAME} ${app.getVersion()}`,
        openExternal: (url) => shell.openExternal(url),
        writeClipboard: (text) => clipboard.writeText(text),
        revealPath: (path) => shell.showItemInFolder(path),
      },
    );
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(
        reportMenuTemplate((channel, payload) => {
          const target = BrowserWindow.getFocusedWindow() ?? win;
          if (target !== null && !target.isDestroyed()) target.webContents.send(channel, payload);
        }) as MenuItemConstructorOptions[],
      ),
    );
    // The forge's keys and admin token live in Studio's vault, reached through its host under the user's grants;
    // with no Studio running the forge reports the vault as unavailable and does not start. A smoke run never
    // composes it.
    // The one `mirrors.json` Studio also reads (and schedules from while it holds the mirror lease).
    const runtimeDirectory = suiteRuntimeDirectory(app.getPath('appData'), process.env[USER_DATA_ENV]);
    if (!smoke) {
      const vault = connectRuntimeVault({
        socketPath: vaultHostSocketPath(gitVaultDirectory(app.getPath('appData'), process.env[USER_DATA_ENV])),
        appId: 'git',
        identity: gitPairing(app.getPath('userData'), smoke),
      });
      app.on('will-quit', () => vault.close());
      // The forge feature's accounts (Theme C): what the vault grants this app, the local forge's admin token first.
      configureGitForgeAccounts(vault, app.getPath('userData'));
      forge = createForgejoHost({
        exec: createContainerExec(),
        vault,
        configFile: sharedMirrorFiles(runtimeDirectory).configFile,
        home: app.getPath('home'),
        log: (line) => crashLog?.write('info', line),
      });
      const forgeHost = forge;
      const stopReload = reloadAccountsOnForgeStart(
        () => forgeHost.lifecycle.url(),
        () => configureGitForgeAccounts(vault, app.getPath('userData')),
      );
      app.on('will-quit', stopReload);
      const forgeLaunch = setTimeout(() => void forge?.lifecycle.launch(), FORGE_LAUNCH_DELAY_MS);
      forgeLaunch.unref();
      app.on('will-quit', () => clearTimeout(forgeLaunch));
    }
    mirrors = registerGitHost({
      ipcMain,
      trashItem: (path) => shell.trashItem(path),
      send: sendToWindow,
      userData: app.getPath('userData'),
      home: app.getPath('home'),
      runtimeDirectory,
      warn: (message) => crashLog?.write('warn', `[mirror] ${message}`),
    }, forge ?? undefined);
    // A smoke run proves the window loads; it never clones.
    if (!smoke) {
      const mirrorStart = setTimeout(() => void mirrors?.start(), MIRROR_START_DELAY_MS);
      mirrorStart.unref();
      app.on('will-quit', () => {
        clearTimeout(mirrorStart);
        mirrors?.stop();
      });
    }
    openWindow();
  });

  // Quit waits (within a budget) for the forge to stop or be released: `before-quit` is synchronous, so the first
  // one is cancelled, the forge let go, and the quit issued again.
  app.on('before-quit', (event) => {
    if (forge === null || forgeReleased) return;
    event.preventDefault();
    const host = forge;
    const budget = setTimeout(finish, FORGE_QUIT_BUDGET_MS);
    function finish(): void {
      if (forgeReleased) return;
      clearTimeout(budget);
      forgeReleased = true;
      app.quit();
    }
    void host.quit().finally(finish);
  });

  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => {
    if (win === null) openWindow();
  });
}

function openWindow(): void {
  // Frameless where the platform allows (Phase 123 Theme A): the shell's title bar is the drag region.
  const { additionalArguments, ...frame } = suiteWindowOptions(process.platform, app.getVersion());
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 800,
    minHeight: 560,
    title: GIT_NAME,
    show: false,
    ...frame,
    webPreferences: {
      additionalArguments,
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  suite?.attachWindow(win);
  if (metrics !== null) bindMetricsToWindow(win, metrics);
  // A link never loads into this window (it carries the bridge): http(s) goes to the system browser.
  guardAppWindow(win.webContents, { openExternal: (url) => shell.openExternal(url) });
  win.on('closed', () => {
    win = null;
  });
  win.once('ready-to-show', () => {
    if (win === null || smoke) return;
    win.show();
  });
  if (smoke) {
    win.webContents.once('did-finish-load', () => {
      // eslint-disable-next-line no-console
      console.log(SMOKE_READY_LINE);
      app.quit();
    });
  }
  void win.loadFile(join(__dirname, 'index.html'));
}
