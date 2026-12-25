import { useMemo } from 'react';

import { pickForgeRemote, type ForgeKind } from '@midnite/studio-shared';

import { useRemotes } from '../services/queries';

/** The selected repo's forge — what the Git group's glyph follows, on the rail and in Settings ▸ Sidebar. */
export function useGitForgeKind(repoId: string | null): ForgeKind | null {
  const { data } = useRemotes(repoId);
  return useMemo(() => pickForgeRemote(data ?? [])?.forge?.kind ?? null, [data]);
}
