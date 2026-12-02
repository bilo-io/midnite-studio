import { realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { execGit } from '@midnite/studio-git-engine';
import { buildQueryIndex, GRAPHIFY_OUTPUT_RELATIVE_PATH, readGraph, type QueryIndex } from '@midnite/studio-knowledge';

/**
 * The knowledge graph as main reads it for agents and run footprints (Phase 94 Theme G).
 *
 * Read through `@midnite/studio-knowledge`'s `readGraph`, like the Knowledge view's handlers, and never by
 * running graphify (Phase 87 Decision 4). The parse is the expensive part (a 46k-node graph is tens of
 * MB of JSON), so the {@link QueryIndex} built from it is cached per directory and keyed on the file's
 * mtime and size: a `graphify update .` is picked up on the next call, an unchanged file is never
 * re-read. The index is the lean agent-facing view (id, label, repo-relative file, location, community,
 * adjacency), not the raw graph, so the cache holds a fraction of the parsed JSON.
 */

export type AgentGraphResult =
  | { ok: true; index: QueryIndex; dir: string }
  | { ok: false; kind: 'absent' }
  | { ok: false; kind: 'unreadable' | 'malformed'; message: string };

type CacheEntry = { mtimeMs: number; size: number; index: QueryIndex };

/** Two repos is enough for an agent hopping between a worktree and its main checkout. */
const MAX_CACHED = 2;
const cache = new Map<string, CacheEntry>();
/** Concurrent misses on one directory share one parse (an agent firing `find` and `neighbours` together). */
const inFlight = new Map<string, Promise<AgentGraphResult>>();

/** Test seam. */
export function resetAgentGraphCache(): void {
  cache.clear();
  inFlight.clear();
}

async function loadOne(dir: string): Promise<AgentGraphResult> {
  let info: { mtimeMs: number; size: number };
  try {
    info = await stat(join(dir, GRAPHIFY_OUTPUT_RELATIVE_PATH));
  } catch {
    return { ok: false, kind: 'absent' };
  }

  const hit = cache.get(dir);
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) {
    // Refresh recency so the LRU below evicts the other one.
    cache.delete(dir);
    cache.set(dir, hit);
    return { ok: true, index: hit.index, dir };
  }

  const key = `${dir}\0${info.mtimeMs}\0${info.size}`;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const promise = parse(dir, info).finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

async function parse(dir: string, info: { mtimeMs: number; size: number }): Promise<AgentGraphResult> {
  const read = await readGraph(dir);
  if (!read.ok) {
    if (read.kind === 'absent') return { ok: false, kind: 'absent' };
    // A fixed message, not the fs error: that carries an absolute path, and the caller may be an agent.
    return read.kind === 'unreadable'
      ? { ok: false, kind: 'unreadable', message: `${GRAPHIFY_OUTPUT_RELATIVE_PATH} could not be read.` }
      : { ok: false, kind: 'malformed', message: `${GRAPHIFY_OUTPUT_RELATIVE_PATH} is not a graphify graph.` };
  }

  // The repo root as both spellings: an absolute `source_file` may carry either the path the app
  // registered or its realpath (`/var` vs `/private/var`).
  const index = buildQueryIndex(read.graph, [dir, await realpath(dir).catch(() => dir)]);
  cache.delete(dir);
  cache.set(dir, { mtimeMs: info.mtimeMs, size: info.size, index });
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
  return { ok: true, index, dir };
}

/**
 * The graph for a checkout: `dir` first (a linked worktree may carry its own), then `fallbackDir` (its
 * main worktree) when `dir` has none.
 */
export async function loadAgentGraph(dir: string, fallbackDir?: string): Promise<AgentGraphResult> {
  const first = await loadOne(dir);
  if (first.ok || first.kind !== 'absent' || !fallbackDir || fallbackDir === dir) return first;
  return loadOne(fallbackDir);
}

/**
 * How far `HEAD` has moved past the commit the graph was built at. `null`, never a throw, when that
 * commit is unreachable (history rewritten since) — "cannot tell" is data here, not a failure. Shared
 * by the Knowledge view's stale banner and the `knowledge.*` tools.
 */
export async function countCommitsBehindHead(repoPath: string, builtAtCommit: string): Promise<number | null> {
  if (!/^[0-9a-f]{4,64}$/i.test(builtAtCommit)) return null;
  const result = await execGit(repoPath, ['rev-list', '--count', `${builtAtCommit}..HEAD`]);
  if (result.exitCode !== 0) return null;
  const count = Number.parseInt(result.stdout.trim(), 10);
  return Number.isFinite(count) ? count : null;
}
