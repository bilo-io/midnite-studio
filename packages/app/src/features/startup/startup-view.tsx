import { STARTUP_NAV_GROUP, StartupPane } from '@midnite/studio-module-startup/renderer';
import { isStartupTab, startupModuleView, type StartupTab } from '@midnite/studio-shared';

import { useStartupUi } from './startup-ui-store';

/** A tab's label and glyph, read from the module's own nav group so Studio and Midnite Startup name them alike. */
export function startupTabRow(tab: StartupTab) {
  const row = STARTUP_NAV_GROUP.views.find((v) => v.id === startupModuleView(tab));
  if (row === undefined) throw new Error(`the Startup module has no view for the ${tab} tab`);
  return row;
}

/** `startup.roadmap` → `roadmap`; anything else (a view outside the module) → `null`. */
export function startupTabOf(view: string): StartupTab | null {
  const tab = view.startsWith('startup.') ? view.slice('startup.'.length) : null;
  return isStartupTab(tab) ? tab : null;
}

/**
 * Studio's Startup view: the Startup module mounted as one rail row. Midnite Startup gives each module view a
 * rail row of its own; Studio's rail is one row per area of work, so the module's views are this row's tabs and
 * the module's pane (its own chrome, query client and dialog host) renders the active one. A view the module
 * navigates to itself (Runway's "open projection") moves the tab with it.
 */
export function StartupView() {
  const tab = useStartupUi((s) => s.tab);
  const setTab = useStartupUi((s) => s.setTab);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tabpanel" aria-label={startupTabRow(tab).label} className="min-h-0 flex-1 overflow-y-auto">
        <StartupPane
          view={startupModuleView(tab)}
          onView={(view) => {
            const next = startupTabOf(view);
            if (next !== null) setTab(next);
          }}
        />
      </div>
    </div>
  );
}

export default StartupView;
