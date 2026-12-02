import { findContextTokens } from '../context-tokens';

/**
 * The Prompt Lab editor's text model (Phase 110 Theme D): which runs of a template are placeholders, dynamic
 * context tokens or plain text (for the highlight layer), and what to offer when the caret sits inside an
 * unclosed `{{` (for autocomplete). Pure: no React, no DOM.
 */

export type SegmentKind = 'text' | 'variable' | 'undeclared' | 'context' | 'escaped';

export interface Segment {
  kind: SegmentKind;
  text: string;
}

/** Same shape as shared's placeholder pattern (`{{name}}`, optional inner spaces, `\` escapes). */
const PLACEHOLDER = /(\\?)\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

interface Run {
  start: number;
  end: number;
  kind: SegmentKind;
}

/**
 * Split `text` into highlight segments. A placeholder naming a declared variable is `variable`, one naming
 * nothing declared is `undeclared`, a dynamic token (`{{repo.tree}}`, `{{file:…}}`) is `context`, and an
 * escaped run (`\{{…}}`) is `escaped`. Joining every segment's text gives back `text` exactly.
 */
export function highlightSegments(text: string, declared: ReadonlySet<string>): Segment[] {
  const runs: Run[] = [];
  for (const match of text.matchAll(PLACEHOLDER)) {
    const [raw, escape, name] = match;
    runs.push({
      start: match.index,
      end: match.index + raw.length,
      kind: escape ? 'escaped' : declared.has(name ?? '') ? 'variable' : 'undeclared',
    });
  }
  for (const token of findContextTokens(text)) runs.push({ start: token.index, end: token.index + token.raw.length, kind: 'context' });
  // Escaped dynamic tokens: findContextTokens skips them, so mark them here.
  for (const match of text.matchAll(/\\\{\{\s*(?:repo\.(?:tree|diff|status|log)|file|graph)(?::[^}\n]*)?\s*\}\}/g)) {
    runs.push({ start: match.index, end: match.index + match[0].length, kind: 'escaped' });
  }
  runs.sort((a, b) => a.start - b.start);

  const segments: Segment[] = [];
  let at = 0;
  for (const run of runs) {
    if (run.start < at) continue;
    if (run.start > at) segments.push({ kind: 'text', text: text.slice(at, run.start) });
    segments.push({ kind: run.kind, text: text.slice(run.start, run.end) });
    at = run.end;
  }
  if (at < text.length) segments.push({ kind: 'text', text: text.slice(at) });
  return segments;
}

/** The open placeholder the caret is inside: where its name starts and what is typed so far. */
export interface CompletionContext {
  /** Offset just after the `{{`. */
  start: number;
  query: string;
}

/**
 * When the caret follows an unclosed `{{` on the same line (only name characters, dots, colons, slashes and
 * the like between them), the text typed since it; otherwise `null`. An escaped `\{{` opens nothing.
 */
export function completionContext(text: string, caret: number): CompletionContext | null {
  const before = text.slice(0, caret);
  const open = before.lastIndexOf('{{');
  if (open === -1 || before[open - 1] === '\\') return null;
  const typed = before.slice(open + 2);
  if (typed.includes('}') || typed.includes('\n') || typed.includes('{')) return null;
  const query = typed.trimStart();
  if (!/^[A-Za-z0-9_.:/\-]*$/.test(query)) return null;
  return { start: open + 2, query };
}

export interface Completion {
  /** Shown in the list. */
  label: string;
  /** What replaces the typed query; the closing braces are added unless `open` is set. */
  insert: string;
  detail: string;
  /** True for a token that still needs an argument typed (`file:`): the caret stays inside the braces. */
  open?: boolean;
}

/** The dynamic tokens Theme B's collector resolves, as completions. */
export const CONTEXT_COMPLETIONS: readonly Completion[] = [
  { label: 'repo.tree', insert: 'repo.tree', detail: 'The repository file tree' },
  { label: 'repo.status', insert: 'repo.status', detail: 'Branch and changed files' },
  { label: 'repo.diff', insert: 'repo.diff', detail: 'Every uncommitted change' },
  { label: 'repo.diff:staged', insert: 'repo.diff:staged', detail: 'The staged diff' },
  { label: 'repo.diff:unstaged', insert: 'repo.diff:unstaged', detail: 'The unstaged diff' },
  { label: 'repo.log', insert: 'repo.log', detail: 'Recent commits on HEAD' },
  { label: 'file:', insert: 'file:', detail: "A file's contents (type its path)", open: true },
  { label: 'graph:', insert: 'graph:', detail: 'A knowledge-graph node and its neighbours', open: true },
];

/** Completions for `query`: declared variables first, then context tokens, each filtered by prefix then substring. */
export function completionsFor(query: string, variables: readonly { name: string; label?: string }[], limit = 8): Completion[] {
  const q = query.toLowerCase();
  const all: Completion[] = [
    ...variables.map((v) => ({ label: v.name, insert: v.name, detail: v.label ? v.label : 'Variable' })),
    ...CONTEXT_COMPLETIONS,
  ];
  const prefix = all.filter((c) => c.label.toLowerCase().startsWith(q));
  const inner = all.filter((c) => !c.label.toLowerCase().startsWith(q) && c.label.toLowerCase().includes(q));
  return [...prefix, ...inner].filter((c) => c.insert !== query || c.open).slice(0, limit);
}

/**
 * Apply a completion: replace the typed query after `{{` with the completion (plus `}}` unless it is open, or
 * the braces are already closed just after the caret). Returns the new text and where the caret goes.
 */
export function applyCompletion(text: string, caret: number, context: CompletionContext, completion: Completion): { text: string; caret: number } {
  const after = text.slice(caret);
  const closed = /^\s*\}\}/.test(after);
  const close = completion.open || closed ? '' : '}}';
  const head = `${text.slice(0, context.start)}${completion.insert}`;
  return { text: `${head}${close}${after}`, caret: head.length + (completion.open ? 0 : close.length) };
}
