import { describe, expect, it } from 'vitest';

import { checkKnowledgeChunks, knowledgeChunks } from './knowledge-chunks.mjs';

const manifest = {
  '../frame/src/knowledge/index.ts': { file: 'assets/index-a.js', isDynamicEntry: true },
  '../frame/src/knowledge/variants/use-cytoscape.tsx': { file: 'assets/use-cytoscape-b.js', isDynamicEntry: true },
  '../frame/src/knowledge/use-sigma-graph.tsx': { file: 'assets/use-sigma-graph-c.js', isDynamicEntry: true },
  '../frame/src/knowledge/helper.ts': { file: 'assets/helper-d.js' },
  '../frame/src/other/lazy.tsx': { file: 'assets/lazy-e.js', isDynamicEntry: true },
  'src/main.tsx': { file: 'assets/index-f.js', isEntry: true },
};

describe('knowledgeChunks', () => {
  it('picks only dynamic entries under frame/src/knowledge, keyed by source basename', () => {
    expect(knowledgeChunks(manifest)).toEqual([
      { name: 'knowledge-view', file: 'assets/index-a.js' },
      { name: 'use-cytoscape', file: 'assets/use-cytoscape-b.js' },
      { name: 'use-sigma-graph', file: 'assets/use-sigma-graph-c.js' },
    ]);
  });
});

describe('checkKnowledgeChunks', () => {
  const budget = { _note: 'x', 'use-sigma-graph': 200, 'use-retired': 50 };

  it('passes at or under the ceiling and reports a stale budget', () => {
    const r = checkKnowledgeChunks([{ name: 'use-sigma-graph', kb: 200 }], budget);
    expect(r.breaches).toEqual([]);
    expect(r.stale).toEqual(['use-retired']);
  });

  it('breaches over the ceiling', () => {
    const r = checkKnowledgeChunks([{ name: 'use-sigma-graph', kb: 200.1 }], budget);
    expect(r.breaches).toEqual(['Knowledge chunk use-sigma-graph 200.1 KB > 200 KB']);
  });

  it('breaches a chunk with no budget, and a missing section', () => {
    expect(checkKnowledgeChunks([{ name: 'use-new', kb: 1 }], budget).breaches).toHaveLength(1);
    expect(checkKnowledgeChunks([], undefined).breaches).toHaveLength(1);
  });
});
