import type { Commit, FileDiff, KnowledgeGraphPayload, StatusResult } from '@midnite/studio-shared';

import { allocateBudget, CHARS_PER_TOKEN, estimateTokens, truncateToBudget, type TruncationStrategy } from './context-budget';
import { formatFileDiff, formatGraphNode, formatHistory, formatStatus, formatTree, findGraphNode } from './context-format';
import {
  contextTokenKey,
  findContextTokens,
  isRepoRelativePath,
  parseDiffScope,
  replaceContextTokens,
  type ContextToken,
} from './context-tokens';

/**
 * The context collector (Phase 110 Theme B): resolves `{{repo.tree}}`, `{{repo.diff}}`, `{{repo.status}}`,
 * `{{repo.log}}`, `{{file:path}}` and `{{graph:node}}` into text and fits it to a token budget.
 *
 * It never touches Electron or `window`: everything live comes through {@link ContextPorts}, which
 * `createBridgeContextPorts` backs with `window.midniteStudio` (git-engine and the knowledge graph in
 * main), so the collector is testable with plain fakes. It never throws: a token that cannot be
 * resolved is replaced by a bracketed note and reported in `problems`.
 */

export type PortResult<T> = { ok: true; value: T } | { ok: false; message: string };

export interface ContextPorts {
  /** Tracked and untracked-but-not-ignored file paths (capped by main, hence `truncated`). */
  listFiles(): Promise<PortResult<{ files: string[]; truncated: boolean }>>;
  status(): Promise<PortResult<StatusResult>>;
  /** One file's diff: the index against HEAD (`staged`) or the worktree against the index. `oldPath` is a rename's source. */
  fileDiff(path: string, staged: boolean, oldPath?: string): Promise<PortResult<FileDiff>>;
  /** A text file's content; binary and oversize files come back as `ok: false`. */
  readFile(path: string): Promise<PortResult<string>>;
  /** The newest `limit` commits of the checked-out HEAD. */
  history(limit: number): Promise<PortResult<Commit[]>>;
  graph(): Promise<PortResult<KnowledgeGraphPayload>>;
  /** Source file and line of a graph node; optional detail, its absence is not an error. */
  nodeDetail?(nodeId: string): Promise<PortResult<{ sourceFile: string; sourceLocation: string }>>;
}

export interface ContextOptions {
  /** Total tokens all injected context may use together. Default {@link DEFAULT_CONTEXT_BUDGET}. */
  budgetTokens?: number;
  strategy?: TruncationStrategy;
  /** Commits in `{{repo.log}}` when the token gives no count. Default 20. */
  historyLimit?: number;
  /** Changed files `{{repo.diff}}` reads; the rest are listed by name. Default 40. */
  maxDiffFiles?: number;
}

export const DEFAULT_CONTEXT_BUDGET = 8000;
/** Distinct tokens resolved in one pass; the rest are reported, not fetched. */
export const MAX_DISTINCT_TOKENS = 32;
const CONCURRENCY = 4;
/** `{{repo.diff}}` stops reading files once it holds this many times the budget; the rest are listed by name. */
const DIFF_READ_FACTOR = 3;
const DEFAULT_HISTORY = 20;
const MAX_HISTORY = 200;
const DEFAULT_DIFF_FILES = 40;

export interface ResolvedToken {
  /** The token as written. */
  token: string;
  kind: ContextToken['kind'];
  arg: string;
  /** The text substituted for it (a bracketed note when it failed). */
  text: string;
  tokens: number;
  originalTokens: number;
  truncated: boolean;
  /** Set when the token could not be resolved. */
  error?: string;
}

export interface ContextResolution {
  text: string;
  resolved: ResolvedToken[];
  problems: string[];
  /** Estimated tokens of all injected context after truncation. */
  injectedTokens: number;
}

const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });
const guard = async <T>(run: () => Promise<PortResult<T>>): Promise<PortResult<T>> => {
  try {
    return await run();
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
};

/** One resolution asks for the file list, status and graph many times over; each is fetched once. */
function memoize(ports: ContextPorts): ContextPorts {
  let files: ReturnType<ContextPorts['listFiles']> | undefined;
  let status: ReturnType<ContextPorts['status']> | undefined;
  let graph: ReturnType<ContextPorts['graph']> | undefined;
  return {
    ...ports,
    listFiles: () => (files ??= guard(() => ports.listFiles())),
    status: () => (status ??= guard(() => ports.status())),
    graph: () => (graph ??= guard(() => ports.graph())),
  };
}

async function mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await run(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const changed = (code: string): boolean => code !== 'unmodified' && code !== 'untracked' && code !== 'ignored';

async function gatherDiff(
  ports: ContextPorts,
  scope: 'all' | 'staged' | 'unstaged',
  maxFiles: number,
  readLimitChars: number,
): Promise<PortResult<string>> {
  const status = await ports.status();
  if (!status.ok) return status;
  const wanted = status.value.entries.filter((e) => (scope === 'staged' ? changed(e.staged) : scope === 'unstaged' ? changed(e.unstaged) : changed(e.staged) || changed(e.unstaged)));
  if (wanted.length === 0) return { ok: true, value: '(no changes)' };
  const parts: string[] = [];
  const skipped: string[] = [];
  let read = 0;
  let chars = 0;
  for (const entry of wanted) {
    if (read >= maxFiles || chars >= readLimitChars) {
      skipped.push(entry.path);
      continue;
    }
    for (const staged of scope === 'all' ? [true, false] : [scope === 'staged']) {
      if (!changed(staged ? entry.staged : entry.unstaged)) continue;
      const diff = await guard(() => ports.fileDiff(entry.path, staged, entry.origPath ?? undefined));
      const text = diff.ok ? formatFileDiff(diff.value) : `# ${entry.path}: diff unavailable (${diff.message})`;
      parts.push(text);
      chars += text.length;
    }
    read += 1;
  }
  if (skipped.length > 0) parts.push(`# ${skipped.length} more changed file(s) not shown: ${skipped.join(', ')}`);
  return { ok: true, value: parts.join('\n') };
}

/** `a/./b` and a leading `./` name the same file `listFiles` reports as `a/b`. */
const normalizePath = (path: string): string => path.replace(/^(\.\/)+/, '').replace(/\/\.(?=\/)/g, '');

async function gatherFile(path: string, ports: ContextPorts): Promise<PortResult<string>> {
  const clean = normalizePath(path);
  if (!isRepoRelativePath(clean)) return fail(`"${path}" is not a repo-relative path`);
  if (clean.split('/').some((segment) => segment.toLowerCase() === '.git')) return fail(`"${path}" is inside .git`);
  // Only a file the repository lists (tracked, or untracked and not ignored) may be injected: that keeps
  // `.env`-style ignored secrets and anything git itself hides out of a prompt.
  const listed = await ports.listFiles();
  if (!listed.ok) return fail(`cannot confirm "${path}" is a tracked or unignored file (${listed.message})`);
  if (!listed.value.files.includes(clean)) {
    return fail(`"${path}" is not a tracked or unignored file${listed.value.truncated ? ' (the file list was capped)' : ''}`);
  }
  return ports.readFile(clean);
}

async function gatherOne(token: ContextToken, ports: ContextPorts, options: ContextOptions): Promise<PortResult<string>> {
  switch (token.kind) {
    case 'repo.tree': {
      const listed = await ports.listFiles();
      if (!listed.ok) return listed;
      const tree = formatTree(listed.value.files);
      return { ok: true, value: listed.value.truncated ? `${tree}\n[… file list capped by the repository scanner …]` : tree };
    }
    case 'repo.status': {
      const status = await ports.status();
      return status.ok ? { ok: true, value: formatStatus(status.value) } : status;
    }
    case 'repo.diff': {
      const scope = parseDiffScope(token.arg);
      if (!scope) return fail(`unknown diff scope "${token.arg}" (use staged or unstaged)`);
      const readLimit = (options.budgetTokens ?? DEFAULT_CONTEXT_BUDGET) * CHARS_PER_TOKEN * DIFF_READ_FACTOR;
      return gatherDiff(ports, scope, options.maxDiffFiles ?? DEFAULT_DIFF_FILES, readLimit);
    }
    case 'repo.log': {
      const asked = token.arg === '' ? (options.historyLimit ?? DEFAULT_HISTORY) : Number(token.arg);
      if (!Number.isInteger(asked) || asked < 1) return fail(`"${token.arg}" is not a commit count`);
      const commits = await ports.history(Math.min(asked, MAX_HISTORY));
      return commits.ok ? { ok: true, value: formatHistory(commits.value) } : commits;
    }
    case 'file':
      return gatherFile(token.arg, ports);
    case 'graph': {
      if (token.arg === '') return fail('a graph token needs a node, e.g. {{graph:Router}}');
      const graph = await ports.graph();
      if (!graph.ok) return graph;
      const node = findGraphNode(graph.value, token.arg);
      if (!node) return fail(`no graph node matches "${token.arg}"`);
      const detail = ports.nodeDetail ? await guard(() => ports.nodeDetail!(node.id)) : undefined;
      return { ok: true, value: formatGraphNode(graph.value, node.id, detail?.ok ? detail.value : undefined) };
    }
  }
}

/** Never throws: a port that rejects, or a value that cannot be formatted, is a failed token. */
async function gatherSafely(token: ContextToken, ports: ContextPorts, options: ContextOptions): Promise<PortResult<string>> {
  try {
    return await gatherOne(token, ports, options);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

/**
 * Resolve every dynamic token in `text`. Identical tokens are fetched once, at most {@link MAX_DISTINCT_TOKENS}
 * distinct ones, a few at a time. The total budget is shared out between the distinct tokens (a small piece
 * keeps its size, the leftover goes to the large ones) and each piece is cut with the chosen strategy; text
 * outside the tokens is never truncated.
 */
export async function resolveContextTokens(text: string, rawPorts: ContextPorts, options: ContextOptions = {}): Promise<ContextResolution> {
  const tokens = findContextTokens(text);
  if (tokens.length === 0) return { text: replaceContextTokens(text, (t) => t.raw), resolved: [], problems: [], injectedTokens: 0 };

  const ports = memoize(rawPorts);
  const distinct = new Map<string, ContextToken>();
  for (const token of tokens) if (!distinct.has(contextTokenKey(token))) distinct.set(contextTokenKey(token), token);
  const keys = [...distinct.keys()];
  const fetchKeys = keys.slice(0, MAX_DISTINCT_TOKENS);
  const fetched = await mapLimit(fetchKeys, CONCURRENCY, (key) => gatherSafely(distinct.get(key)!, ports, options));
  const gathered = keys.map((_, i) => fetched[i] ?? fail(`too many context tokens (at most ${MAX_DISTINCT_TOKENS} distinct)`));

  // A token used twice costs its text twice, so the allowance is per use.
  const uses = new Map<string, number>();
  for (const token of tokens) uses.set(contextTokenKey(token), (uses.get(contextTokenKey(token)) ?? 0) + 1);
  const sizes = keys.map((key, i) => {
    const g = gathered[i]!;
    return g.ok ? estimateTokens(g.value) * (uses.get(key) ?? 1) : 0;
  });
  const allowances = allocateBudget(sizes, options.budgetTokens ?? DEFAULT_CONTEXT_BUDGET);

  const byKey = new Map<string, ResolvedToken>();
  const problems: string[] = [];
  keys.forEach((key, i) => {
    const token = distinct.get(key)!;
    const g = gathered[i]!;
    if (!g.ok) {
      const note = `[${token.raw.replace(/^\{\{|\}\}$/g, '')}: ${g.message}]`;
      problems.push(`${token.raw}: ${g.message}`);
      byKey.set(key, { token: token.raw, kind: token.kind, arg: token.arg, text: note, tokens: estimateTokens(note), originalTokens: 0, truncated: false, error: g.message });
      return;
    }
    const perUse = Math.floor((allowances[i] ?? 0) / (uses.get(key) ?? 1));
    const cut = truncateToBudget(g.value, perUse, options.strategy ?? 'smart');
    byKey.set(key, { token: token.raw, kind: token.kind, arg: token.arg, text: cut.text, tokens: cut.tokens, originalTokens: cut.originalTokens, truncated: cut.truncated });
  });

  const out = replaceContextTokens(text, (token) => byKey.get(contextTokenKey(token))?.text ?? token.raw);
  const resolved = tokens.map((t) => byKey.get(contextTokenKey(t))!);
  return { text: out, resolved, problems, injectedTokens: resolved.reduce((sum, r) => sum + r.tokens, 0) };
}
