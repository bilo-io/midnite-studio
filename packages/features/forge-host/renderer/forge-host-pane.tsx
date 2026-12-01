import { FORGE_HOST_VIEWS } from './nav';
import { ForgeHostDashboard } from './views/dashboard-view';
import { MirrorPickerView } from './views/mirror-picker-view';

/**
 * forge-host's views as one pane inside a host's shell: the host supplies the frame chrome (and its dialog
 * host); an unknown view id renders the dashboard.
 */
export function ForgeHostPane({ view, onView }: { view: string; onView: (view: string) => void }) {
  return view === FORGE_HOST_VIEWS.mirrors ? <MirrorPickerView /> : <ForgeHostDashboard onView={onView} />;
}
