import { useEffect } from 'react';
import { create } from 'zustand';

import { ANONYMOUS_ENTITLEMENTS, type EntitlementsBridge, type Entitlements } from '@midnite/studio-shared';

import { bridge } from '../bridge';

/**
 * What the signed-in plan unlocks (Phase 156 Theme E), mirrored from main's
 * `entitlements:get` / `entitlements:changed`. Not persisted here: main owns the
 * cache and its offline grace. Until main answers (and with no bridge at all,
 * as under jsdom) it is `ANONYMOUS_ENTITLEMENTS`.
 */
export type EntitlementsState = {
  entitlements: Entitlements;
  /** True once main has answered. */
  loaded: boolean;
  setEntitlements: (entitlements: Entitlements) => void;
};

const anonymous = (): Entitlements => ({ ...ANONYMOUS_ENTITLEMENTS, features: [] });

export const useEntitlementsStore = create<EntitlementsState>()((set) => ({
  entitlements: anonymous(),
  loaded: false,
  setEntitlements: (entitlements) => set({ entitlements, loaded: true }),
}));

let stop: (() => void) | null = null;

/**
 * Reads main's entitlements once and follows its pushes. Idempotent: the first
 * call subscribes, later ones are no-ops until the returned stop runs.
 */
export function startEntitlementsSync(api: EntitlementsBridge | undefined = bridge()?.entitlements): () => void {
  if (stop) return stop;
  if (!api) return () => undefined;
  const { setEntitlements } = useEntitlementsStore.getState();
  const unsubscribe = api.onChanged(setEntitlements);
  void api
    .get()
    .then((answer) => {
      // A push that landed first is newer than this answer.
      if (answer.ok && !useEntitlementsStore.getState().loaded) setEntitlements(answer.value);
    })
    .catch(() => undefined);
  stop = () => {
    unsubscribe();
    stop = null;
  };
  return stop;
}

/** The current entitlements. A hook; starts the sync on first use. */
export function useEntitlements(): Entitlements {
  useEffect(() => {
    startEntitlementsSync();
  }, []);
  return useEntitlementsStore((state) => state.entitlements);
}
