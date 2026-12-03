/**
 * The pure half of `knowledge-variants.mjs` (Phase 89 Theme J): sample collection, the median over
 * `--runs`, the report shape, the `budgets.json` merge and the limit derivation. No Electron, no
 * filesystem, no clock, so every rule here is unit-tested without launching anything.
 *
 * Mark names come in as arguments (read from the `shared` build by the runner), never restated.
 */

/** Median that keeps one decimal, because fps is not an integer count the way milliseconds are. */
export function medianOf(nums) {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const m = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(m * 10) / 10;
}

/**
 * One launch's marks → one sample, or `missing` naming what never arrived.
 * `markName(id, metric)` is shared's `knowledgeVariantMarkName`; `graphMarks` is `KNOWLEDGE_GRAPH_MARKS`.
 */
export function collectSample(marks, variantId, markName, graphMarks) {
  const get = (name) => (marks.has(name) ? marks.get(name) : null);
  const sample = {
    ttfpMs: get(markName(variantId, 'ttfp')),
    fps: get(markName(variantId, 'fps')),
    heapKb: get(markName(variantId, 'heap')),
    nodes: get(graphMarks.nodes),
    edges: get(graphMarks.edges),
  };
  const missing = Object.entries(sample)
    .filter(([, v]) => v === null)
    .map(([k]) => k);
  return { sample, missing };
}

/**
 * Per-variant medians over the runs that produced them. A metric with no value in any run stays
 * `null`: the report says "never measured", it does not substitute zero.
 */
export function summariseVariant(samples) {
  const med = (key) => medianOf(samples.map((s) => s[key]).filter((v) => typeof v === 'number'));
  return {
    runs: samples.length,
    nodes: med('nodes'),
    edges: med('edges'),
    ttfpMs: med('ttfpMs'),
    fps: med('fps'),
    heapKb: med('heapKb'),
  };
}

/** `variants`: `[{ id, samples: [sample...], failedRuns }]`. `generatedAt` is injected, never read here. */
export function buildReport({ variants, runs, generatedAt, windowMs }) {
  return {
    schema: 1,
    generatedAt,
    runs,
    fpsWindowMs: windowMs ?? null,
    variants: variants.map((v) => ({
      id: v.id,
      failedRuns: v.failedRuns ?? 0,
      ...summariseVariant(v.samples),
    })),
  };
}

const SECTION_KEY = 'knowledgeVariants';
const SECTION_NOTE =
  'Phase 89 Theme J. Per-variant medians from scripts/perf/knowledge-variants.mjs --write-budgets, one entry per graph size measured. ' +
  'Numbers only: no limit is declared from them here; maxNodes/maxEdges live on the variant registry.';

/** Fold a report into the section: one entry per (variant, node count), replaced when re-measured, sorted by size. */
export function mergeSection(existing, report) {
  const next = {};
  for (const [id, entries] of Object.entries(existing ?? {})) {
    if (id !== '_' && Array.isArray(entries)) next[id] = [...entries];
  }
  for (const v of report.variants) {
    if (v.nodes === null || v.ttfpMs === null || v.fps === null || v.heapKb === null) continue;
    const entry = { nodes: v.nodes, edges: v.edges, ttfpMs: v.ttfpMs, fps: v.fps, heapKb: v.heapKb, runs: v.runs };
    const list = (next[v.id] ?? []).filter((e) => e.nodes !== entry.nodes);
    list.push(entry);
    list.sort((a, b) => a.nodes - b.nodes);
    next[v.id] = list;
  }
  return next;
}

/**
 * Write the section into `budgets.json` TEXT, leaving every other byte alone. Re-serialising the
 * whole file would reflow its hand-formatted one-line objects and bury the change in a diff.
 * The section is always emitted multi-line at two-space indent, so it is found and replaced by line.
 */
export function writeBudgetsText(text, report) {
  const parsed = JSON.parse(text);
  const section = mergeSection(parsed[SECTION_KEY], report);
  const block = renderSection(section);

  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`  "${SECTION_KEY}":`));
  if (start >= 0) {
    let end = start;
    while (end < lines.length && !/^ {2}\},?$/.test(lines[end])) end += 1;
    const trailing = lines[end].endsWith(',') ? ',' : '';
    const noteIdx = start > 0 && lines[start - 1].startsWith(`  "_${SECTION_KEY}":`) ? start - 1 : start;
    lines.splice(noteIdx, end - noteIdx + 1, ...block.split('\n').map((l, i, a) => (i === a.length - 1 ? l + trailing : l)));
    return lines.join('\n');
  }
  const close = lines.lastIndexOf('}');
  if (close < 0) throw new Error('budgets.json has no closing brace');
  let prev = close - 1;
  while (prev >= 0 && lines[prev].trim() === '') prev -= 1;
  if (!lines[prev].trimEnd().endsWith(',') && !lines[prev].trimEnd().endsWith('{')) lines[prev] += ',';
  lines.splice(close, 0, '', ...block.split('\n'));
  return lines.join('\n');
}

function renderSection(section) {
  const ids = Object.keys(section);
  const body = ids.map((id, i) => {
    const rows = section[id].map(
      (e, j) => `      ${JSON.stringify(e)}${j === section[id].length - 1 ? '' : ','}`,
    );
    return `    ${JSON.stringify(id)}: [\n${rows.join('\n')}\n    ]${i === ids.length - 1 ? '' : ','}`;
  });
  return [
    `  "_${SECTION_KEY}": ${JSON.stringify(SECTION_NOTE)},`,
    `  "${SECTION_KEY}": {`,
    ...body,
    '  }',
  ].join('\n');
}

/**
 * `maxNodes` / `maxEdges` per variant, derived from the measured section against thresholds the
 * caller supplies. There are NO default thresholds: what counts as acceptable is the human's call,
 * and a helper that carried its own would be declaring limits through the back door.
 *
 * The limit is the largest measured size that still passes, and only when a larger measured size
 * fails; a variant that passes everywhere it was measured is `unlimited-within-measured` (nothing
 * says what happens above the largest size seen), and one failing even the smallest is `fails-all`.
 */
export function deriveLimits(section, thresholds) {
  const { maxTtfpMs, minFps, maxHeapKb } = thresholds ?? {};
  if (![maxTtfpMs, minFps, maxHeapKb].every((n) => typeof n === 'number')) {
    throw new Error('deriveLimits needs maxTtfpMs, minFps and maxHeapKb: no thresholds are assumed');
  }
  const passes = (e) => e.ttfpMs <= maxTtfpMs && e.fps >= minFps && e.heapKb <= maxHeapKb;
  const out = {};
  for (const [id, entries] of Object.entries(section ?? {})) {
    if (id === '_' || !Array.isArray(entries) || entries.length === 0) continue;
    const sorted = [...entries].sort((a, b) => a.nodes - b.nodes);
    const firstFail = sorted.findIndex((e) => !passes(e));
    if (firstFail === -1) out[id] = { verdict: 'unlimited-within-measured', measuredUpTo: sorted.at(-1).nodes };
    else if (firstFail === 0) out[id] = { verdict: 'fails-all', smallestMeasured: sorted[0].nodes };
    else {
      const last = sorted[firstFail - 1];
      out[id] = { verdict: 'limited', maxNodes: last.nodes, maxEdges: last.edges };
    }
  }
  return out;
}

/** The report as a terminal table. */
export function formatTable(report) {
  const f = (v, d = 0) => (v === null ? 'n/a' : v.toFixed(d));
  const rows = report.variants.map((v) =>
    [v.id, f(v.nodes), f(v.edges), f(v.ttfpMs), f(v.fps, 1), f(v.heapKb), `${v.runs}${v.failedRuns ? ` (+${v.failedRuns} failed)` : ''}`],
  );
  const head = ['variant', 'nodes', 'edges', 'ttfp ms', 'fps', 'heap KB', 'runs'];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => c.padEnd(widths[i])).join('  ');
  return [line(head), ...rows.map(line)].join('\n');
}
