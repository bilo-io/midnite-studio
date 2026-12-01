import { useState } from 'react';

import { FORGE_HOST_NAV_GROUP, FORGE_HOST_VIEWS, ForgeHostPane } from '@midnite/studio-feature-forge-host/renderer';

/**
 * Studio's `git-host` rail view (Phase 119 Theme C): the same forge-host pane Midnite Git shows, with its
 * views (Host, Mirrors) as tabs inside one rail row rather than rows of their own — Studio's rail already
 * carries a Git section, and the two views are one place. It reads the same shared `mirrors.json` and lease
 * as the git app, through Studio's own `forgeHost` channel.
 */
export function GitHostView() {
  const [view, setView] = useState<string>(FORGE_HOST_VIEWS.host);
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
      <div className="min-h-0 flex-1">
        <ForgeHostPane view={view} onView={setView} />
      </div>
    </div>
  );
}
