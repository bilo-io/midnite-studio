import { app, BrowserWindow } from 'electron';
import { z } from 'zod';

import {
  createAdCadenceService,
  type AdCadenceService,
} from '@midnite/studio-runtime/ads/ad-cadence-service';
import {
  ADS_CHANNELS,
  ANONYMOUS_ENTITLEMENTS,
  DEFAULT_REMOTE_CONFIG,
} from '@midnite/studio-shared';

import { broadcastToAllWindows } from '../window-manager';
import { entitlementsService } from './entitlements-handlers';
import { handle } from './handle';
import { remoteConfigService } from './remote-config-handlers';

/**
 * House-ad interstitials (Phase 157 Theme E): Studio and suite apps only
 * (never the launcher). Tracks active minutes in main and pushes `ads:show`
 * when due for eligible free/anonymous users.
 */

let service: AdCadenceService | null = null;

export function adCadenceService(): AdCadenceService | null {
  return service;
}

const DismissedSchema = z.object({
  creativeId: z.string().min(1),
});

const ActivitySchema = z.object({
  kind: z.enum(['window', 'terminal', 'agent']),
});

const GateSchema = z.object({
  open: z.boolean(),
});

export function registerAdsHandlers(): void {
  const created = createAdCadenceService({
    dataDir: app.getPath('userData'),
    getCadence: () => remoteConfigService()?.current().ads ?? DEFAULT_REMOTE_CONFIG.ads,
    getEntitlements: () => entitlementsService()?.current() ?? ANONYMOUS_ENTITLEMENTS,
    isWindowFocused: () => BrowserWindow.getFocusedWindow() !== null,
    onShow: (payload) => broadcastToAllWindows(ADS_CHANNELS.show, payload),
  });
  service = created;

  handle(
    ADS_CHANNELS.dismissed,
    DismissedSchema,
    (req) => {
      created.dismissed(req.creativeId);
    },
    () => undefined,
  );
  handle(
    ADS_CHANNELS.reportActivity,
    ActivitySchema,
    (req) => {
      created.recordActivity(req.kind);
    },
    () => undefined,
  );
  handle(
    ADS_CHANNELS.setGateOpen,
    GateSchema,
    (req) => {
      created.setGateOpen(req.open);
    },
    () => undefined,
  );

  app.on('before-quit', () => created.stop());
  void created.start();
}
