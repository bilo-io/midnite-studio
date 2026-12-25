import { outputSessionsMain, type OutputSessionsServices } from '@midnite/studio-feature-terminal/main';
import { vanguardMain, type VanguardMainServices } from '@midnite/studio-feature-vanguard/main';
import { sessionsGuestMain, type GuestSessionsServices } from '@midnite/studio-feature-sessions/main';
import { defineFeatureMain } from '@midnite/studio-runtime';

/** What the host hands the Vanguard module: the feature's own services and the sessions guest's. */
export type VanguardModuleServices = {
  vanguard: VanguardMainServices;
  sessions: GuestSessionsServices;
  outputs: OutputSessionsServices;
};

/**
 * The Vanguard module's main half (Phase 124 Theme E.3), on the same seam a feature uses so a host mounts it
 * through `mountModuleMains` beside the modules it absorbed. It registers the vanguard feature's channels and
 * the sessions feature's guest channels — the runtime host's terminal sessions, attach-only —
 * plus the read-only tabs a confirmed action streams into.
 */
export const vanguardModuleMain = defineFeatureMain<VanguardModuleServices>({
  feature: 'vanguard',
  channels: [...vanguardMain.channels, ...sessionsGuestMain.channels, ...outputSessionsMain.channels],
  register(ctx, { vanguard, sessions, outputs }) {
    vanguardMain.register(ctx, vanguard);
    sessionsGuestMain.register(ctx, sessions);
    outputSessionsMain.register(ctx, outputs);
  },
});
