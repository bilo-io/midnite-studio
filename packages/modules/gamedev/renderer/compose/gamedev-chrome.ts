import { createFrameChrome } from '@midnite/studio-frame';

const kit = createFrameChrome();

/** The frame chrome GameDev installs once, at the root (see `FrameChromeProvider`). */
export const GAMEDEV_CHROME = kit.chrome;

/** Mounts the confirm dialog `GAMEDEV_CHROME.useDialogs().confirm` parks. */
export const GameDevDialogHost = kit.DialogHost;

export const dialogStore = kit.dialogStore;
