import { join } from 'node:path';

import { app, BrowserWindow, dialog, ipcMain, shell, clipboard, Menu, type MenuItemConstructorOptions } from 'electron';

import { guardAppWindow, createFileSink, installCrashLogging, type LogSink } from '@midnite/studio-runtime';

import { registerScienceHost } from './host';
import { SCIENCE_NAME, SMOKE_READY_LINE, USER_DATA_ENV, isSmoke, scienceUserData } from './identity';
import { registerReport, reportMenuTemplate } from './report';
import { bindMetricsToWindow, registerSuiteMain, suiteRuntimeDirectory, suiteWindowOptions, type SuiteMain } from '@midnite/studio-runtime';
import { registerSuiteMonitor, type MetricsService } from '@midnite/studio-feature-monitor/main';

/**
 * Midnite Science's main process — the entry the bundle's `package.json` names (`main.cjs`), run by
 * the launcher's stub as `Resources/app`. One window over the Science module (Phase 126),
 * mounted through `registerScienceHost`. Notebooks live under userData (`Midnite Runtime/apps/science/notebooks/`);
 * Science reads no secret and touches no network.
 */
const smoke = isSmoke(process.env);
let win: BrowserWindow | null = null;
/** The shell's two bridge halves (suite prefs, window chrome), registered once the app is ready. */
let suite: SuiteMain | null = null;
/** Monitor's sampler (the status bar's segment), paused while the window is not in view. */
let metrics: MetricsService | null = null;
let crashLog: LogSink | null = null;

app.setName(SCIENCE_NAME);
// A smoke run is a proof, not a session: keep it out of the Dock and off the screen.
if (smoke) app.dock?.hide();
app.setPath('userData', scienceUserData(app.getPath('appData'), process.env[USER_DATA_ENV]));

// A smoke run is one-shot and must not collide with a real Science's lock.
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
      app: 'science',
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
    crashLog = createFileSink({ dir: app.getPath('userData'), name: 'science.log', homeDir: app.getPath('home') });
    installCrashLogging((level, message) => crashLog?.write(level, message));
    crashLog.write('info', `${SCIENCE_NAME} ${app.getVersion()} started`);
    const sendToWindow = (channel: string, payload: unknown): void => {
      if (win !== null && !win.isDestroyed()) win.webContents.send(channel, payload);
    };
    registerReport(
      { ipcMain, trashItem: (path) => shell.trashItem(path), send: sendToWindow },
      {
        sink: () => crashLog,
        homeDir: () => app.getPath('home'),
        bootLine: () => `${SCIENCE_NAME} ${app.getVersion()}`,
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
    registerScienceHost({
      ipcMain,
      trashItem: (path) => shell.trashItem(path),
      send: sendToWindow,
      userData: app.getPath('userData'),
      showOpenDialog: (opts) => (win !== null ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts)),
      showSaveDialog: (opts) => (win !== null ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts)),
    });
    openWindow();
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
    title: SCIENCE_NAME,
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
