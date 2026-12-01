import { createActService, nodeExecPort, type ActService } from '@midnite/studio-feature-forge-host/main';
import { ActCancelRequest, ActRunRequest, ActWorkflowsRequest, CHANNELS, EVENT_CHANNELS } from '@midnite/studio-shared';

import { resolveWorkdir } from '../repo-registry';
import { broadcastToAllWindows } from '../window-manager';
import { handleBare, handleOp } from './handle';

/**
 * Local CI with `act` (Phase 119 Theme D), bound to Studio's repo registry and windows. The service
 * lives in `forge-host/main/act`; this only hands it a repo's checkout and the log broadcast.
 */
export function registerActHandlers(): ActService {
  const svc = createActService({
    exec: nodeExecPort,
    resolveWorkdir,
    emitLog: (event) => broadcastToAllWindows(EVENT_CHANNELS.actLog, event),
  });
  handleBare(CHANNELS.actStatus, () => svc.status());
  handleOp(CHANNELS.actWorkflows, ActWorkflowsRequest, (req) => svc.workflows(req.repoId));
  handleOp(CHANNELS.actRun, ActRunRequest, (req) => svc.run(req));
  handleOp(CHANNELS.actCancel, ActCancelRequest, (req) => svc.cancel(req.runId));
  return svc;
}
