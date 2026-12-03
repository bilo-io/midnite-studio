import { useEffect } from 'react';

import { KNOWLEDGE_GRAPH_MARKS, knowledgeVariantMarkName } from '@midnite/studio-shared';

import { markValueOnce, perfActive } from '../lib/perf';

/**
 * Per-variant measurement behind `MSTUDIO_PERF=1` (Phase 89 Theme J): time to first paint, frame
 * rate and JS heap for the variant on screen, sent over the existing perf channel for
 * `scripts/perf/knowledge-variants.mjs` to read. With the flag unset `perfActive()` is false and
 * the hook's effect returns before scheduling anything.
 *
 * The clock starts when the canvas renders the variant (so the lazy chunk load is inside the
 * number) and the first paint is the second animation frame after that. The frame rate is counted
 * over a fixed window after it, with the graph idle: it measures the cost of drawing the scene, not
 * of any interaction. A blurred window throttles requestAnimationFrame, so it is not measured at all
 * (the runner then reports the mark as missing rather than a throttled number).
 */
export const FPS_WINDOW_MS = 2_000;

export type VariantPerfEnv = {
  now: () => number;
  /** `requestAnimationFrame`; returns a cancel function. */
  raf: (cb: () => void) => () => void;
  /** JS heap in KB, or null where the engine cannot say. */
  heapKb: () => number | null;
  hidden: () => boolean;
  report: (name: string, value: number) => void;
};

export function measureVariant(
  variantId: string,
  counts: { nodes: number; edges: number },
  env: VariantPerfEnv,
  windowMs: number = FPS_WINDOW_MS,
): () => void {
  let cancelFrame: () => void = () => {};
  let cancelled = false;
  const t0 = env.now();

  env.report(KNOWLEDGE_GRAPH_MARKS.nodes, counts.nodes);
  env.report(KNOWLEDGE_GRAPH_MARKS.edges, counts.edges);

  const finish = (frames: number, windowStart: number) => {
    const elapsed = env.now() - windowStart;
    if (!env.hidden() && elapsed > 0) {
      env.report(knowledgeVariantMarkName(variantId, 'fps'), (frames * 1000) / elapsed);
      const heap = env.heapKb();
      if (heap !== null) env.report(knowledgeVariantMarkName(variantId, 'heap'), heap);
    }
  };

  const count = (frames: number, windowStart: number) => {
    cancelFrame = env.raf(() => {
      if (cancelled) return;
      const next = frames + 1;
      if (env.now() - windowStart >= windowMs) finish(next, windowStart);
      else count(next, windowStart);
    });
  };

  cancelFrame = env.raf(() => {
    cancelFrame = env.raf(() => {
      if (cancelled) return;
      const first = env.now();
      env.report(knowledgeVariantMarkName(variantId, 'ttfp'), first - t0);
      count(0, first);
    });
  });

  return () => {
    cancelled = true;
    cancelFrame();
  };
}

function browserEnv(): VariantPerfEnv {
  return {
    now: () => performance.now(),
    raf: (cb) => {
      const id = requestAnimationFrame(cb);
      return () => cancelAnimationFrame(id);
    },
    heapKb: () => {
      // Chromium-only and non-standard, which is fine: this is the packaged Electron renderer.
      const mem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
      return typeof mem?.usedJSHeapSize === 'number' ? Math.round(mem.usedJSHeapSize / 1024) : null;
    },
    hidden: () => document.hidden,
    report: markValueOnce,
  };
}

/** Measure whichever variant is mounted; a variant switch cancels the old window and starts a new one. */
export function useKnowledgeVariantPerf(variantId: string, nodes: number, edges: number): void {
  useEffect(() => {
    if (!perfActive()) return;
    return measureVariant(variantId, { nodes, edges }, browserEnv());
    // Counts are read at start only: a filter keystroke must not restart the measurement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantId]);
}
