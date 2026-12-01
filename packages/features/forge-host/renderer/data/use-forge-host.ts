import { useCallback, useEffect, useState } from 'react';

import { bridge } from '@midnite/studio-frame';
import type { ForgeHostBridge, GitOpResult } from '@midnite/studio-shared';

/** The forge-host bridge, or `undefined` in a host that does not mount forge-host's main half. */
export const forgeHostBridge = (): ForgeHostBridge | undefined => bridge()?.forgeHost;

/** A `{ ok: false }` (or a missing bridge) becomes an `Error`, so a view has one failure branch. */
export function unwrap<T>(res: GitOpResult<T> | GitOpResult | undefined): T {
  if (res === undefined) throw new Error('Midnite Git’s host is not available in this app.');
  if (!res.ok) throw new Error(res.kind === 'error' ? res.message : 'Conflict');
  return (res as { value: T }).value;
}

export type Loaded<T> = { data: T | null; error: string | null; loading: boolean; reload: () => void };

/** One read over the bridge, re-run by `reload`. A result that lands after unmount is dropped. */
export function useForgeHostRead<T>(read: (b: ForgeHostBridge | undefined) => Promise<GitOpResult<T>> | undefined): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    // A host without the bridge reads as `undefined`, which `unwrap` turns into the view's error.
    Promise.resolve(read(forgeHostBridge()))
      .then((res) => unwrap<T>(res))
      .then(
        (data) => live && setState({ data, error: null, loading: false }),
        // A failed re-read keeps the last good data on screen beside the error.
        (error: unknown) => live && setState((s) => ({ data: s.data, error: error instanceof Error ? error.message : String(error), loading: false })),
      );
    return () => {
      live = false;
    };
    // `read` is a module-level function at every call site; `tick` is the reload trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}
