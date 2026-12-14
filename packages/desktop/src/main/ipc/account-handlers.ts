import { tmpdir } from 'node:os';

import { shell } from 'electron';

import { guardedFetchFor, type VaultClient } from '@midnite/studio-runtime';
import {
  ACCOUNT_VAULT_KEY,
  ACCOUNT_VAULT_NAMESPACE,
  createAccountService,
  takeHandoffVerifier,
  type AccountService,
} from '@midnite/studio-runtime/account/account-service';
// By subpath, like the account service itself: the bundle aliases `shared/account` to source, and one
// copy of that module in main beats two (the barrel would bring a second).
import {
  ACCOUNT_CHANNELS,
  AccountRequestSchema,
  type AccountGetResponse,
  type AccountOpFailure,
  type AccountSignOutResponse,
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
/** A handoff code that arrived before the service existed (a cold start from the launcher's link). */
let pendingHandoff: { code: string; log: (line: string) => void } | null = null;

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
  if (pendingHandoff) {
    const { code, log } = pendingHandoff;
    pendingHandoff = null;
    void redeem(created, code, log);
  }

  handle(
    ACCOUNT_CHANNELS.get,
    AccountRequestSchema,
    async (): Promise<AccountGetResponse> => ({ ok: true, value: await created.current() }),
    invalid,
  );
  handle(ACCOUNT_CHANNELS.signIn, AccountRequestSchema, () => created.signIn(), invalid);
  handle(ACCOUNT_CHANNELS.signUp, AccountRequestSchema, () => created.signUp(), invalid);
  handle(ACCOUNT_CHANNELS.signOut, AccountRequestSchema, () => created.signOut(), invalid);
  handle(
    ACCOUNT_CHANNELS.cancel,
    AccountRequestSchema,
    async (): Promise<AccountSignOutResponse> => {
      created.cancel();
      return { ok: true };
    },
    invalid,
  );
}

async function redeem(target: AccountService, code: string, log: (line: string) => void): Promise<void> {
  // The verifier comes through the launcher's user-only temp file, never the link: a link alone signs nobody in.
  const verifier = await takeHandoffVerifier(tmpdir(), code);
  if (verifier === null) {
    log('[account] launcher handoff ignored: no verifier for this code');
    return;
  }
  const result = await target.redeemHandoff(code, verifier);
  // Silent by design (Theme D): a failed or expired code costs the user nothing — they can still sign in.
  if (!result.ok) log(`[account] launcher handoff ignored: ${result.message}`);
}

/**
 * `midnite-studio://account?handoff=<code>` (Phase 156 Theme D): the launcher signing Studio in. Redeemed
 * here in main — the renderer never sees the code — and only while Studio holds no session. A malformed
 * code (`null`) is dropped; one that arrives before the account service exists waits for it.
 */
export function handleAccountHandoff(code: string | null, log: (line: string) => void): void {
  if (code === null) {
    log('[account] launcher handoff ignored: malformed code');
    return;
  }
  if (service) void redeem(service, code, log);
  else pendingHandoff = { code, log };
}
