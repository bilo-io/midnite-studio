import { isLocalForgeHost, type ForgeOrigin } from '@midnite/studio-shared';

const NAMES: Record<ForgeOrigin['kind'], string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  azure: 'Azure',
  forgejo: 'Forgejo',
  unknown: 'Forge',
};

/**
 * The short label for where a pull request, run or issue lives (Phase 119 Theme F). The local forge —
 * a Forgejo answering on loopback — reads "Local", because that is what the user knows it as; any
 * other forge reads as its product's name.
 */
export function forgeOriginLabel(forge: ForgeOrigin): string {
  if (forge.kind === 'forgejo' && isLocalForgeHost(forge.host)) return 'Local';
  return NAMES[forge.kind];
}
