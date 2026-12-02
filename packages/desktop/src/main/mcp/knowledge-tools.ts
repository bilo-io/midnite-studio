import { findNodes, neighbourhood } from '@midnite/studio-knowledge';
import {
  clampKnowledgeFindLimit,
  clampKnowledgeNeighbours,
  KNOWLEDGE_GRAPH_MISSING_MESSAGE,
  type McpToolInput,
  type McpToolOutput,
} from '@midnite/studio-shared';

import { countCommitsBehindHead, loadAgentGraph } from '../knowledge/agent-graph';
import { McpToolError } from './errors';
import { resolveRegisteredRepo } from './tools';

/**
 * `knowledge.find` / `knowledge.neighbours` (Phase 94 Theme G) — the repo's graphify graph for an agent.
 *
 * Both resolve `repoPath` through `resolveRegisteredRepo` like every Phase 57 repo read (a path the app
 * has not opened is refused, symlinks compared by realpath), read the graph through main's cached
 * index (`knowledge/agent-graph.ts`, over `@midnite/studio-knowledge`'s `readGraph`), and never run
 * graphify. Neither touches the write queue. Ungated by design: `knowledge-mcp.ts` records why.
 *
 * Note the asymmetry with the Knowledge view: its payload is the lean projection, which drops
 * `source_location`; these answer from the raw graph's fields, because a `file:line` is what an agent
 * most needs. Do not route these through `projectGraph`.
 */

async function graphFor(repoPath: string) {
  const resolved = await resolveRegisteredRepo(repoPath);
  if (!resolved.ok) throw resolved.error;
  const { repoRoot, mainRoot } = resolved.repo;
  const loaded = await loadAgentGraph(repoRoot, mainRoot);
  if (!loaded.ok) {
    if (loaded.kind === 'absent') throw new McpToolError('not-found', KNOWLEDGE_GRAPH_MISSING_MESSAGE);
    throw new McpToolError('error', loaded.message);
  }
  // Against the checkout the agent named, even when the graph came from its main worktree: worktrees share
  // one object store, so `builtAtCommit` resolves there, and it is that HEAD the answer is stale against.
  const commitsBehind = await countCommitsBehindHead(repoRoot, loaded.index.builtAtCommit);
  return { index: loaded.index, staleness: { builtAtCommit: loaded.index.builtAtCommit, commitsBehind } };
}

export async function knowledgeFind(input: McpToolInput<'knowledge.find'>): Promise<McpToolOutput<'knowledge.find'>> {
  const { index, staleness } = await graphFor(input.repoPath);
  const { nodes, total } = findNodes(index, input.query, clampKnowledgeFindLimit(input.limit));
  return { ...staleness, nodes, total };
}

export async function knowledgeNeighbours(
  input: McpToolInput<'knowledge.neighbours'>,
): Promise<McpToolOutput<'knowledge.neighbours'>> {
  const { index, staleness } = await graphFor(input.repoPath);
  const { depth, limit, maxLinks } = clampKnowledgeNeighbours(input);
  const result = neighbourhood(index, input.nodeId, depth, limit, maxLinks);
  if (!result) {
    throw new McpToolError('not-found', `No node "${input.nodeId}" in this repository's knowledge graph — find one with knowledge.find.`);
  }
  return { ...staleness, ...result };
}
