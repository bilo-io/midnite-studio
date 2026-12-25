import { useEffect, useRef } from 'react';
import { createStore, useStore } from 'zustand';

import type { SimKind, SimScenarioId } from '@midnite/studio-shared';

/**
 * Two signals between Simulator's own surfaces (Phase 158 Theme F). They live in the module because a host mounts
 * the pane and the embedded cards apart from each other.
 */

/** A scenario a host asked Simulator to open; the matching view's scenario panel takes it. */
export type ScenarioRequest = { id: SimScenarioId; kind: SimKind };

const requests = createStore<{ request: ScenarioRequest | null }>(() => ({ request: null }));

/** Asks for a saved scenario to be opened. The host also switches to `simViewForKind(kind)`; either order works. */
export function requestScenario(request: ScenarioRequest): void {
  requests.setState({ request });
}

/** The scenario waiting to be opened, or null. */
export const useScenarioRequest = (): ScenarioRequest | null => useStore(requests, (s) => s.request);

/** Marks the waiting request as taken. */
export const clearScenarioRequest = (): void => requests.setState({ request: null });

const listeners = new Set<() => void>();

/** Called after a scenario is saved, renamed or removed. */
export function scenariosChanged(): void {
  for (const listener of [...listeners]) listener();
}

/** Runs `listener` after any scenario change, while mounted. */
export function useOnScenariosChanged(listener: () => void): void {
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => {
    const run = () => latest.current();
    listeners.add(run);
    return () => void listeners.delete(run);
  }, []);
}
