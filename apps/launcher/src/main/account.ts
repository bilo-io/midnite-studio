import { app, ipcMain, safeStorage, shell, type BrowserWindow } from 'electron';
import { tmpdir } from 'node:os';

import { createAccountService, writeHandoffVerifier } from '@midnite/studio-runtime/account/account-service';
import {
  ACCOUNT_CHANNELS,
  AccountRequestSchema,
  type AccountGetResponse,
  type AccountOpFailure,
  type AccountSignInResponse,
} from '@midnite/studio-shared/account';
import { resolveLauncherServerOrigin } from '@midnite/studio-shared/server-origin';

import { LAUNCHER_CHANNELS, type LauncherResult } from '../common/bridge';
import { createLauncherAccountOps, type LauncherAccountOps } from './account-ops';
import { createLauncherAccountStore } from './account-store';

/**
 * Midnyte Account in the launcher (Phase 156 Theme C): the same `account:*`
 * channels and `account` bridge shape as Studio, over the same account service
 * (bundled by path — the launcher shares no runtime process with Studio). Sign-in
 * is user-triggered only, so its requests need no privacy switch; nothing at
 * boot calls the server. Theme D adds the plan badge, "Manage account" and the Studio handoff
 * (`account-ops.ts`), returned so the app-open handler can ask for the handoff link.
 */
export function registerAccountIpc(getWindow: () => BrowserWindow | null): Pick<LauncherAccountOps, 'studioHandoffLink'> {
  const origin = resolveLauncherServerOrigin(process.env.MIDNITE_SERVER_ORIGIN);
  const service = createAccountService({
    client: 'launcher',
    origin,
    openExternal: (url) => shell.openExternal(url),
    fetch: (url, init) => globalThis.fetch(url, init),
    store: createLauncherAccountStore(app.getPath('userData'), safeStorage),
    onChanged: (account) => getWindow()?.webContents.send(ACCOUNT_CHANNELS.changed, account),
  });

  const invalid = (channel: string): AccountOpFailure => ({ ok: false, kind: 'error', message: `${channel}: unexpected payload` });
  const guarded = <R>(channel: string, run: () => Promise<R>) =>
    ipcMain.handle(channel, async (_event, raw: unknown) => (AccountRequestSchema.safeParse(raw).success ? run() : invalid(channel)));

  const ops = createLauncherAccountOps({
    service,
    origin,
    fetch: (url, init) => globalThis.fetch(url, init),
    writeVerifier: (code, verifier) => writeHandoffVerifier(tmpdir(), code, verifier),
    // No log seam in the launcher's main: a skipped handoff is silent (Studio can still sign in itself).
  });
  const marking = async (run: () => Promise<AccountSignInResponse>) => {
    const result = await run();
    if (result.ok) ops.signedIn();
    return result;
  };

  guarded(ACCOUNT_CHANNELS.get, async (): Promise<AccountGetResponse> => ({ ok: true, value: await service.current() }));
  guarded(ACCOUNT_CHANNELS.signIn, () => marking(() => service.signIn()));
  guarded(ACCOUNT_CHANNELS.signUp, () => marking(() => service.signUp()));
  guarded(ACCOUNT_CHANNELS.cancel, async () => {
    service.cancel();
    return { ok: true as const };
  });
  guarded(ACCOUNT_CHANNELS.signOut, () => {
    ops.signedOut();
    return service.signOut();
  });
  ipcMain.handle(LAUNCHER_CHANNELS.accountPlan, () => ops.plan());
  ipcMain.handle(LAUNCHER_CHANNELS.accountManage, async (): Promise<LauncherResult> => {
    try {
      await shell.openExternal(ops.manageUrl());
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });
  return ops;
}
