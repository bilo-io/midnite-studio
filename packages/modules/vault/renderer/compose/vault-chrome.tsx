import { PiVaultFill } from 'react-icons/pi';

import { createFrameChrome } from '@midnite/studio-frame';

/** This app has no pop-out windows, so the header's mark is the plain vault glyph rather than nothing. */
function VaultMark() {
  return (
    <span aria-hidden data-testid="vault-mark" className="flex h-6 w-6 shrink-0 items-center justify-center">
      <PiVaultFill className="h-3.5 w-3.5 text-muted-foreground" />
    </span>
  );
}

const kit = createFrameChrome({ PageDetachMark: VaultMark });

/** The frame chrome Vault installs once, at the root (see `FrameChromeProvider`). */
export const VAULT_CHROME = kit.chrome;

/** Mounts the confirm dialog `VAULT_CHROME.useDialogs().confirm` parks. */
export const VaultDialogHost = kit.DialogHost;

export const dialogStore = kit.dialogStore;
