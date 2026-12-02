import { z } from 'zod';

/**
 * The two `knowledge.*` tools on the `midnite` MCP server (Phase 94 Theme G): the repo's graphify
 * knowledge graph as context an agent can fetch. Read-only, and served under Phase 57's rules for the
 * repo-reading tools: an explicit `repoPath` resolved against the repositories the app has open, zod
 * input and output, and limits clamped server-side whatever the caller asks for.
 *
 * - **Not `graphify query`.** The CLI ranks and scores; `knowledge.find` is case-insensitive substring
 *   matching on label, id and file in fixed tiers, and `knowledge.neighbours` a breadth-first expansion.
 *   Both descriptions say so, so an agent picks the right tool rather than discovering it.
 * - **`source_location` is served here, off the RAW graph.** The canvas projection (`projectGraph`)
 *   drops it to keep its payload small; for an agent a `file:line` is the most useful field there is.
 * - **`source_file` is repo-relative or `null`** — an absolute path in the graph file is made relative
 *   to the repo, or withheld when it points outside it.
 * - **Every answer says how stale it is**: `commitsBehind` is `HEAD`'s distance from `builtAtCommit`.
 * - **The app still never runs graphify** (Phase 87 Decision 4). A repo with no `graphify-out/graph.json`
 *   answers `not-found` with {@link KNOWLEDGE_GRAPH_MISSING_MESSAGE}, which names the fix.
 * - **Ungated, like Phase 57's repo reads.** The MCP socket has no auth beyond its `0o700` directory and
 *   `0o600` file (any process running as this user can connect), and these tools add no exposure: that
 *   same process can already read `graphify-out/graph.json` directly. So no `Settings ▸ MCP` switch.
 */

/** `knowledge.find`: default and hard maximum results. */
export const KNOWLEDGE_FIND_DEFAULT_LIMIT = 20;
export const KNOWLEDGE_FIND_MAX_LIMIT = 100;
/** `knowledge.neighbours`: depth is at most 2; nodes and links are capped hard. */
export const KNOWLEDGE_NEIGHBOURS_DEFAULT_DEPTH = 1;
export const KNOWLEDGE_NEIGHBOURS_MAX_DEPTH = 2;
export const KNOWLEDGE_NEIGHBOURS_DEFAULT_LIMIT = 50;
export const KNOWLEDGE_NEIGHBOURS_MAX_LIMIT = 200;
export const KNOWLEDGE_NEIGHBOURS_MAX_LINKS = 1000;

export const KNOWLEDGE_GRAPH_MISSING_MESSAGE =
  'This repository has no knowledge graph (graphify-out/graph.json) — run `graphify update .` in it to build one; Midnite Studio never runs graphify itself.';

/** Pure, so the clamp — the contract that matters — is testable without a graph. */
export function clampKnowledgeFindLimit(requested: number | undefined): number {
  return Math.max(1, Math.min(requested ?? KNOWLEDGE_FIND_DEFAULT_LIMIT, KNOWLEDGE_FIND_MAX_LIMIT));
}

export function clampKnowledgeNeighbours(input: { depth?: number | undefined; limit?: number | undefined }): {
  depth: number;
  limit: number;
  maxLinks: number;
} {
  return {
    depth: Math.max(1, Math.min(input.depth ?? KNOWLEDGE_NEIGHBOURS_DEFAULT_DEPTH, KNOWLEDGE_NEIGHBOURS_MAX_DEPTH)),
    limit: Math.max(1, Math.min(input.limit ?? KNOWLEDGE_NEIGHBOURS_DEFAULT_LIMIT, KNOWLEDGE_NEIGHBOURS_MAX_LIMIT)),
    maxLinks: KNOWLEDGE_NEIGHBOURS_MAX_LINKS,
  };
}

const RepoPath = z.string().min(1);

export const KnowledgeFindInputSchema = z.object({
  repoPath: RepoPath,
  query: z.string().trim().min(1).max(200),
  /** Default 20, hard maximum 100 — clamped server-side. */
  limit: z.number().int().min(1).max(KNOWLEDGE_FIND_MAX_LIMIT).optional(),
});

export const KnowledgeNeighboursInputSchema = z.object({
  repoPath: RepoPath,
  nodeId: z.string().min(1).max(500),
  /** Default 1, at most 2. */
  depth: z.number().int().min(1).max(KNOWLEDGE_NEIGHBOURS_MAX_DEPTH).optional(),
  /** Nodes returned, the start node included. Default 50, hard maximum 200. */
  limit: z.number().int().min(1).max(KNOWLEDGE_NEIGHBOURS_MAX_LIMIT).optional(),
});

export const KnowledgeToolNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  /** Repo-relative, posix; `null` when the graph has none (a concept node) or it pointed outside the repo. */
  source_file: z.string().nullable(),
  /** graphify's `L<n>`; `null` when the node has none. */
  source_location: z.string().nullable(),
  community_name: z.string(),
});

const Staleness = {
  builtAtCommit: z.string(),
  /** Commits `HEAD` is past `builtAtCommit`; `null` when that commit is no longer reachable. */
  commitsBehind: z.number().int().nonnegative().nullable(),
};

export const KnowledgeFindOutputSchema = z.object({
  ...Staleness,
  nodes: z.array(KnowledgeToolNodeSchema),
  /** Every match, of which `nodes` is the first `limit`. */
  total: z.number().int().nonnegative(),
});

export const KnowledgeNeighboursOutputSchema = z.object({
  ...Staleness,
  nodes: z.array(KnowledgeToolNodeSchema.extend({ depth: z.number().int().nonnegative() })),
  links: z.array(z.object({ source: z.string(), target: z.string(), relation: z.string(), weight: z.number() })),
  /** True when a node or link cap cut the expansion short of `depth`. */
  truncated: z.boolean(),
});

export type KnowledgeFindOutput = z.infer<typeof KnowledgeFindOutputSchema>;
export type KnowledgeNeighboursOutput = z.infer<typeof KnowledgeNeighboursOutputSchema>;
