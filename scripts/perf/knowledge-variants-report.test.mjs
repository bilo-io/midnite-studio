import { describe, expect, it } from 'vitest';

import {
  buildReport,
  collectSample,
  deriveLimits,
  formatTable,
  medianOf,
  mergeSection,
  summariseVariant,
  writeBudgetsText,
} from './knowledge-variants-report.mjs';

const markName = (id, m) => `knowledge-${id}-${m}`;
const graphMarks = { nodes: 'knowledge-graph-nodes', edges: 'knowledge-graph-edges' };

describe('medianOf', () => {
  it('takes the middle, averages an even count, keeps one decimal, and is null when empty', () => {
    expect(medianOf([5, 1, 3])).toBe(3);
    expect(medianOf([1, 2])).toBe(1.5);
    expect(medianOf([59.94, 60.01, 30])).toBe(59.9);
    expect(medianOf([])).toBeNull();
  });
});

describe('collectSample', () => {
  it('reads one variant\'s marks and the graph size', () => {
    const marks = new Map([
      ['knowledge-atlas-ttfp', 410],
      ['knowledge-atlas-fps', 58],
      ['knowledge-atlas-heap', 90_000],
      ['knowledge-graph-nodes', 15_292],
      ['knowledge-graph-edges', 37_036],
      ['knowledge-orbit-ttfp', 1],
    ]);
    expect(collectSample(marks, 'atlas', markName, graphMarks)).toEqual({
      sample: { ttfpMs: 410, fps: 58, heapKb: 90_000, nodes: 15_292, edges: 37_036 },
      missing: [],
    });
  });

  it('names what never arrived rather than guessing it', () => {
    const marks = new Map([['knowledge-atlas-ttfp', 410]]);
    const { missing } = collectSample(marks, 'atlas', markName, graphMarks);
    expect(missing).toEqual(['fps', 'heapKb', 'nodes', 'edges']);
  });
});

describe('summariseVariant / buildReport', () => {
  const s = (ttfpMs, fps, heapKb) => ({ ttfpMs, fps, heapKb, nodes: 100, edges: 200 });

  it('medians each metric across runs and ignores runs that lacked it', () => {
    const sum = summariseVariant([s(100, 60, 10), s(300, 30, 30), s(200, 45, 20), { ttfpMs: null, fps: null, heapKb: null, nodes: 100, edges: 200 }]);
    expect(sum).toMatchObject({ runs: 4, ttfpMs: 200, fps: 45, heapKb: 20 });
  });

  it('leaves a never-measured metric null, not zero', () => {
    expect(summariseVariant([]).ttfpMs).toBeNull();
  });

  it('shapes the report with the injected timestamp and failed runs', () => {
    const r = buildReport({
      variants: [{ id: 'atlas', samples: [s(1, 2, 3)], failedRuns: 1 }],
      runs: 2,
      generatedAt: '2026-12-03T00:00:00.000Z',
      windowMs: 2000,
    });
    expect(r).toMatchObject({ schema: 1, runs: 2, fpsWindowMs: 2000, generatedAt: '2026-12-03T00:00:00.000Z' });
    expect(r.variants[0]).toMatchObject({ id: 'atlas', failedRuns: 1, ttfpMs: 1 });
  });
});

const report = (variants) => ({ variants });
const v = (id, nodes, ttfpMs, fps, heapKb) => ({ id, nodes, edges: nodes * 2, ttfpMs, fps, heapKb, runs: 3 });

describe('mergeSection', () => {
  it('adds, replaces the same size, keeps others and sorts by size; skips incomplete variants', () => {
    const first = mergeSection({}, report([v('atlas', 500, 1, 60, 5), v('orbit', 500, null, 60, 5)]));
    expect(Object.keys(first)).toEqual(['atlas']);
    const second = mergeSection(first, report([v('atlas', 100, 1, 60, 5), v('atlas', 500, 9, 50, 6)]));
    expect(second.atlas.map((e) => [e.nodes, e.ttfpMs])).toEqual([
      [100, 1],
      [500, 9],
    ]);
  });
});

describe('writeBudgetsText', () => {
  const base = '{\n  "_": "note",\n  "entryKb": 1520,\n  "guardSweep": { "warmMs": 1 }\n}\n';

  it('appends the section and leaves every other line byte-identical', () => {
    const out = writeBudgetsText(base, report([v('atlas', 100, 1, 60, 5)]));
    const parsed = JSON.parse(out);
    expect(parsed.knowledgeVariants.atlas[0]).toMatchObject({ nodes: 100, heapKb: 5 });
    expect(parsed.guardSweep).toEqual({ warmMs: 1 });
    expect(out.startsWith('{\n  "_": "note",\n  "entryKb": 1520,\n  "guardSweep": { "warmMs": 1 },\n')).toBe(true);
  });

  it('replaces its own section on a second write instead of duplicating it', () => {
    const once = writeBudgetsText(base, report([v('atlas', 100, 1, 60, 5)]));
    const twice = writeBudgetsText(once, report([v('atlas', 200, 2, 50, 6), v('orbit', 200, 3, 40, 7)]));
    const parsed = JSON.parse(twice);
    expect(parsed.knowledgeVariants.atlas.map((e) => e.nodes)).toEqual([100, 200]);
    expect(Object.keys(parsed.knowledgeVariants)).toEqual(['atlas', 'orbit']);
    expect(twice.match(/"knowledgeVariants":/g)).toHaveLength(1);
  });

  it('keeps keys that come after the section when it is rewritten in the middle', () => {
    const once = writeBudgetsText(base, report([v('atlas', 100, 1, 60, 5)]));
    const moved = once.replace(/\n\}\n$/, ',\n  "after": 1\n}\n');
    const out = writeBudgetsText(moved, report([v('atlas', 100, 7, 60, 5)]));
    expect(JSON.parse(out).after).toBe(1);
    expect(JSON.parse(out).knowledgeVariants.atlas[0].ttfpMs).toBe(7);
  });
});

describe('deriveLimits', () => {
  const th = { maxTtfpMs: 1000, minFps: 30, maxHeapKb: 1000 };

  it('refuses to run without thresholds: it assumes none', () => {
    expect(() => deriveLimits({}, {})).toThrow(/no thresholds/);
  });

  it('limits at the largest passing size when a larger one fails', () => {
    const section = { atlas: [v('x', 100, 100, 60, 100), v('x', 1000, 900, 40, 900), v('x', 5000, 4000, 8, 900)].map(({ nodes, edges, ttfpMs, fps, heapKb }) => ({ nodes, edges, ttfpMs, fps, heapKb })) };
    expect(deriveLimits(section, th).atlas).toEqual({ verdict: 'limited', maxNodes: 1000, maxEdges: 2000 });
  });

  it('declares no limit when everything measured passes, and says up to where', () => {
    const section = { atlas: [{ nodes: 100, edges: 200, ttfpMs: 1, fps: 60, heapKb: 1 }] };
    expect(deriveLimits(section, th).atlas).toEqual({ verdict: 'unlimited-within-measured', measuredUpTo: 100 });
  });

  it('flags a variant that fails even the smallest size', () => {
    const section = { atlas: [{ nodes: 100, edges: 200, ttfpMs: 5000, fps: 60, heapKb: 1 }] };
    expect(deriveLimits(section, th).atlas).toEqual({ verdict: 'fails-all', smallestMeasured: 100 });
  });
});

describe('formatTable', () => {
  it('prints n/a for what was never measured', () => {
    const t = formatTable({ variants: [{ id: 'atlas', runs: 2, failedRuns: 1, nodes: null, edges: null, ttfpMs: null, fps: null, heapKb: null }] });
    expect(t).toContain('n/a');
    expect(t).toContain('2 (+1 failed)');
  });
});
