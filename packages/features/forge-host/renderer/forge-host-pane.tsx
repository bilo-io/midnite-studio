import { FORGE_HOST_VIEWS } from './nav';
import { ForgeHostDashboard } from './views/dashboard-view';
import { ForgejoSettingsView } from './views/forgejo-settings-view';
import { MirrorPickerView } from './views/mirror-picker-view';
import { RunsView } from './views/runs-view';

/**
 * forge-host's views as one pane inside a host's shell: the host supplies the frame chrome (and its dialog
 * host); an unknown view id renders the dashboard.
 */
export function ForgeHostPane({ view, onView }: { view: string; onView: (view: string) => void }) {
  if (view === FORGE_HOST_VIEWS.mirrors) return <MirrorPickerView />;
  if (view === FORGE_HOST_VIEWS.runs) return <RunsView />;
  if (view === FORGE_HOST_VIEWS.settings) return <ForgejoSettingsView />;
  return <ForgeHostDashboard onView={onView} />;
}
