import { FORGE_HOST_NAV_GROUP, ForgeHostPane } from '@midnite/studio-feature-forge-host/renderer';

import { useGitHostTab } from './git-host-tab';
import { MirrorOnPushSection } from './mirror-on-push';

/**
 * Studio's `git-host` rail view (Phase 119 Theme C): the same forge-host pane Midnite Git shows, with its
 * views (Host, Mirrors) as tabs inside one rail row rather than rows of their own — Studio's rail already
 * carries a Git section, and the two views are one place. It reads the same shared `mirrors.json` and lease
 * as the git app, through Studio's own `forgeHost` channel. The tab is a small store, so a
 * `midnite-studio://git?view=` deep link can choose it (`git-host-tab.ts`).
 */
export function GitHostView() {
  const view = useGitHostTab((s) => s.tab);
  const setView = useGitHostTab((s) => s.setTab);
  return (
    <div className="flex h-full flex-col" data-testid="studio-git-host">
      <div role="tablist" aria-label="Midnite Git" className="flex gap-1 border-b border-border px-4 pt-2">
        {FORGE_HOST_NAV_GROUP.views.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            onClick={() => setView(id)}
            className={`flex items-center gap-1.5 rounded-t px-3 py-1.5 text-xs ${view === id ? 'border-b-2 border-primary font-medium' : 'opacity-70 hover:opacity-100'}`}
          >
            {Icon ? <Icon aria-hidden className="h-3.5 w-3.5" /> : null}
            {label}
          </button>
        ))}
      </div>
      {/* Mirror on push is per repository, so it sits beside the tabs for the repo selected in Studio (Theme F). */}
      <MirrorOnPushSection refreshKey={view} />
      <div className="min-h-0 flex-1">
        <ForgeHostPane view={view} onView={setView} />
      </div>
    </div>
  );
}
