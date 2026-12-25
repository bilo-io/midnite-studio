/**
 * IPC handlers for the Global Cyberattack Map threat-intel feeds.
 *
 * Returns discriminated `CyberThreatSnapshotResult` envelopes — never throws
 * across the IPC boundary.
 */

import type { FeatureMainContext } from '@midnite/studio-runtime';
import { CHANNELS, type CyberThreatSnapshotResult } from '@midnite/studio-shared';

import type { VanguardService } from '../vanguard-service';

export interface CyberThreatsHandlersServices {
  service: () => VanguardService | Promise<VanguardService>;
  warn?: (issue: string) => void;
}

async function safeInvoke(
  fn: () => Promise<CyberThreatSnapshotResult>,
  warn?: (issue: string) => void,
): Promise<CyberThreatSnapshotResult> {
  try {
    return await fn();
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    warn?.(`cyber-threats handler error: ${message}`);
    return { ok: false, kind: 'error', message };
  }
}

export function registerCyberThreatsHandlers(
  ctx: FeatureMainContext,
  services: CyberThreatsHandlersServices,
): void {
  const { ipc } = ctx;

  ipc.handleBare(CHANNELS.vanguardCyberThreatsGet, async () =>
    safeInvoke(async () => (await services.service()).cyberThreats.get(), services.warn),
  );

  ipc.handleBare(CHANNELS.vanguardCyberThreatsRefresh, async () =>
    safeInvoke(async () => (await services.service()).cyberThreats.refresh(), services.warn),
  );
}
