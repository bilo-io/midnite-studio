import { isLocalForgeHost, type Forge, type ForgeAccount, type ForgeCliStatus } from '@midnite/studio-shared';

import { forgeAccountToken } from '../forge-accounts';
import { forgeHttpRequest, type ForgeHttpMethod } from '../http';

/**
 * The Forgejo REST binding over `http.ts` (Phase 119 Theme F). Forgejo serves the
 * Gitea-compatible `/api/v1`, so this is also what a Gitea host answers to.
 *
 * Auth is `Authorization: token <PAT>`, the form Gitea and Forgejo document. The
 * base URL comes from the **account's** host, not the repo's: `Forge.host` is a
 * bare hostname, and the local forge listens on a port (`127.0.0.1:3000`) that
 * only the account carries. Loopback hosts speak plain http (the local forge has
 * no TLS); every other host is https.
 */
const REQUEST_TIMEOUT_MS = 20_000;

export function forgejoApiBase(account: ForgeAccount, forge: Forge): string {
  const host = account.host || forge.host;
  return `${isLocalForgeHost(host) ? 'http' : 'https'}://${host}/api/v1`;
}

export async function forgejoCliStatus(account: ForgeAccount | null): Promise<ForgeCliStatus> {
  const token = account && account.delegated === null ? await forgeAccountToken(account) : null;
  if (!account || !token) {
    return {
      reason: 'not-authenticated',
      binPath: null,
      hint: 'Add a Forgejo account (a personal access token) in Settings ▸ Accounts.',
    };
  }
  return { reason: 'ready', binPath: null, hint: '' };
}

export type ForgejoResult<T> =
  | { ok: true; cli: ForgeCliStatus; data: T }
  | { ok: false; cli: ForgeCliStatus; error: string | null; status?: number | null };

type Query = Record<string, string | number | undefined>;

async function credential(account: ForgeAccount | null): Promise<string | null> {
  if (!account || account.delegated !== null) return null;
  return forgeAccountToken(account);
}

export async function forgejoRequest<T = unknown>(
  forge: Forge,
  account: ForgeAccount | null,
  method: ForgeHttpMethod,
  path: string,
  options: { query?: Query; json?: unknown; responseType?: 'json' | 'text' } = {},
): Promise<ForgejoResult<T>> {
  const cli = await forgejoCliStatus(account);
  const token = await credential(account);
  if (cli.reason !== 'ready' || !account || !token) return { ok: false, cli, error: null };

  const result = await forgeHttpRequest<T>({
    method,
    url: `${forgejoApiBase(account, forge)}${path}`,
    auth: { kind: 'header', name: 'Authorization', value: `token ${token}` },
    query: options.query,
    json: options.json,
    responseType: options.responseType,
    timeoutMs: REQUEST_TIMEOUT_MS,
  });
  if (!result.ok) return { ok: false, cli, error: result.error, status: result.status };
  return { ok: true, cli, data: result.data };
}

export function repoPath(forge: Forge, suffix: string): string {
  return `/repos/${encodeURIComponent(forge.owner)}/${encodeURIComponent(forge.repo)}${suffix}`;
}

/** Gitea paginates with `page`/`limit` and caps `limit` at 50 by default. Pages are
 *  fetched until `limit` rows are in hand or a short page says the list is over. */
export async function forgejoPaginate<T>(
  forge: Forge,
  account: ForgeAccount | null,
  path: string,
  query: Query,
  limit: number,
): Promise<ForgejoResult<T[]>> {
  const pageSize = Math.min(50, Math.max(limit, 1));
  const rows: T[] = [];
  let cli: ForgeCliStatus | null = null;
  for (let page = 1; rows.length < limit; page += 1) {
    const result = await forgejoRequest<T[] | { workflow_runs?: T[] }>(forge, account, 'GET', path, {
      query: { ...query, page, limit: pageSize },
    });
    if (!result.ok) return result;
    cli = result.cli;
    const batch = Array.isArray(result.data) ? result.data : (result.data.workflow_runs ?? []);
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return { ok: true, cli: cli ?? (await forgejoCliStatus(account)), data: rows.slice(0, limit) };
}
