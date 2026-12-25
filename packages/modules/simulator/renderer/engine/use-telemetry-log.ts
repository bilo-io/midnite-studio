import { useCallback, useEffect, useRef } from 'react';

/** Longest run kept: a table cell of this many rows stays quick to draw and to save. */
export const TELEMETRY_LOG_MAX = 1000;

export type TelemetryTable = { columns: string[]; rows: (number | null)[][] };

type Sample = { tick: number; stats: Record<string, number> };

/** `tick` has its own column, and `droppedTicks` is about the worker, not the run. */
const NOT_TELEMETRY = new Set(['tick', 'droppedTicks']);

/** The samples as a table: `tick`, then each stat in the order it first appeared; a value that is not finite is null. */
export function telemetryTable(samples: readonly Sample[]): TelemetryTable {
  const names = [...new Set(samples.flatMap((s) => Object.keys(s.stats)))].filter((n) => !NOT_TELEMETRY.has(n));
  return {
    columns: ['tick', ...names],
    rows: samples.map((s) => [s.tick, ...names.map((n) => (Number.isFinite(s.stats[n]) ? s.stats[n]! : null))]),
  };
}

/**
 * Records a run's stats as they are reported (about ten a second), for "Export run to table" (Phase 158 Theme F).
 * A tick that goes backwards, or a change of `run`, starts a new log. Past `TELEMETRY_LOG_MAX` every other sample
 * is dropped, so a long run keeps its whole length at a coarser step instead of losing its start.
 */
export function useTelemetryLog(run: string, tick: number, stats: Record<string, number>): () => TelemetryTable {
  const log = useRef<{ run: string; samples: Sample[]; stride: number; seen: number }>({ run, samples: [], stride: 1, seen: 0 });
  useEffect(() => {
    const last = log.current.samples.at(-1);
    if (log.current.run !== run || (last !== undefined && tick < last.tick)) log.current = { run, samples: [], stride: 1, seen: 0 };
    const l = log.current;
    if (Object.keys(stats).length === 0) return;
    const newest = l.samples.at(-1);
    if (newest?.tick === tick) {
      newest.stats = stats;
      return;
    }
    l.seen += 1;
    if ((l.seen - 1) % l.stride !== 0) return;
    l.samples.push({ tick, stats });
    if (l.samples.length > TELEMETRY_LOG_MAX) {
      l.samples = l.samples.filter((_, i) => i % 2 === 0);
      l.stride *= 2;
    }
  }, [run, tick, stats]);
  return useCallback(() => telemetryTable(log.current.samples), []);
}
