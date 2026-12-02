import { useCallback, useEffect, useRef, useState } from 'react';

import { runComparison, type ComparisonCell, type ComparisonTarget, type TargetRunner } from './run';

/** How often streamed text re-renders the matrix: deltas arrive far faster than anyone reads. */
const FLUSH_MS = 60;

export interface ComparisonState {
  /** The targets of the current (or last) run, in matrix order. */
  targets: ComparisonTarget[];
  cells: ComparisonCell[];
  running: boolean;
  /** Start a run. Ignored while one is in flight. */
  start: (targets: ComparisonTarget[], prompt: string) => void;
  /** Cancel every running model and skip the queued ones. */
  cancel: () => void;
}

/**
 * One comparison run's state (Phase 110 Theme F). Only `start` sends anything. Unmounting — closing the
 * panel, leaving the view — aborts whatever is still running.
 */
export function useComparison(runner: TargetRunner): ComparisonState {
  const [targets, setTargets] = useState<ComparisonTarget[]>([]);
  const [cells, setCells] = useState<ComparisonCell[]>([]);
  const [running, setRunning] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const latest = useRef<ComparisonCell[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);

  const flush = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (mounted.current) setCells(latest.current);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  const start = useCallback(
    (picked: ComparisonTarget[], prompt: string) => {
      // A confirm answered after the panel closed must not start a run nothing could cancel.
      if (controller.current || !mounted.current) return;
      const ac = new AbortController();
      controller.current = ac;
      setTargets(picked);
      setRunning(true);
      void runComparison({
        targets: picked,
        prompt,
        runner,
        signal: ac.signal,
        onUpdate: (next) => {
          latest.current = next;
          if (mounted.current && timer.current === null) timer.current = setTimeout(flush, FLUSH_MS);
        },
      }).then((final) => {
        latest.current = final;
        flush();
        if (controller.current === ac) controller.current = null;
        if (mounted.current) setRunning(false);
      });
    },
    [runner, flush],
  );

  const cancel = useCallback(() => controller.current?.abort(), []);

  return { targets, cells, running, start, cancel };
}
