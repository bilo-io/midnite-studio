import { isLocalForgeHost, type ForgeOrigin } from '@midnite/studio-shared';
import { SiGit } from 'react-icons/si';

import { useForgeHost } from '../host';
import { IconButton } from '../ui';

/**
 * "Open in Midnite Git" (Phase 119 Theme F): from a pull request or a run that lives on the local forge, to Midnite
 * Git's Host view, where that forge is started, stopped and imported into. Shown only for an item tagged as being on
 * the local forge (a loopback Forgejo — items are tagged when the repository has two forges, its GitHub `origin` and
 * the `midnite` remote), and only in a host that wires `openInMidniteGit`: the forge feature never names another
 * feature, the host routes it. A repository on one remote Forgejo (Codeberg) gets no new button.
 */
export function OpenInMidniteGitButton({ origin, className }: { repoId: string; origin?: ForgeOrigin | undefined; className?: string }) {
  const open = useForgeHost().openInMidniteGit;
  if (!open || !origin || origin.kind !== 'forgejo' || !isLocalForgeHost(origin.host)) return null;
  return <IconButton icon={SiGit} label="Open in Midnite Git" size="sm" {...(className ? { className } : {})} onClick={() => open()} />;
}
