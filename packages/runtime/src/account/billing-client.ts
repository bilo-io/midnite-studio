import { z } from 'zod';

import {
  ApiResultSchema,
  type BillingCheckoutRequest,
  type BillingOpenResponse,
} from '@midnite/studio-shared/account';

/**
 * Phase 156 Theme E — Studio's `billing:checkout` / `billing:portal`: ask the
 * server for a Stripe Checkout or Customer Portal session with the signed-in
 * bearer, then open its URL in the system browser. The renderer never sees the
 * token or the URL. No `electron`; nothing throws to the caller.
 */

export const BILLING_TIMEOUT_MS = 20_000;

/** Stripe-hosted pages only: a server answer pointing elsewhere is not opened. */
const STRIPE_HOSTS = /(^|\.)stripe\.com$/;

const SessionUrlSchema = ApiResultSchema(z.object({ url: z.url() }));

export interface BillingClientDeps {
  origin: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  authHeader: () => Promise<{ Authorization: string } | null>;
  openExternal: (url: string) => Promise<void>;
}

export interface BillingClient {
  checkout(request: BillingCheckoutRequest): Promise<BillingOpenResponse>;
  portal(): Promise<BillingOpenResponse>;
}

export function createBillingClient(deps: BillingClientDeps): BillingClient {
  async function open(path: string, body?: unknown): Promise<BillingOpenResponse> {
    const header = await deps.authHeader().catch(() => null);
    if (!header) return { ok: false, kind: 'unauthorized', message: 'Sign in to manage billing' };
    try {
      const response = await deps.fetch(`${deps.origin}${path}`, {
        method: 'POST',
        headers: { ...header, accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
      });
      const parsed = SessionUrlSchema.safeParse(await response.json());
      if (!parsed.success) return { ok: false, kind: 'error', message: 'Unexpected answer from the account server' };
      if (!parsed.data.ok) return parsed.data;
      const url = new URL(parsed.data.data.url);
      if (url.protocol !== 'https:' || !STRIPE_HOSTS.test(url.hostname)) {
        return { ok: false, kind: 'error', message: 'Unexpected billing page' };
      }
      await deps.openExternal(url.toString());
      return { ok: true };
    } catch {
      return { ok: false, kind: 'error', message: 'Could not reach the account server' };
    }
  }

  return {
    checkout: (request) => open('/api/v1/billing/checkout', request),
    portal: () => open('/api/v1/billing/portal'),
  };
}
