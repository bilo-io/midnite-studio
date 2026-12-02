import { isAbsolute, posix, relative, sep } from 'node:path';

import type { RawGraph } from './types';

/**
 * The agent-facing reads over a raw graph (Phase 94 Theme G): the two `knowledge.*` MCP tools and a
 * run's footprint. Pure — no fs, no git, no electron — so all three are testable against a fixture.
 *
 * **These read the RAW graph, not the projection, on purpose.** `projectGraph` drops `source_file` and
 * `source_location` to keep the canvas payload small; a `file:line` is the single most useful field
 * for an agent, so the index below keeps both. Do not "tidy" this onto `LeanGraph`.
 *
 * **No ranking, no scoring.** `graphify query` ranks and scores; {@link findNodes} is case-insensitive
 * substring/identifier matching in four fixed tiers and {@link neighbourhood} is a breadth-first
 * expansion. The tools say so in their own descriptions.
 */

/** One node as an agent sees it. `source_file` is repo-relative (posix) or `null` — never absolute. */
export type QueryNode = {
  id: string;
  label: string;
  source_file: string | null;
  source_location: string | null;
  community_name: string;
};

export type QueryLink = { source: string; target: string; relation: string; weight: number };

export type QueryIndex = {
  builtAtCommit: string;
  nodes: readonly QueryNode[];
  /** Lower-cased label / id / file per node, same order as `nodes` — built once, not per query. */
  folded: readonly { label: string; id: string; file: string }[];
  byId: ReadonlyMap<string, QueryNode>;
  /** Undirected adjacency: node id → every link touching it (either end). */
  linksByNode: ReadonlyMap<string, readonly QueryLink[]>;
};

/**
 * A `source_file` as the wire may carry it: repo-relative and posix. graphify writes relative paths
 * (verified on this repo's graph: none absolute), but the file is not ours — an absolute path inside
 * the repo is made relative, and one outside it (or anything that climbs out with `..`) is dropped to
 * `null` rather than handing an agent a path on the user's disk it did not ask about.
 */
export function repoRelativeSourceFile(sourceFile: unknown, repoRoot: string | readonly string[]): string | null {
  if (typeof sourceFile !== 'string' || sourceFile.length === 0) return null;
  // A Windows drive path is absolute somewhere; never "relative" here.
  if (/^[A-Za-z]:[\\/]/.test(sourceFile)) return null;
  let path = sourceFile;
  if (isAbsolute(path)) {
    const roots = typeof repoRoot === 'string' ? [repoRoot] : repoRoot;
    const inside = roots.map((root) => relative(root, path)).find((rel) => rel.length > 0 && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../'));
    if (inside === undefined) return null;
    path = inside;
  }
  const normalised = posix.normalize(path.split(sep).join('/').replace(/\\/g, '/')).replace(/^\.\//, '');
  if (normalised === '..' || normalised.startsWith('../') || normalised.startsWith('/')) return null;
  return normalised;
}

/** graphify's `L<n>` (or a range); anything else is not a location this tool vouches for. */
const SOURCE_LOCATION = /^L\d+(?:-L?\d+)?$/;

/** Build once per graph read; every query below runs against it. `repoRoot` may name several spellings of one root. */
export function buildQueryIndex(graph: RawGraph, repoRoot: string | readonly string[]): QueryIndex {
  const nodes: QueryNode[] = [];
  const byId = new Map<string, QueryNode>();
  for (const raw of graph.nodes) {
    const node: QueryNode = {
      id: raw.id,
      label: raw.label,
      source_file: repoRelativeSourceFile(raw.source_file, repoRoot),
      source_location:
        typeof raw.source_location === 'string' && SOURCE_LOCATION.test(raw.source_location) ? raw.source_location : null,
      community_name: raw.community_name,
    };
    nodes.push(node);
    byId.set(node.id, node);
  }

  const linksByNode = new Map<string, QueryLink[]>();
  const push = (id: string, link: QueryLink) => {
    const list = linksByNode.get(id);
    if (list) list.push(link);
    else linksByNode.set(id, [link]);
  };
  for (const raw of graph.links) {
    if (!byId.has(raw.source) || !byId.has(raw.target)) continue;
    const link: QueryLink = { source: raw.source, target: raw.target, relation: raw.relation, weight: raw.weight ?? 1 };
    push(raw.source, link);
    if (raw.target !== raw.source) push(raw.target, link);
  }

  const folded = nodes.map((node) => ({
    label: node.label.toLowerCase(),
    id: node.id.toLowerCase(),
    file: node.source_file?.toLowerCase() ?? '',
  }));
  return { builtAtCommit: graph.built_at_commit, nodes, folded, byId, linksByNode };
}

export type FindResult = { nodes: QueryNode[]; total: number };

/**
 * Nodes matching `query`, case-insensitively, in four fixed tiers — exact label, label prefix, label
 * substring, then a substring of the id or `source_file` — and graph order within a tier. `total` is
 * every match; `nodes` is the first `limit` of them. The caller clamps `limit`.
 */
export function findNodes(index: QueryIndex, query: string, limit: number): FindResult {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return { nodes: [], total: 0 };
  const tiers: QueryNode[][] = [[], [], [], []];
  index.nodes.forEach((node, i) => {
    const { label, id, file } = index.folded[i]!;
    if (label === needle) tiers[0]!.push(node);
    else if (label.startsWith(needle)) tiers[1]!.push(node);
    else if (label.includes(needle)) tiers[2]!.push(node);
    else if (id.includes(needle) || file.includes(needle)) tiers[3]!.push(node);
  });
  const all = tiers.flat();
  return { nodes: all.slice(0, Math.max(0, limit)), total: all.length };
}

export type NeighbourhoodNode = QueryNode & { depth: number };
export type NeighbourhoodResult = {
  nodes: NeighbourhoodNode[];
  links: QueryLink[];
  /** True when the node or link cap stopped the expansion short of `depth`. */
  truncated: boolean;
};

/**
 * Breadth-first expansion from `nodeId`, either edge direction, out to `depth` hops, stopping at
 * `maxNodes` nodes (the root counts) and `maxLinks` links among them. `null` when the node is not in
 * the graph. The caller clamps all three numbers.
 */
export function neighbourhood(
  index: QueryIndex,
  nodeId: string,
  depth: number,
  maxNodes: number,
  maxLinks: number,
): NeighbourhoodResult | null {
  const root = index.byId.get(nodeId);
  if (!root) return null;

  const depthOf = new Map<string, number>([[root.id, 0]]);
  let frontier = [root.id];
  let truncated = false;
  for (let hop = 1; hop <= depth && frontier.length > 0 && !truncated; hop += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const link of index.linksByNode.get(id) ?? []) {
        const other = link.source === id ? link.target : link.source;
        if (depthOf.has(other)) continue;
        if (depthOf.size >= maxNodes) {
          truncated = true;
          break;
        }
        depthOf.set(other, hop);
        next.push(other);
      }
      if (truncated) break;
    }
    frontier = next;
  }

  const nodes: NeighbourhoodNode[] = [];
  for (const [id, hop] of depthOf) nodes.push({ ...index.byId.get(id)!, depth: hop });

  const links: QueryLink[] = [];
  const seen = new Set<QueryLink>();
  outer: for (const id of depthOf.keys()) {
    for (const link of index.linksByNode.get(id) ?? []) {
      if (seen.has(link) || !depthOf.has(link.source) || !depthOf.has(link.target)) continue;
      if (links.length >= maxLinks) {
        truncated = true;
        break outer;
      }
      seen.add(link);
      links.push(link);
    }
  }

  return { nodes, links, truncated };
}

/** A path as compared against `source_file`: posix, no leading `./`. */
function normalisePath(path: string): string {
  return posix.normalize(path.replace(/\\/g, '/')).replace(/^\.\//, '');
}

/**
 * The run footprint (Theme G): every node whose `source_file` is one of `paths` (repo-relative, as git
 * prints them). The reverse of the canvas's node → `file:line` lookup. Order is graph order.
 */
export function nodesForPaths(graph: PathGraph, paths: readonly string[]): string[] {
  return footprintForPaths(graph, paths).nodeIds;
}

export type PathFootprint = {
  nodeIds: string[];
  /** Paths at least one node came from. */
  matchedPaths: string[];
  /**
   * Paths the graph has no node for — a file created after `built_at_commit`, or one graphify does
   * not extract. Reported, never dropped: with a stale graph this is the common case.
   */
  unmatchedPaths: string[];
};

/**
 * Anything with nodes that carry a `source_file`: the raw graph, or a {@link QueryIndex} (whose paths are
 * already repo-relative), so main can answer a footprint from its cached index without a second parse.
 */
export type PathGraph = { nodes: readonly { id: string; source_file?: unknown }[] };

export function footprintForPaths(graph: PathGraph, paths: readonly string[]): PathFootprint {
  const wanted = new Set(paths.map(normalisePath));
  const hit = new Set<string>();
  const nodeIds: string[] = [];
  for (const node of graph.nodes) {
    if (typeof node.source_file !== 'string') continue;
    const file = normalisePath(node.source_file);
    if (!wanted.has(file)) continue;
    nodeIds.push(node.id);
    hit.add(file);
  }
  const ordered = [...wanted];
  return {
    nodeIds,
    matchedPaths: ordered.filter((p) => hit.has(p)),
    unmatchedPaths: ordered.filter((p) => !hit.has(p)),
  };
}
