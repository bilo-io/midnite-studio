import { existsSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

import {
  APP_VERSION_ARG,
  HOME_DIR_ARG,
  HOSTNAME_ARG,
  webAppIdForRole,
  EVENT_CHANNELS,
  WINDOW_FRAMELESS_ARG,
  WINDOW_ROLE_ARG,
  type WindowDescriptor,
  type WindowRole,
} from '@midnite/studio-shared';
import { BrowserWindow, app, screen, type Display, type WebContents } from 'electron';

import { reparentBrowserTabs, reparentWebAppView } from './browser-port';
import { devToolsAllowed } from './devtools-policy';
import type { Logger } from './log';
import { attachWindowChrome, TRAFFIC_LIGHT_POSITION, windowFrameless } from './window-chrome';
import type { ReopenStore, WindowBounds, WindowsStore } from './windows-store';

/** Vite's dev server, matching `window.ts`'s own constant. */
const DEV_SERVER_URL = process.env['MSTUDIO_RENDERER_URL'] ?? 'http://localhost:5173';

/**
 * Default popout size, applied only when `windows-store.ts` has no saved
 * bounds for that role. `main` is never created through this table — the
 * boot sequence's own `createWindow()` (`window.ts`) keeps its existing
 * 1440×900.
 *
 * The page roles get main-window-ish sizes rather than the panels'
 * deliberately narrow ones: a detached page is a duplicate of a full view, so
 * it wants room to be *used*, not the 420-wide sliver that is the whole point
 * of pulling the Repos rail out.
 */
const DEFAULT_POPOUT_SIZE: Record<Exclude<WindowRole, 'main'>, { width: number; height: number }> = {
  terminal: { width: 1100, height: 640 },
  repos: { width: 420, height: 900 },
  fab: { width: 520, height: 820 },
  // The companion is a chat thread with a docked input bar — narrower than
  // Loops' console, and taller than it is wide for the same reason a chat
  // window always is.
  companion: { width: 460, height: 780 },
  browser: { width: 1280, height: 860 },
  // Third-party apps (Phase 83) — sized like the browser popout above, since
  // each renders a full third-party page rather than a narrow tool panel.
  'apps-spotify': { width: 1180, height: 800 },
  'apps-google-calendar': { width: 1180, height: 800 },
  'apps-youtube': { width: 1280, height: 860 },
  // A popped-out game (Phase 107 Theme B): 720p of stage plus the toolbar.
  game: { width: 1300, height: 820 },
  graph: { width: 1280, height: 860 },
  actions: { width: 1180, height: 800 },
  files: { width: 1180, height: 820 },
  database: { width: 1280, height: 820 },
  dashboard: { width: 1280, height: 900 },
  search: { width: 1180, height: 820 },
  tests: { width: 1180, height: 800 },
  tasks: { width: 1400, height: 900 },
  reviews: { width: 1280, height: 860 },
  history: { width: 1180, height: 800 },
  optimizer: { width: 1280, height: 860 },
  sessions: { width: 1180, height: 820 },
  chats: { width: 1180, height: 820 },
  councils: { width: 1180, height: 820 },
  workflows: { width: 1400, height: 900 },
  // The Prompt Lab (Phase 110 Theme D): split editor plus the context drawer.
  prompts: { width: 1400, height: 900 },
  media: { width: 1280, height: 860 },
  models: { width: 1080, height: 800 },
  agents: { width: 1100, height: 800 },
  notes: { width: 980, height: 760 },
  vault: { width: 1100, height: 800 },
  // Guardian: a findings list beside its detail pane.
  vanguard: { width: 1180, height: 820 },
};

/**
 * Popouts take a much smaller floor than the main window's 900×560 — a
 * 420-wide Repos rail is the point of detaching it.
 */
const POPOUT_MIN_SIZE = { minWidth: 360, minHeight: 320 };

const INITIAL_BACKGROUND = '#09090b';

/**
 * `repoId` starts `null` and is filled in the moment the window's own
 * renderer reports one over `CHANNELS.windowReportRepo` (Phase 84 Theme D) —
 * on mount and again on every `selectedRepoId` change. Until the first
 * report lands (or for a window that never selects a repo, like a panel
 * popout with none open) it stays `null`, which `listWindows()` returns
 * honestly rather than guessing.
 */
type Entry = { win: BrowserWindow; role: WindowRole; repoId: string | null };

const windows = new Map<number, Entry>();

let windowsStore: WindowsStore | null = null;
let boundsCache: Partial<Record<WindowRole, WindowBounds>> = {};
// Serializes `windows.json` writes: `closeAllPopouts()` (fired on main-window
// close) can close several popouts back-to-back, and unserialized writes of
// different-sized `boundsCache` snapshots can resolve out of order, silently
// dropping whichever geometry was captured first.
let writeChain: Promise<void> = Promise.resolve();

/**
 * Wire the persistence layer in, with whatever it already had on disk.
 * Called once at boot, before the first `createRoleWindow` — see
 * `main/index.ts`.
 */
export function configureWindowsStore(
  store: WindowsStore,
  initial: Partial<Record<WindowRole, WindowBounds>>,
): void {
  windowsStore = store;
  boundsCache = initial;
}

/**
 * Roles that come back on the next launch if they were open when the app last
 * ran. Narrow on purpose: a panel popout re-docks when the app quits, and a
 * page popout reopening unasked is a choice made per page, not a default.
 */
export const REOPEN_ON_LAUNCH: ReadonlySet<WindowRole> = new Set<WindowRole>(['notes']);

let reopenStore: ReopenStore | null = null;
let reopenRoles = new Set<WindowRole>();
let reopenReady: Promise<void> = Promise.resolve();
/**
 * True from the moment the app begins quitting (or the main window closes and
 * takes its popouts with it) until a main window exists again. A popout closed
 * in that state was not dismissed by the user, so it must stay in the reopen
 * set.
 */
let shuttingDown = false;

/** Called from `before-quit` — popouts closed from here on are shutdown, not dismissal. */
export function beginShutdown(): void {
  shuttingDown = true;
}

/** Wire in the reopen list. Pair with `restoreReopenedPopouts` once a main window exists. */
export function configureReopenStore(store: ReopenStore): void {
  reopenStore = store;
  reopenReady = store.load().then((roles) => {
    reopenRoles = new Set(roles.filter((role) => REOPEN_ON_LAUNCH.has(role)));
  });
}

function persistReopen(): void {
  const store = reopenStore;
  if (!store) return;
  const snapshot = [...reopenRoles];
  writeChain = writeChain.then(() => store.save(snapshot));
}

/** Recreate every popout that was open at the last shutdown. */
export async function restoreReopenedPopouts(log: Logger): Promise<void> {
  await reopenReady;
  for (const role of [...reopenRoles]) {
    if (role !== 'main') createRoleWindow(role, log);
  }
}

/**
 * G.4: a saved rect whose origin falls outside every display's work area is
 * unreachable — the failure mode is a window positioned at `x: 3000` on a
 * single 1440-wide display after the second monitor it lived on was
 * unplugged, invisible with no way to drag it back. Origin-only, not full
 * containment: a window straddling a display edge is still fine.
 */
export function boundsWithinAnyDisplay(bounds: WindowBounds, displays: readonly Display[]): boolean {
  return displays.some(({ workArea }) => {
    return (
      bounds.x >= workArea.x &&
      bounds.y >= workArea.y &&
      bounds.x < workArea.x + workArea.width &&
      bounds.y < workArea.y + workArea.height
    );
  });
}

function loadStoredBounds(role: Exclude<WindowRole, 'main'>): WindowBounds | undefined {
  const bounds = boundsCache[role];
  if (!bounds) return undefined;
  if (!boundsWithinAnyDisplay(bounds, screen.getAllDisplays())) return undefined;
  return bounds;
}

/** Captures geometry on close and persists it — read back by the next `createRoleWindow`. */
function saveBoundsOnClose(win: BrowserWindow, role: Exclude<WindowRole, 'main'>): void {
  win.on('close', () => {
    const [x, y] = win.getPosition();
    const [width, height] = win.getSize();
    boundsCache = { ...boundsCache, [role]: { x, y, width, height } };
    const snapshot = boundsCache;
    const store = windowsStore;
    if (store) writeChain = writeChain.then(() => store.save(snapshot));
  });
}

function emitWindowsChanged(): void {
  const descriptors = listWindows();
  for (const { win } of windows.values()) {
    if (!win.isDestroyed()) {
      win.webContents.send(EVENT_CHANNELS.windowsChanged, { windows: descriptors });
    }
  }
}

/** Every open window, main included, for the renderer's popout-aware chrome. */
export function listWindows(): WindowDescriptor[] {
  return [...windows.values()].map(({ win, role, repoId }) => ({ id: win.id, role, repoId }));
}

/**
 * Maps OS renderer PIDs of open windows to human-readable window descriptions
 * (Phase 85 Theme E).
 */
export function getWindowOwners(): Map<number, string> {
  const result = new Map<number, string>();
  for (const { win, role } of windows.values()) {
    if (!win.isDestroyed()) {
      try {
        const pid = win.webContents.getOSProcessId();
        if (pid > 0) {
          result.set(pid, role === 'main' ? 'Main window' : `Window: ${role}`);
        }
      } catch {
        // webContents destroyed
      }
    }
  }
  return result;
}

/**
 * Record which repo a window's own renderer says it is showing (Theme D.1) —
 * called from the `windowReportRepo` IPC handler on every report, resolved by
 * `resolveWindow(event.sender)` the same way `windowRelay` is. A no-op for a
 * window this map does not know about (closed mid-flight).
 */
export function setWindowRepo(windowId: number, repoId: string | null): void {
  const entry = windows.get(windowId);
  if (!entry) return;
  entry.repoId = repoId;
  emitWindowsChanged();
}

export function windowForRole(role: WindowRole): BrowserWindow | null {
  for (const { win, role: r } of windows.values()) {
    if (r === role && !win.isDestroyed()) return win;
  }
  return null;
}

export function resolveRole(win: BrowserWindow): WindowRole {
  return windows.get(win.id)?.role ?? 'main';
}

/**
 * Resolve the window that sent an IPC call, for the handful of handlers where
 * two windows can legitimately ask for different answers (pty subscription,
 * browser tab ownership, watch reconciliation, the native menu). Every other
 * handler keeps asking for "the main window" by name — see `main/index.ts`'s
 * `getMainWindow`.
 */
export function resolveWindow(sender: WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender);
}

/** Registers the *main* window too, so `resolveRole`/`listWindows` see it. */
export function registerMainWindow(win: BrowserWindow): void {
  shuttingDown = false;
  windows.set(win.id, { win, role: 'main', repoId: null });
  win.once('closed', () => {
    windows.delete(win.id);
  });
  emitWindowsChanged();
}

/**
 * G.5: why a popout's `close` line names the reason it does. Set just before
 * calling `win.close()` from a path that knows something the plain `closed`
 * listener doesn't — a crash, or the explicit re-dock button — and read
 * (then cleared) by that listener. Absent means the ordinary case: the user's
 * own traffic light.
 */
const pendingCloseReason = new Map<number, 'redock' | 'crashed'>();

/** The explicit re-dock path (`windowDock`) — distinguishes its close line from a bare user close. */
export function closePopoutForRedock(win: BrowserWindow): void {
  pendingCloseReason.set(win.id, 'redock');
  win.close();
}

/**
 * A crashed or killed popout renderer closes and re-docks (A.6's rule),
 * pulled forward from Theme G.3 rather than left as a blank frozen window
 * until that theme lands. Mirrors `main/index.ts`'s own `bindRenderProcessGone`
 * for the main window, but a popout heals by closing rather than reloading —
 * a dead popout with no visible content to reload is just a dead window.
 */
export function bindPopoutRenderProcessGone(win: BrowserWindow, log: Logger): void {
  // `log.error`, not the bare call, since Phase 65 Theme D. The message string
  // was already good; what changes is the level, and with it whether the line
  // survives past the stderr a packaged app discards.
  win.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    log.error(
      `[window] render-process-gone role=${resolveRole(win)} reason=${details.reason} exit=${details.exitCode}`,
    );
    pendingCloseReason.set(win.id, 'crashed');
    if (!win.isDestroyed()) win.close();
  });
  /*
    Not a crash — the popout is alive and has stopped answering. Bound here
    because until Phase 65 `unresponsive` was wired ONLY for embedded browser
    tabs (the browser feature's `browser-service.ts`), so a hung Studio window — the failure a user is
    most likely to actually report — left no record at all. Recorded and not
    acted on: Electron recovers from most of these on its own, and killing a
    window that was merely busy would be a worse bug than the one being logged.
  */
  win.webContents.on('unresponsive', () => {
    log.error(`[window] unresponsive role=${resolveRole(win)}`);
  });
  win.webContents.on('responsive', () => {
    log.info(`[window] responsive again role=${resolveRole(win)}`);
  });
}

function rendererEntry(): string {
  const packaged = join(process.resourcesPath, 'renderer', 'index.html');
  if (app.isPackaged || existsSync(packaged)) return packaged;
  return join(__dirname, '..', '..', '..', 'app', 'dist', 'index.html');
}

async function loadPopoutRenderer(win: BrowserWindow): Promise<void> {
  if (!app.isPackaged && process.env['MSTUDIO_USE_BUILT_RENDERER'] !== '1') {
    await win.loadURL(DEV_SERVER_URL);
    return;
  }
  await win.loadFile(rendererEntry());
}

/**
 * Create (or focus, if one already exists) the popout for `role`.
 *
 * Options mirror the main window's own, verbatim — `show`, `backgroundColor`,
 * the darwin-only frameless spread, and `webPreferences` — so a popout is
 * never a weaker-privileged sibling of the window it detached from. Only
 * size differs per role, and only when no saved bounds exist for it.
 */
export function createRoleWindow(role: Exclude<WindowRole, 'main'>, log: Logger): BrowserWindow {
  const existing = windowForRole(role);
  if (existing) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return existing;
  }

  const frameless = windowFrameless();
  const saved = loadStoredBounds(role);
  const size = saved ?? DEFAULT_POPOUT_SIZE[role];

  const win = new BrowserWindow({
    ...size,
    ...POPOUT_MIN_SIZE,
    show: false,
    backgroundColor: INITIAL_BACKGROUND,
    ...(frameless
      ? { titleBarStyle: 'hidden' as const, trafficLightPosition: TRAFFIC_LIGHT_POSITION }
      : {}),
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Phase 91 Theme D: closes `webContents.openDevTools()` from anywhere, not just the menu.
      devTools: devToolsAllowed(app.isPackaged),
      additionalArguments: [
        `${WINDOW_FRAMELESS_ARG}${frameless ? '1' : '0'}`,
        `${APP_VERSION_ARG}${app.getVersion()}`,
        `${WINDOW_ROLE_ARG}${role}`,
        `${HOME_DIR_ARG}${homedir()}`,
        `${HOSTNAME_ARG}${hostname()}`,
      ],
    },
  });

  windows.set(win.id, { win, role, repoId: null });
  if (REOPEN_ON_LAUNCH.has(role) && !reopenRoles.has(role)) {
    reopenRoles.add(role);
    persistReopen();
  }
  attachWindowChrome(win);
  bindPopoutRenderProcessGone(win, log);
  saveBoundsOnClose(win, role);

  win.once('ready-to-show', () => win.show());

  // A.6: a popout closed by its own traffic light re-docks — the same
  // outcome as pressing the re-dock button, not a way to lose the panel. For
  // the browser that means moving its WebContentsViews back to main BEFORE
  // the window (and every child view attached to it) is torn down.
  if (role === 'browser') {
    win.on('close', () => {
      const main = windowForRole('main');
      if (main && !main.isDestroyed()) reparentBrowserTabs(main);
    });
  }

  // Phase 83 Theme D: the identical rule, per app. Hidden on re-dock (not
  // shown) for the same reason `window-handlers.ts`'s explicit dock IPC
  // hides it — the main window's flyout may already have a different app
  // active, and a popout closing on its own traffic light must not steal it.
  const closingAppId = webAppIdForRole(role);
  if (closingAppId) {
    win.on('close', () => {
      const main = windowForRole('main');
      if (main && !main.isDestroyed()) reparentWebAppView(closingAppId, main, { visible: false });
    });
  }

  win.on('closed', () => {
    windows.delete(win.id);
    if (REOPEN_ON_LAUNCH.has(role) && !shuttingDown && reopenRoles.delete(role)) persistReopen();
    const reason = pendingCloseReason.get(win.id) ?? 'closed';
    pendingCloseReason.delete(win.id);
    log(`[window] close role=${role} id=${win.id} reason=${reason}`);
    emitWindowsChanged();
  });

  void loadPopoutRenderer(win);
  log(`[window] open role=${role} id=${win.id}`);
  emitWindowsChanged();
  return win;
}

/** Every registered popout, main window excluded — for closing on main-window close. */
export function closeAllPopouts(): void {
  shuttingDown = true;
  for (const { win, role } of [...windows.values()]) {
    if (role !== 'main' && !win.isDestroyed()) win.close();
  }
}

/**
 * Send `payload` on `channel` to EVERY open window, main included.
 *
 * Theme I's seam. Until it, `watch-service.ts` captured one `BrowserWindow` at
 * watcher-start time — always main — and every other window learned about a
 * file change only because main's renderer rebroadcast it over the Theme E
 * relay. That worked while popouts were panels; it stopped being enough once a
 * PAGE can be detached, because a detached Graph or Changes window is a full
 * data-driven view whose freshness now depends on a renderer in a different
 * window staying mounted and awake to forward for it.
 *
 * Fan-out lives here rather than in `watch-service` because this module is the
 * one that knows what windows exist — and it is fan-out, not a second watcher:
 * `watchers` stays keyed by repoId, so a repo open in three windows is still
 * watched exactly once. N windows cost N `webContents.send` calls, not N
 * recursive fs trees.
 */
export function broadcastToAllWindows(channel: string, payload: unknown): void {
  for (const { win } of windows.values()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

/**
 * Send `payload` on `channel` only to windows currently showing `repoId` —
 * `broadcastToAllWindows`'s narrower sibling (Phase 84 Theme D.2), for a
 * later phase's per-repo scoping to build on (the watcher fan-out, an
 * explicit post-fetch `refs` broadcast, a forge-poll ping). **Not yet wired
 * into any of those call sites** — this phase only makes `repoId` honest
 * (D.1); actually narrowing what main sends is deliberately left to the
 * phase that adds the timers doing the sending.
 *
 * Fail-OPEN, never fail-silent: a window whose `repoId` is still `null` —
 * not yet reported, or a panel popout that never selects one — receives
 * every call regardless of the `repoId` argument, so an unreported window is
 * never silently starved of an update it would otherwise have gotten from
 * `broadcastToAllWindows`.
 */
export function broadcastToWindowsOnRepo(repoId: string, channel: string, payload: unknown): void {
  for (const { win, repoId: windowRepoId } of windows.values()) {
    if (win.isDestroyed()) continue;
    if (windowRepoId !== null && windowRepoId !== repoId) continue;
    win.webContents.send(channel, payload);
  }
}

/**
 * Theme E's cross-window relay: rebroadcast `message` to every window except
 * `originId` (the sender). Fire-and-forget, mirroring `emitWindowsChanged` —
 * the sender already applied its own change locally before asking for this.
 */
export function relayToOtherWindows(originId: number, message: unknown): void {
  for (const { win } of windows.values()) {
    if (win.id === originId || win.isDestroyed()) continue;
    win.webContents.send(EVENT_CHANNELS.windowRelayed, message);
  }
}
