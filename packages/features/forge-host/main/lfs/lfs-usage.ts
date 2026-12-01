import type { ForgeHostLfsStatus } from '@midnite/studio-shared';

import { mirrorKey, mirrorPaths, type MirrorRepo } from '../mirror-layout';
import { readManifest } from '../mirror-manifest';

/**
 * LFS usage per mirrored repo for the dashboard (Phase 119 Theme I): the OIDs and sizes the last good refresh
 * recorded in each manifest, summed. Absent (`undefined`) when no repo uses LFS and no cap is set, so a user
 * without LFS sees no new row and the status is exactly what it was.
 */
export async function lfsUsage(options: {
  root: string;
  repos: readonly MirrorRepo[];
  maxFileBytes?: number | null;
  maxRepoBytes?: number | null;
}): Promise<ForgeHostLfsStatus | undefined> {
  const maxFileBytes = options.maxFileBytes ?? null;
  const maxRepoBytes = options.maxRepoBytes ?? null;
  const repos: ForgeHostLfsStatus['repos'] = [];
  for (const repo of options.repos) {
    let objects: Record<string, number> | undefined;
    try {
      objects = (await readManifest(mirrorPaths(options.root, repo).meta))?.lfsObjects;
    } catch {
      continue;
    }
    if (!objects) continue;
    const bytes = Object.values(objects).reduce((sum, size) => sum + size, 0);
    repos.push({
      key: mirrorKey(repo),
      objects: Object.keys(objects).length,
      bytes,
      overCap: maxRepoBytes !== null && bytes > maxRepoBytes,
    });
  }
  if (repos.length === 0 && maxFileBytes === null && maxRepoBytes === null) return undefined;
  return {
    repos,
    totalBytes: repos.reduce((sum, r) => sum + r.bytes, 0),
    maxFileBytes,
    maxRepoBytes,
  };
}
