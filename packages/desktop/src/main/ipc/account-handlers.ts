import { shell } from 'electron';

import { guardedFetchFor, type VaultClient } from '@midnite/studio-runtime';
import {
  ACCOUNT_VAULT_KEY,
  ACCOUNT_VAULT_NAMESPACE,
  createAccountService,
  type AccountService,
} from '@midnite/studio-runtime/account/account-service';
// By subpath, like the account service itself: the bundle aliases `shared/account` to source, and one
// copy of that module in main beats two (the barrel would bring a second).
import {
  ACCOUNT_CHANNELS,
  AccountRequestSchema,
  type AccountGetResponse,
  type AccountOpFailure,
  type AccountSummary,
} from '@midnite/studio-shared/account';
import { resolveServerOrigin } from '@midnite/studio-shared/server-origin';

import { broadcastToAllWindows } from '../window-manager';
import { handle } from './handle';

/**
 * Midnyte Account (Phase 156 Theme C): `account:get|signIn|signUp|signOut` and the
 * `account:changed` push, over the runtime's account service. The session lives
 * in the vault's `midnite-account` namespace; requests go out through
 * `guardedFetch` under the `account` egress owner. Sign-in is optional — nothing
 * at boot waits on it (`AUTH_REQUIRED` is false).
 */

const invalid = (message: string): AccountOpFailure => ({ ok: false, kind: 'error', message });

let service: AccountService | null = null;

const accountListeners = new Set<(account: AccountSummary | null) => void>();

/** Runs `listener` after every sign-in, sign-out and expiry (Theme E refreshes entitlements on it). */
export function onAccountChanged(listener: (account: AccountSummary | null) => void): () => void {
  accountListeners.add(listener);
  return () => accountListeners.delete(listener);
}

/** The account service, once `registerAccountHandlers` has run (Themes D–H read `authHeader()` from it). */
export function accountService(): AccountService | null {
  return service;
}

export function registerAccountHandlers(vault: VaultClient): void {
  const created = createAccountService({
    client: 'studio',
    origin: resolveServerOrigin(process.env.MIDNITE_SERVER_ORIGIN),
    openExternal: (url) => shell.openExternal(url),
    fetch: guardedFetchFor('account'),
    store: {
      read: () => vault.get(ACCOUNT_VAULT_NAMESPACE, ACCOUNT_VAULT_KEY),
      write: (value) => vault.set(ACCOUNT_VAULT_NAMESPACE, ACCOUNT_VAULT_KEY, value),
      clear: () => vault.delete(ACCOUNT_VAULT_NAMESPACE, ACCOUNT_VAULT_KEY),
    },
    onChanged: (account) => {
      broadcastToAllWindows(ACCOUNT_CHANNELS.changed, account);
      for (const listener of accountListeners) listener(account);
    },
  });
  service = created;

  handle(
    ACCOUNT_CHANNELS.get,
    AccountRequestSchema,
    async (): Promise<AccountGetResponse> => ({ ok: true, value: await created.current() }),
    invalid,
  );
  handle(ACCOUNT_CHANNELS.signIn, AccountRequestSchema, () => created.signIn(), invalid);
  handle(ACCOUNT_CHANNELS.signUp, AccountRequestSchema, () => created.signUp(), invalid);
  handle(ACCOUNT_CHANNELS.signOut, AccountRequestSchema, () => created.signOut(), invalid);
}
