/**
 * forge-host's renderer half (Phase 119 Theme C): the host dashboard and the mirror picker, over the
 * `forgeHost` bridge. Imports the frame and `shared` only.
 */
export { forgeHostBridge } from './data/use-forge-host';
export { ForgeHostPane } from './forge-host-pane';
export { FORGE_HOST_ACCENT, FORGE_HOST_NAV_GROUP, FORGE_HOST_VIEWS, type ForgeHostViewId } from './nav';
export { ForgeHostDashboard } from './views/dashboard-view';
export { MirrorPickerView } from './views/mirror-picker-view';
export { RunsView } from './views/runs-view';
export { ForgejoSettingsView } from './views/forgejo-settings-view';
export { confirmReplayMetadata, confirmRestoreMirror, confirmDeleteMirror, confirmRemoveRunner, confirmStopForge, removeRunnerWithConfirm, type ForgeHostJobCounts } from './confirms';
