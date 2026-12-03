import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { lazy, Suspense, type ComponentType } from 'react';
import { LuGitPullRequest, LuPlay } from 'react-icons/lu';
import { SiGit } from 'react-icons/si';
import { create } from 'zustand';

import { createStandaloneForgeHost, ForgeHostProvider, forgeViews, type ForgeHost } from '@midnite/studio-feature-forge/renderer';
import { forgeHostBridge, FORGE_HOST_ACCENT } from '@midnite/studio-feature-forge-host/renderer';
import { bridge, type ModulePane, type NavGroup } from '@midnite/studio-frame';
import type { ForgeKind } from '@midnite/studio-shared';

/**
 * The forge feature's Reviews (pull requests and their checks) and Actions (runs and their logs) inside
 * Midnite Git (Phase 119 Theme C). The app composes the feature the way Coder does: the feature's own standalone
 * host, given the one thing only this app knows, which repository is selected. A repository here is a mirror,
 * and its id is the mirror's key (`host/owner/repo`); main resolves that to the mirror's remote. Issues are the
 * tasks feature's views, so they stay out until a host port for them is composed.
 */

export const GIT_FORGE_VIEWS = { reviews: 'forge-reviews', actions: 'forge-actions' } as const;

export const GIT_FORGE_NAV_GROUP: NavGroup = {
  id: 'forge',
  label: 'Forge',
  icon: SiGit,
  accent: FORGE_HOST_ACCENT,
  views: [
    { id: GIT_FORGE_VIEWS.reviews, label: 'Pull requests', icon: LuGitPullRequest },
    { id: GIT_FORGE_VIEWS.actions, label: 'Checks', icon: LuPlay },
  ],
};

type GitForgeState = { repoId: string | null; selectRepo: (repoId: string | null) => void };
export const useGitForgeStore = create<GitForgeState>((set) => ({ repoId: null, selectRepo: (repoId) => set({ repoId }) }));

const KIND_BY_HOST: Record<string, ForgeKind> = {
  'github.com': 'github',
  'gitlab.com': 'gitlab',
  'bitbucket.org': 'bitbucket',
  'dev.azure.com': 'azure',
};

/** A mirror key's forge kind, from its host: a loopback host is the local Forgejo. */
export function forgeKindOfKey(repoId: string | null): ForgeKind | null {
  if (repoId === null) return null;
  const host = repoId.split('/')[0] ?? '';
  return KIND_BY_HOST[host] ?? (/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ? 'forgejo' : null);
}

const GIT_FORGE_HOST: ForgeHost = createStandaloneForgeHost({
  useActiveRepo: () => ({ repoId: useGitForgeStore((s) => s.repoId) }),
  useForgeKind: forgeKindOfKey,
  openExternal: (url) => {
    window.open(url, '_blank', 'noopener');
  },
  onOpenReview: (repoId) => useGitForgeStore.getState().selectRepo(repoId),
  storageKey: 'midnite-git.forge',
});

const VIEWS: Record<string, ComponentType> = {
  [GIT_FORGE_VIEWS.reviews]: lazy(() => forgeViews.reviews().then((Component) => ({ default: Component }))),
  [GIT_FORGE_VIEWS.actions]: lazy(() => forgeViews.actions().then((Component) => ({ default: Component }))),
};

/** The picked mirrors: what the picker has selected, since those are the repos this app holds. */
function RepoBar() {
  const repoId = useGitForgeStore((s) => s.repoId);
  const selectRepo = useGitForgeStore((s) => s.selectRepo);
  const picker = useQuery({
    queryKey: ['git-forge', 'picker'],
    queryFn: async () => {
      const res = await forgeHostBridge()?.picker();
      return res?.ok ? res.value.rows.filter((r) => r.selected) : [];
    },
  });
  const rows = picker.data ?? [];
  return (
    <div className="flex items-center gap-2 border-b px-3 py-2 text-xs" data-testid="forge-repo-bar">
      <label htmlFor="forge-repo">Repository</label>
      <select id="forge-repo" value={repoId ?? ''} onChange={(e) => selectRepo(e.target.value || null)}>
        <option value="">{rows.length === 0 ? 'No mirrors picked' : 'Choose a mirror'}</option>
        {rows.map((r) => (
          <option key={r.key} value={r.key}>
            {r.key}
          </option>
        ))}
      </select>
    </div>
  );
}

/** One client for the app's life, so switching between the two views keeps their cache. */
const FORGE_QUERY_CLIENT = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

/** Reviews or Actions under a repository picker; an unknown view id shows Reviews. */
export const GitForgePane: ModulePane = ({ view }) => {
  const View = VIEWS[view] ?? VIEWS[GIT_FORGE_VIEWS.reviews]!;
  const repoId = useGitForgeStore((s) => s.repoId);
  return (
    <QueryClientProvider client={FORGE_QUERY_CLIENT}>
      <ForgeHostProvider host={GIT_FORGE_HOST}>
        <div className="flex h-full min-h-0 flex-col">
          <RepoBar />
          <div className="min-h-0 flex-1">
            {repoId === null || bridge()?.forge === undefined ? (
              <p className="p-4 text-sm opacity-70" data-testid="forge-no-repo">
                Pick a mirror to see its pull requests and checks.
              </p>
            ) : (
              <Suspense fallback={null}>
                <View />
              </Suspense>
            )}
          </div>
        </div>
      </ForgeHostProvider>
    </QueryClientProvider>
  );
};
