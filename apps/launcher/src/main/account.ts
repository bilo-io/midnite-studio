import { app, ipcMain, safeStorage, shell, type BrowserWindow } from 'electron';
import { createAccountService } from '@midnite/studio-runtime/account/account-service';
import { ACCOUNT_CHANNELS, AccountRequestSchema, type AccountGetResponse, type AccountOpFailure } from '@midnite/studio-shared/account';
import { resolveLauncherServerOrigin } from '@midnite/studio-shared/server-origin';

import { createLauncherAccountStore } from './account-store';

/**
 * Midnyte Account in the launcher (Phase 156 Theme C): the same `account:*`
 * channels and `account` bridge shape as Studio, over the same account service
 * (bundled by path — the launcher shares no runtime process with Studio). Sign-in
 * is user-triggered only, so its requests need no privacy switch; nothing at
 * boot calls the server.
 */
export function registerAccountIpc(getWindow: () => BrowserWindow | null): void {
  const service = createAccountService({
    client: 'launcher',
    origin: resolveLauncherServerOrigin(process.env.MIDNITE_SERVER_ORIGIN),
    openExternal: (url) => shell.openExternal(url),
    fetch: (url, init) => globalThis.fetch(url, init),
    store: createLauncherAccountStore(app.getPath('userData'), safeStorage),
    onChanged: (account) => getWindow()?.webContents.send(ACCOUNT_CHANNELS.changed, account),
  });

  const invalid = (channel: string): AccountOpFailure => ({ ok: false, kind: 'error', message: `${channel}: unexpected payload` });
  const guarded = <R>(channel: string, run: () => Promise<R>) =>
    ipcMain.handle(channel, async (_event, raw: unknown) => (AccountRequestSchema.safeParse(raw).success ? run() : invalid(channel)));

  guarded(ACCOUNT_CHANNELS.get, async (): Promise<AccountGetResponse> => ({ ok: true, value: await service.current() }));
  guarded(ACCOUNT_CHANNELS.signIn, () => service.signIn());
  guarded(ACCOUNT_CHANNELS.signUp, () => service.signUp());
  guarded(ACCOUNT_CHANNELS.signOut, () => service.signOut());
}
