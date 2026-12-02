// Layer: vitest (Phase 82) — pure schemas and clamps, no browser capability needed.
import { describe, expect, it } from 'vitest';

import {
  KNOWLEDGE_FIND_MAX_LIMIT,
  KNOWLEDGE_GRAPH_MISSING_MESSAGE,
  KNOWLEDGE_NEIGHBOURS_MAX_LIMIT,
  KnowledgeFindInputSchema,
  KnowledgeNeighboursInputSchema,
  clampKnowledgeFindLimit,
  clampKnowledgeNeighbours,
} from './knowledge-mcp';
import { MCP_TOOLS } from './mcp';

describe('knowledge.* clamps', () => {
  it('clamps an over-large limit and depth whatever the caller asks', () => {
    expect(clampKnowledgeFindLimit(undefined)).toBe(20);
    expect(clampKnowledgeFindLimit(10_000)).toBe(KNOWLEDGE_FIND_MAX_LIMIT);
    expect(clampKnowledgeNeighbours({ depth: 9, limit: 10_000 })).toEqual({
      depth: 2,
      limit: KNOWLEDGE_NEIGHBOURS_MAX_LIMIT,
      maxLinks: 1000,
    });
    expect(clampKnowledgeNeighbours({})).toMatchObject({ depth: 1, limit: 50 });
  });

  it('the input schemas refuse what the clamp would cut, rather than silently passing it on', () => {
    expect(KnowledgeFindInputSchema.safeParse({ repoPath: '/r', query: 'x', limit: 101 }).success).toBe(false);
    expect(KnowledgeFindInputSchema.safeParse({ repoPath: '/r', query: '   ' }).success).toBe(false);
    expect(KnowledgeNeighboursInputSchema.safeParse({ repoPath: '/r', nodeId: 'a', depth: 3 }).success).toBe(false);
  });

  it('both tools are read-only, and the missing-graph hint names the fix without running it', () => {
    expect(MCP_TOOLS['knowledge.find'].readOnly).toBe(true);
    expect(MCP_TOOLS['knowledge.neighbours'].readOnly).toBe(true);
    expect(KNOWLEDGE_GRAPH_MISSING_MESSAGE).toContain('graphify update .');
    expect(MCP_TOOLS['knowledge.find'].description).toContain('graphify query');
    expect(MCP_TOOLS['knowledge.neighbours'].description).toContain('graphify query');
  });

  it('the node payload carries source_location (off the raw graph) and no other path field', () => {
    const shape = MCP_TOOLS['knowledge.find'].output.shape.nodes.element.shape;
    expect(Object.keys(shape).sort()).toEqual(['community_name', 'id', 'label', 'source_file', 'source_location']);
  });
});
