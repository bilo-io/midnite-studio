import { join } from 'node:path';

import { app, shell } from 'electron';

import { guardedFetchFor } from '@midnite/studio-runtime';
import { createBillingClient } from '@midnite/studio-runtime/account/billing-client';
import {
  createEntitlementsService,
  createFileEntitlementsStore,
  ENTITLEMENTS_FILE,
  type EntitlementsService,
} from '@midnite/studio-runtime/account/entitlements';
// By subpath, like `account-handlers.ts`: one copy of `shared/account` in main.
import {
  BILLING_CHANNELS,
  BillingCheckoutRequestSchema,
  BillingPortalRequestSchema,
  ENTITLEMENTS_CHANNELS,
  type BillingOpenResponse,
  type EntitlementsGetResponse,
} from '@midnite/studio-shared/account';
import { resolveServerOrigin } from '@midnite/studio-shared/server-origin';
import { z } from 'zod';

import { broadcastToAllWindows } from '../window-manager';
import { accountService, onAccountChanged } from './account-handlers';
import { handle } from './handle';

/**
 * Entitlements and billing (Phase 156 Theme E), over the account service's bearer.
 *
 * `entitlements:get` answers main's cached copy (last-good in
 * `<userData>/entitlements.json` until its `validUntil`, then anonymous) and
 * `entitlements:changed` pushes each change. It refreshes at boot, on every
 * account change, and on window focus at most every 15 minutes.
 *
 * `billing:checkout` / `billing:portal` ask the server for a Stripe session and
 * open it in the system browser. Must run after `registerAccountHandlers`.
 */

let service: EntitlementsService | null = null;

/** The entitlements service, once registered. */
export function entitlementsService(): EntitlementsService | null {
  return service;
}

const authHeader = async () => (await accountService()?.authHeader()) ?? null;

export function registerEntitlementsHandlers(): void {
  const origin = resolveServerOrigin(process.env.MIDNITE_SERVER_ORIGIN);
  const fetch = guardedFetchFor('account');
  const created = createEntitlementsService({
    origin,
    fetch,
    authHeader,
    accountId: async () => (await accountService()?.current())?.userId ?? null,
    store: createFileEntitlementsStore(join(app.getPath('userData'), ENTITLEMENTS_FILE)),
    onChanged: (entitlements) => broadcastToAllWindows(ENTITLEMENTS_CHANNELS.changed, entitlements),
  });
  service = created;

  handle(
    ENTITLEMENTS_CHANNELS.get,
    z.undefined(),
    async (): Promise<EntitlementsGetResponse> => ({ ok: true, value: await created.current() }),
    (message): EntitlementsGetResponse => ({ ok: false, kind: 'error', message }),
  );

  const billing = createBillingClient({ origin, fetch, authHeader, openExternal: (url) => shell.openExternal(url) });
  const invalid = (message: string): BillingOpenResponse => ({ ok: false, kind: 'invalid', message });
  handle(BILLING_CHANNELS.checkout, BillingCheckoutRequestSchema, (request) => billing.checkout(request), invalid);
  handle(BILLING_CHANNELS.portal, BillingPortalRequestSchema, () => billing.portal(), invalid);

  onAccountChanged(() => void created.accountChanged());
  app.on('browser-window-focus', () => void created.onFocus());
  void created.refresh();
}
