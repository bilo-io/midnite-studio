import { contextBridge, ipcRenderer } from 'electron';

import { createForgeBridge } from '@midnite/studio-feature-forge/bridge';
import { createForgeHostBridge } from '@midnite/studio-feature-forge-host/bridge';
import { createMonitorFeatureBridge } from '@midnite/studio-feature-monitor/bridge';
import { createReportBridge } from '@midnite/studio-feature-report/bridge';
import { createBridgeSlice, unionBridgeSlices } from '@midnite/studio-runtime/app-main/bridge-slice';
import { createSuiteBridge } from '@midnite/studio-runtime/app-main/suite-preload';

// The renderer reads `window.midniteStudio` (the frame's `bridge()`); Midnite Git exposes forge-host's slice,
// the forge feature's three groups (Reviews and Actions read them), Report an Issue, the monitor segment and the suite halves. Every other bridge namespace stays absent.
try {
  const slice = createBridgeSlice(ipcRenderer);
  contextBridge.exposeInMainWorld(
    'midniteStudio',
    unionBridgeSlices(
      { forgeHost: createForgeHostBridge(slice), ...createForgeBridge(slice), report: createReportBridge(slice) },
      createMonitorFeatureBridge(slice),
      createSuiteBridge(ipcRenderer, process.argv, process.platform),
    ),
  );
} catch {
  // contextIsolation disabled, or already exposed — nothing to do.
}
