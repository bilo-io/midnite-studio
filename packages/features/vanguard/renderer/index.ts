import type { ComponentType } from 'react';

import type { VanguardManifest } from '../manifest';

/**
 * The vanguard feature's renderer half (Phase 120 Theme B). Consumes the frame
 * and exposes an optional `VanguardHost` port (agent fix dispatch, shared run
 * ledger, portalled Tooltip) with a safe standalone fallback for apps without
 * Studio's host provider.
 */
export { vanguardManifest, type VanguardManifest } from '../manifest';
export { AgentPauseModal } from './agent-pause-modal';
export {
  VanguardHostProvider,
  type VanguardFixHandle,
  type VanguardHost,
  type VanguardTooltipProps,
} from './host';
export { VanguardSettingsPage } from './settings/vanguard-page';
export { useVanguardUi } from './vanguard-ui-store';
export { CyberattackGlobeWidget, type CyberattackGlobeWidgetProps } from './overview/cyber-globe-widget';

type ViewIds = VanguardManifest['views'][number]['id'];

/** Each view as a loader, so the composer keeps it in its own lazy chunk. */
export const vanguardViews = {
  vanguard: () => import('./vanguard-page').then((m) => m.VanguardPage),
} satisfies Record<ViewIds, () => Promise<ComponentType>>;
