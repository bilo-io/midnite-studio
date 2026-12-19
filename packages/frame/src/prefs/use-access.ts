import { resolveAccess, type AccessResult } from '@midnite/studio-shared';

import { useEntitlements } from './entitlements-store';
import { useRemoteConfig } from './remote-config-store';

/**
 * Resolves whether the current user may see or use a remotely gated surface
 * (`app:<id>`, `module:<id>`, `feature:<id>`, or `auth.required`) by combining
 * {@link useRemoteConfig} and {@link useEntitlements}.
 */
export function useAccess(key: string): AccessResult {
  const config = useRemoteConfig();
  const entitlements = useEntitlements();
  return resolveAccess(key, config, entitlements);
}
