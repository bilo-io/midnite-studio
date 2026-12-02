import { useCallback, useRef } from 'react';

import { pickForgeRemote, type ForgeCapability, type ForgeKind, type ViewId } from '@midnite/studio-shared';

import { useForgeCapabilities, useRemotes } from '../services/queries';

/**
 * Views that exist only because a repository has a forge remote — gated by
 * the one `useForgeViewAvailability` check below, in the nav filter, and in
 * the redirect effect that follows. One list rather than three separate
 * literal comparisons, so a future forge-gated view (Theme C's PR detail
 * among them) is one array entry, not three call sites to remember to update
 * together.
 */
export const FORGE_GATED_VIEWS: readonly ViewId[] = ['actions', 'reviews', 'tasks'];

/**
 * Which capability matrix field decides each gated view's visibility (Phase
 * 90 Theme H) — the boolean `useForgeGateAvailable` used to answer with a
 * bare "does this repo have a GitHub remote" now reads the tri-state matrix
 * `capabilitiesFor` builds per `ForgeKind`, so a repo whose forge reports
 * `'none'` for one field (Bitbucket's Projects, say) hides only that view
 * rather than all four moving together as one GitHub-shaped unit.
 */
const FORGE_VIEW_CAPABILITY: Partial<Record<ViewId, readonly (keyof ForgeCapability)[]>> = {
  actions: ['checks'],
  reviews: ['pulls'],
  // Tasks hosts both Project boards and the built-in Repo issues source, so
  // either capability is enough to show it.
  tasks: ['issues', 'projects'],
};

/**
 * Per-view forge availability, keyed off the active repo's forge kind and its
 * capability matrix rather than a single "is this GitHub" boolean.
 *
 * A view outside `FORGE_VIEW_CAPABILITY` (everything not forge-gated) is
 * always available — this hook only ever narrows the four rail items above.
 * `'none'` hides a view; `'partial'` and `'full'` both show it, because a
 * partial capability is rendered *in* the view (one sentence where the limit
 * bites), not by hiding the view outright.
 *
 * "Still loading" is deliberately NOT "no". It answers with whatever it last
 * knew until the remotes (and, once they resolve, the capability query)
 * arrive, which matters more than it looks: a rail item disappearing is
 * wired to a redirect, so a momentary "no" while switching between two
 * forge-connected repositories would throw the user out of the very view
 * they are standing in and then put the item back a frame later.
 *
 * That held answer is a guess about a DIFFERENT repository, and deliberately
 * so — it is wrong for at most one paint, and it is corrected the moment the
 * query resolves. A cold "no" would be wrong for the same paint AND take the
 * view down with it.
 */
export function useForgeViewAvailability(repoId: string | null): (view: ViewId) => boolean {
  const { data: remotes } = useRemotes(repoId);
  const lastKnownKind = useRef<ForgeKind | null>(null);

  // No repo selected is a real "no", not a gap in the data — there is nothing
  // for the query to be loading, so there is nothing to hold an answer for.
  if (repoId === null) {
    lastKnownKind.current = null;
  } else if (remotes !== undefined) {
    lastKnownKind.current = pickForgeRemote(remotes)?.forge?.kind ?? null;
  }

  const kind = lastKnownKind.current;
  const { data: capability } = useForgeCapabilities(kind ?? 'unknown');

  return useCallback(
    (view: ViewId) => {
      const fields = FORGE_VIEW_CAPABILITY[view];
      if (!fields) return true;
      if (kind === null || !capability) return false;
      return fields.some((field) => capability[field] !== 'none');
    },
    [kind, capability],
  );
}
