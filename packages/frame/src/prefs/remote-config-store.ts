import { useEffect } from 'react';
import { create } from 'zustand';

import { DEFAULT_REMOTE_CONFIG, type RemoteConfig, type RemoteConfigBridge } from '@midnite/studio-shared';

import { bridge } from '../bridge';

/**
 * Remote config (Phase 157 Theme A), mirrored from main's `remote-config:get`
 * / `remote-config:changed`. Not persisted here: main owns the disk cache and
 * hourly polling. Until main answers (and with no bridge at all, as under
 * jsdom) it is `DEFAULT_REMOTE_CONFIG`.
 */
export type RemoteConfigState = {
  config: RemoteConfig;
  /** True once main has answered. */
  loaded: boolean;
  setConfig: (config: RemoteConfig) => void;
};

const initialConfig = (): RemoteConfig => ({
  ...DEFAULT_REMOTE_CONFIG,
  flags: { ...DEFAULT_REMOTE_CONFIG.flags },
  banners: [...DEFAULT_REMOTE_CONFIG.banners],
  ads: { ...DEFAULT_REMOTE_CONFIG.ads },
});

export const useRemoteConfigStore = create<RemoteConfigState>()((set) => ({
  config: initialConfig(),
  loaded: false,
  setConfig: (config) => set({ config, loaded: true }),
}));

let stop: (() => void) | null = null;

/**
 * Reads main's remote config once and follows its pushes. Idempotent: the
 * first call subscribes, later ones are no-ops until the returned stop runs.
 */
export function startRemoteConfigSync(api: RemoteConfigBridge | undefined = bridge()?.remoteConfig): () => void {
  if (stop) return stop;
  if (!api) return () => undefined;
  const { setConfig } = useRemoteConfigStore.getState();
  const unsubscribe = api.onChanged(setConfig);
  void api
    .get()
    .then((config) => {
      // A push that landed first is newer than this answer.
      if (!useRemoteConfigStore.getState().loaded) setConfig(config);
    })
    .catch(() => undefined);
  stop = () => {
    unsubscribe();
    stop = null;
  };
  return stop;
}

/** The current remote config. A hook; starts the sync on first use. */
export function useRemoteConfig(): RemoteConfig {
  useEffect(() => {
    startRemoteConfigSync();
  }, []);
  return useRemoteConfigStore((state) => state.config);
}
