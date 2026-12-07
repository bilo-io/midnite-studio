import { net, session, WebContentsView, type BrowserWindow } from 'electron';

import type {
  GameElectron,
  GamePageContents,
  GamePopoutWindow,
  GameSession,
  GameView,
  GameViewOptions,
  GameWindow,
} from '@midnite/studio-feature-media-game/main';

/**
 * The Electron pieces GameDev hands the games feature's runner: a game's sandboxed `WebContentsView` and its
 * own session, the download refusal and `net.fetch` for the `mstudio-game:` protocol. The feature declares
 * narrow structural ports for all of them (it may not import `electron`); Electron's real classes are wider
 * and overloaded, so they are cast once, here — as Studio's `games/game-electron.ts` does.
 */
export function createGameDevGameElectron(): GameElectron {
  const electron: GameElectron extends infer E ? { [K in keyof E]: unknown } : never = {
    sessionFromPartition: (partition: string) => session.fromPartition(partition) as unknown as GameSession,
    createView: (options: GameViewOptions) => new WebContentsView(options as ConstructorParameters<typeof WebContentsView>[0]),
    // A game never downloads: refuse it (Studio also names the file in a toast; GameDev has no toast host yet).
    cancelDownload: (item: { cancel: () => void }) => item.cancel(),
    fetchFile: (url: string, init: RequestInit) => net.fetch(url, init),
  };
  return electron as unknown as GameElectron;
}

/**
 * A run's page: the view `createView` made is a real `WebContentsView`, so its `webContents` is Electron's —
 * `capturePage`, `sendInputEvent`, `executeJavaScript`, `focus` — narrowed to the loop's port.
 */
export const gamePageContents = (view: GameView): GamePageContents | null => {
  const wc = (view as unknown as WebContentsView).webContents;
  return wc.isDestroyed() ? null : (wc as unknown as GamePageContents);
};

/** The window, as the runner's window port. */
export const asGameWindow = (getWindow: () => BrowserWindow | null): (() => GameWindow | null) =>
  getWindow as unknown as () => GameWindow | null;

/** A popout window, as the popout's window port. */
export const asPopoutWindow = (open: () => BrowserWindow): (() => GamePopoutWindow) => open as unknown as () => GamePopoutWindow;
