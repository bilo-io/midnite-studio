import type { ForgeOrigin } from '@midnite/studio-shared';
import { SiGit } from 'react-icons/si';

import { useForgeHost } from '../host';
import { IconButton } from '../ui';

/**
 * "Open in Midnite Git" (Phase 119 Theme F): from a pull request or a run that lives on the local forge, to Midnite
 * Git's Host view, where that forge is started, stopped and imported into. Shown only for an item on a Forgejo
 * forge (its own `forge` tag when the repository has two, else the repository's forge kind), and only in a host
 * that wires `openInMidniteGit`: the forge feature never names another feature, the host routes it.
 */
export function OpenInMidniteGitButton({ repoId, origin, className }: { repoId: string; origin?: ForgeOrigin | undefined; className?: string }) {
  const host = useForgeHost();
  const repoKind = host.useForgeKind(repoId);
  const open = host.openInMidniteGit;
  if (!open || (origin?.kind ?? repoKind) !== 'forgejo') return null;
  return <IconButton icon={SiGit} label="Open in Midnite Git" size="sm" {...(className ? { className } : {})} onClick={() => open()} />;
}
