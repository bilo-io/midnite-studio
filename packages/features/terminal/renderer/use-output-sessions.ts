import { useEffect, useRef } from 'react';

import { bridge } from '@midnite/studio-frame';

import { useTerminalStore } from './terminal-store';

/**
 * Follows the read-only output tabs main opens (a Guardian action's live run). Mounted for the window's life, so a
 * run started with the terminal closed is still adopted. `reveal` brings a newly opened one into view; tabs that
 * were already open when the window loaded are adopted without moving the user anywhere.
 */
export function useOutputSessions(reveal: (sessionId: string) => void): void {
  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  useEffect(() => {
    const output = bridge()?.terminal?.output;
    if (!output) return undefined;
    const store = useTerminalStore.getState;
    let live = true;
    // Listening first, listing second: a run that ends in between is caught by one or the other.
    const offOpened = output.onOpened(({ session }) => {
      store().adoptOutput(session, null);
      revealRef.current(session.id);
    });
    // An end can overtake the list that still calls the run live; remembered so adoption gets it right.
    const seen = new Map<string, { ok: boolean }>();
    const offEnded = output.onEnded(({ sessionId, ok }) => {
      if (live) seen.set(sessionId, { ok });
      store().endOutput(sessionId, ok);
    });
    void output
      .list()
      .then(({ outputs }) => {
        if (!live) return;
        for (const { session, ended } of outputs) {
          const end = ended ?? seen.get(session.id) ?? null;
          store().adoptOutput(session, end);
          // Already adopted by an earlier mount, and ended while nothing listened.
          if (end) store().endOutput(session.id, end.ok);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
      offOpened();
      offEnded();
    };
  }, []);
}
