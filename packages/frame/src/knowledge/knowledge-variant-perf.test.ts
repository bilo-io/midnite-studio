import { describe, expect, it } from 'vitest';

import { measureVariant, type VariantPerfEnv } from './knowledge-variant-perf';

/** A manual clock and frame queue: each `tick(ms)` advances time and fires one queued frame. */
function fakeEnv(opts: { heap?: number | null; hidden?: boolean } = {}) {
  let t = 100;
  const queue: Array<() => void> = [];
  const reports: Array<[string, number]> = [];
  const env: VariantPerfEnv = {
    now: () => t,
    raf: (cb) => {
      queue.push(cb);
      return () => {
        const i = queue.indexOf(cb);
        if (i >= 0) queue.splice(i, 1);
      };
    },
    heapKb: () => (opts.heap === undefined ? 2048 : opts.heap),
    hidden: () => opts.hidden ?? false,
    report: (n, v) => reports.push([n, v]),
  };
  const tick = (ms: number) => {
    t += ms;
    queue.shift()?.();
  };
  return { env, tick, reports, pending: () => queue.length };
}

describe('measureVariant (Phase 89 Theme J)', () => {
  it('reports the graph size, ttfp at the second frame, then fps and heap over the window', () => {
    const { env, tick, reports } = fakeEnv();
    measureVariant('atlas', { nodes: 10, edges: 20 }, env, 100);
    tick(10); // frame 1
    tick(15); // frame 2 -> ttfp = 25
    for (let i = 0; i < 10; i++) tick(10); // 10 frames, 100 ms
    const byName = Object.fromEntries(reports);
    expect(byName['knowledge-graph-nodes']).toBe(10);
    expect(byName['knowledge-graph-edges']).toBe(20);
    expect(byName['knowledge-atlas-ttfp']).toBe(25);
    expect(byName['knowledge-atlas-fps']).toBeCloseTo(100, 5);
    expect(byName['knowledge-atlas-heap']).toBe(2048);
  });

  it('cancelling stops everything: no ttfp, no fps', () => {
    const { env, tick, reports, pending } = fakeEnv();
    const cancel = measureVariant('orbit', { nodes: 1, edges: 1 }, env, 100);
    tick(10);
    cancel();
    expect(pending()).toBe(0);
    tick(10);
    expect(reports.map(([n]) => n)).toEqual(['knowledge-graph-nodes', 'knowledge-graph-edges']);
  });

  it('reports no fps or heap for a blurred window, whose frames are throttled', () => {
    const { env, tick, reports } = fakeEnv({ hidden: true });
    measureVariant('atlas', { nodes: 1, edges: 1 }, env, 50);
    for (let i = 0; i < 10; i++) tick(10);
    expect(reports.map(([n]) => n)).toEqual([
      'knowledge-graph-nodes',
      'knowledge-graph-edges',
      'knowledge-atlas-ttfp',
    ]);
  });

  it('omits heap where the engine cannot report it', () => {
    const { env, tick, reports } = fakeEnv({ heap: null });
    measureVariant('atlas', { nodes: 1, edges: 1 }, env, 20);
    for (let i = 0; i < 6; i++) tick(10);
    expect(reports.some(([n]) => n.endsWith('-fps'))).toBe(true);
    expect(reports.some(([n]) => n.endsWith('-heap'))).toBe(false);
  });
});
