import { create } from 'zustand';

import type { GitLinkView } from '@midnite/studio-shared';

/**
 * Which tab Studio's `git-host` rail view shows (Phase 119 Theme C). It lives here rather than in the view's local
 * state so a `midnite-studio://git?view=` deep link can pick the tab before the (lazy) view mounts. The ids are
 * forge-host's view ids (`FORGE_HOST_VIEWS`); they are spelled out so the deep-link handler, which is in the entry
 * chunk, does not import the forge-host renderer. `git-host-tab.test.ts` holds the two to the same ids.
 */
export const GIT_HOST_TABS = { host: 'git-host', mirrors: 'git-mirrors', runs: 'git-runs', settings: 'git-settings' } as const;

type GitHostTabState = { tab: string; setTab: (tab: string) => void };

export const useGitHostTab = create<GitHostTabState>()((set) => ({
  tab: GIT_HOST_TABS.host,
  setTab: (tab) => set({ tab }),
}));

/** A link's view as a tab: the runners have no tab of their own (they are a row on the Host dashboard). */
export function gitHostTabFor(view: GitLinkView | null): string {
  return view === 'git-mirrors' ? GIT_HOST_TABS.mirrors : GIT_HOST_TABS.host;
}
