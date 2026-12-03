/**
 * Knowledge lazy-chunk ceilings — Phase 89 Theme K.
 *
 * Every Knowledge renderer variant (and the view itself) is its own dynamic
 * `import()`, so it lands in its own chunk and costs the boot path nothing. This
 * is the tripwire for the other half of that promise: a variant's own chunk must
 * not quietly swallow a library that should be shared, nor grow without anyone
 * choosing it. Pure functions only, so `knowledge-chunks.test.mjs` runs under bare
 * vitest and `bundle-report.mjs` stays a thin caller.
 *
 * Chunks are found through Vite's manifest, never by globbing a hash pattern: a
 * dynamic entry whose source sits under `frame/src/knowledge/`. Budgets are keyed
 * by that source's basename (`use-cytoscape`), which survives a rehash.
 */
const SRC_MARKER = 'frame/src/knowledge/';

/** `[{ name, file }]` for each Knowledge dynamic entry in a parsed Vite manifest. */
export function knowledgeChunks(manifest) {
  const out = [];
  for (const [src, entry] of Object.entries(manifest)) {
    if (!entry.isDynamicEntry || !src.includes(SRC_MARKER)) continue;
    const base = src.slice(src.lastIndexOf('/') + 1).replace(/\.[cm]?[jt]sx?$/, '');
    // `index` is the view's own entry; name it so the budget key reads as what it is.
    out.push({ name: base === 'index' ? 'knowledge-view' : base, file: entry.file });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Breach lines for measured chunks (`{ name, kb }`) against `budgets.knowledgeChunkKb`.
 * A chunk with no budget is a breach too: a new variant must be baselined on purpose.
 * A budget with no chunk is not (a variant can be retired); `stale` lists those.
 */
export function checkKnowledgeChunks(measured, budget) {
  const breaches = [];
  if (!budget || typeof budget !== 'object') {
    return { breaches: ['budgets.json has no knowledgeChunkKb section'], stale: [] };
  }
  for (const { name, kb } of measured) {
    const limit = budget[name];
    if (typeof limit !== 'number') breaches.push(`Knowledge chunk ${name} ${kb} KB has no budget in knowledgeChunkKb`);
    else if (kb > limit) breaches.push(`Knowledge chunk ${name} ${kb} KB > ${limit} KB`);
  }
  const seen = new Set(measured.map((m) => m.name));
  const stale = Object.keys(budget).filter((k) => !k.startsWith('_') && !seen.has(k));
  return { breaches, stale };
}
