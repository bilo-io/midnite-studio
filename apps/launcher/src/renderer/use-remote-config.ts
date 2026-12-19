import { useEffect, useState } from 'react';

import { defaultRemoteConfig, type RemoteConfig } from '@midnite/studio-shared/remote-config';

import type { LauncherBridge } from '../common/bridge';
import { APP_IDS } from '../common/catalog';

const FALLBACK_CONFIG = defaultRemoteConfig({ appIds: APP_IDS });

/**
 * Mirrors main's `remoteConfig` (Phase 157 Theme A) into the launcher renderer,
 * falling back to `defaultRemoteConfig({ appIds: APP_IDS })` until main answers.
 */
export function useRemoteConfig(bridge: Pick<LauncherBridge, 'remoteConfig'>): RemoteConfig {
  const [config, setConfig] = useState<RemoteConfig>(FALLBACK_CONFIG);

  useEffect(() => {
    let live = true;
    const unsubscribe = bridge.remoteConfig.onChanged((next) => {
      if (live) setConfig(next);
    });
    void bridge.remoteConfig
      .get()
      .then((next) => {
        if (live) setConfig(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [bridge]);

  return config;
}
