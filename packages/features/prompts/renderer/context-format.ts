import type { Commit, FileDiff, KnowledgeGraphPayload, StatusResult } from '@midnite/studio-shared';

/** Plain-text renderings of what the context ports return — the form a model reads. */

interface TreeNode {
  dirs: Map<string, TreeNode>;
  files: string[];
}

/** An indented tree of repo-relative paths, directories first, `/`-suffixed. */
export function formatTree(files: readonly string[]): string {
  const root: TreeNode = { dirs: new Map(), files: [] };
  for (const file of files) {
    const parts = file.split('/').filter(Boolean);
    const name = parts.pop();
    if (name === undefined) continue;
    let node = root;
    for (const part of parts) {
      let next = node.dirs.get(part);
      if (!next) {
        next = { dirs: new Map(), files: [] };
        node.dirs.set(part, next);
      }
      node = next;
    }
    node.files.push(name);
  }
  const lines: string[] = [];
  const walk = (node: TreeNode, depth: number): void => {
    const pad = '  '.repeat(depth);
    for (const [name, child] of [...node.dirs].sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`${pad}${name}/`);
      walk(child, depth + 1);
    }
    for (const name of [...node.files].sort((a, b) => a.localeCompare(b))) lines.push(`${pad}${name}`);
  };
  walk(root, 0);
  return lines.join('\n');
}

/** A file's diff as unified-diff text (the hunks' line markers put back). */
export function formatFileDiff(diff: FileDiff): string {
  const head = [`diff --git a/${diff.oldPath ?? diff.path} b/${diff.path}`];
  if (diff.change !== 'modified') head.push(`# ${diff.change}`);
  if (diff.binary) return [...head, 'Binary file differs'].join('\n');
  const body = diff.hunks.flatMap((hunk) => [
    `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@${hunk.heading ? ` ${hunk.heading}` : ''}`,
    ...hunk.lines.map((line) => `${line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}${line.text}`),
  ]);
  return [...head, ...body].join('\n');
}

/** The branch line plus one `XY path` row per changed file (git's short-status letters). */
export function formatStatus(status: StatusResult): string {
  const { branch } = status;
  const lines = [
    `branch: ${branch.head ?? (branch.detached ? `(detached at ${branch.oid?.slice(0, 7) ?? '?'})` : '(unborn)')}`,
  ];
  if (branch.upstream) lines.push(`upstream: ${branch.upstream} (ahead ${branch.ahead}, behind ${branch.behind})`);
  if (status.inProgress) lines.push(`in progress: ${status.inProgress}`);
  const code = (c: string): string => (c === 'unmodified' ? '.' : c === 'untracked' ? '?' : (c[0] ?? '?').toUpperCase());
  for (const entry of status.entries) lines.push(`${code(entry.staged)}${code(entry.unstaged)} ${entry.path}`);
  if (status.entries.length === 0) lines.push('working tree clean');
  return lines.join('\n');
}

/** One line per commit: short sha, date, author, subject. */
export function formatHistory(commits: readonly Commit[]): string {
  return commits
    .map((c) => `${c.sha.slice(0, 7)} ${new Date(c.authorDate * 1000).toISOString().slice(0, 10)} ${c.authorName}: ${c.subject}`)
    .join('\n');
}

const NEIGHBOUR_CAP = 20;

/**
 * Find a node by exact id, then exact label, then a label that contains the query (all case-insensitive);
 * the first hit in graph order wins, so a query is deterministic.
 */
export function findGraphNode(graph: KnowledgeGraphPayload, query: string): KnowledgeGraphPayload['nodes'][number] | undefined {
  const q = query.trim().toLowerCase();
  if (q === '') return undefined;
  return (
    graph.nodes.find((n) => n.id.toLowerCase() === q) ??
    graph.nodes.find((n) => n.label.toLowerCase() === q) ??
    graph.nodes.find((n) => n.label.toLowerCase().includes(q))
  );
}

/** A node, where it lives and its neighbours by relation (outgoing then incoming), capped per direction. */
export function formatGraphNode(
  graph: KnowledgeGraphPayload,
  nodeId: string,
  location?: { sourceFile: string; sourceLocation: string },
): string {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const node = byId.get(nodeId);
  if (!node) return '';
  const lines = [`${node.label} (${node.fileType}; community: ${node.communityName})`];
  if (location?.sourceFile) lines.push(`source: ${location.sourceFile}${location.sourceLocation ? `:${location.sourceLocation}` : ''}`);
  const describe = (links: typeof graph.links, side: 'target' | 'source'): string[] => {
    const rows = links.map((l) => `  ${l.relation} ${byId.get(l[side])?.label ?? l[side]}`);
    return rows.length > NEIGHBOUR_CAP ? [...rows.slice(0, NEIGHBOUR_CAP), `  … ${rows.length - NEIGHBOUR_CAP} more`] : rows;
  };
  const out = describe(graph.links.filter((l) => l.source === nodeId), 'target');
  const inn = describe(graph.links.filter((l) => l.target === nodeId), 'source');
  if (out.length > 0) lines.push('depends on / links to:', ...out);
  if (inn.length > 0) lines.push('used by / linked from:', ...inn);
  return lines.join('\n');
}
