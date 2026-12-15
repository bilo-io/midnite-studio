import {
  DEFAULT_REMOTE_CONFIG,
  parseRemoteConfig,
  type RemoteConfig,
} from '@midnite/studio-shared/remote-config';

import { route } from '../../../../lib/respond';

export const CONFIG_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=3600';

export interface PublishedConfigRow {
  version: number;
  body: unknown;
}

export interface GetConfigDeps {
  latestPublished: () => Promise<PublishedConfigRow | null>;
}

function formatEtag(version: number): string {
  return `"v${version}"`;
}

function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  const trimmed = header.trim();
  if (trimmed === '*') return true;
  return trimmed
    .split(',')
    .map((part) => part.trim().replace(/^W\//, ''))
    .includes(etag);
}

/**
 * `GET /api/v1/config` (Phase 157 Theme A).
 *
 * Unauthenticated public route serving the latest published remote config
 * (or `DEFAULT_REMOTE_CONFIG` when nothing has been published yet), with edge
 * caching headers and strong ETag / `If-None-Match` → 304 support.
 */
export function makeGetConfigHandler({ latestPublished }: GetConfigDeps) {
  return route(async (request) => {
    const row = await latestPublished();
    const parsed = row ? parseRemoteConfig(row.body) : null;
    const config: RemoteConfig = parsed ?? DEFAULT_REMOTE_CONFIG;
    const version = parsed ? row!.version : config.version;
    const etag = formatEtag(version);
    const headers = {
      'cache-control': CONFIG_CACHE_CONTROL,
      etag,
    };

    if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
      return new Response(null, { status: 304, headers });
    }

    return Response.json(config, { status: 200, headers });
  });
}
