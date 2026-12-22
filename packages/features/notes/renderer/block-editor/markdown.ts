import { LIST_TYPES, newBlockId, type Block, type BlockDoc, type BlockType } from './model';

/**
 * Markdown ⇄ blocks.
 *
 * The parser is deliberately small and line-based, and its one promise is
 * **fidelity**: `serializeBlocks(parseMarkdown(md))` returns `md` unchanged for
 * any document whose block syntax it recognises, because every block keeps the
 * source details an author chose (see `BlockMeta`). Anything it does not model
 * (tables, HTML, h4–h6, setext headings, footnotes) is a paragraph whose text
 * is the source verbatim, so it survives a round trip too. Inline markdown is
 * never parsed — it stays literal text inside a block.
 *
 * Known normalisations, which only ever apply once the user edits (the editor
 * never emits on mount): whitespace-only lines become empty, trailing spaces
 * after a bare list marker or `>` are dropped, quote lines indented unevenly
 * take the first line's indent, and an irregularly numbered list (`1. 3. 7.`)
 * is renumbered from its first number (lazy `1. 1. 1.` lists are kept), and a
 * code fence around a single blank line reads back as an empty block.
 */

/**
 * A block kind that claims its own source lines — the extension point for
 * block kinds beyond the built-ins (images and video, unit C). Extensions are
 * consulted before the built-in rules, in order.
 */
export interface MarkdownBlockExtension {
  type: BlockType;
  /** Whether this (de-indented) line starts one of these blocks — it interrupts a paragraph. */
  matches(line: string): boolean;
  /** Parse from `lines[start]` (already de-indented); return the block and the index after it. */
  parse(lines: readonly string[], start: number): { block: Omit<Block, 'id' | 'meta'> & Partial<Pick<Block, 'meta'>>; next: number } | null;
  /** The block's source lines, without its region indent. */
  serialize(block: Block): string[];
  /**
   * Whether this block has nothing to write yet (e.g. an image placeholder before
   * a file is chosen). An empty block is skipped on write, like an empty paragraph.
   */
  isEmpty?(block: Block): boolean;
}

/** Registered markdown block extensions (unit C appends image/video here). */
export const BLOCK_EXTENSIONS: MarkdownBlockExtension[] = [];

const FENCE_RE = /^(`{3,})([^`]*)$|^(~{3,})(.*)$/;
const DIVIDER_RE = /^(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const HEADING_RE = /^(#{1,3})(?: (.*)|$)/;
const LIST_RE = /^([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
const TODO_RE = /^\[([ xX])\](?: (.*)|$)/;
const CALLOUT_RE = /^\[!([A-Za-z]+)\]$/;

function isBlank(line: string): boolean {
  return /^\s*$/.test(line);
}

function indentOf(line: string): number {
  let n = 0;
  while (n < line.length && line[n] === ' ') n += 1;
  return n;
}

/** Strip up to `n` leading spaces. */
function dedent(line: string, n: number): string {
  return line.slice(Math.min(n, indentOf(line)));
}

/** Whether a line opens a block (and so ends a running paragraph). */
function startsBlock(line: string): boolean {
  if (isBlank(line)) return false;
  const ind = indentOf(line);
  if (ind >= 4) return false;
  const rest = line.slice(ind);
  return (
    BLOCK_EXTENSIONS.some((e) => e.matches(rest)) ||
    FENCE_RE.test(rest) ||
    DIVIDER_RE.test(rest) ||
    HEADING_RE.test(rest) ||
    LIST_RE.test(rest) ||
    rest.startsWith('>')
  );
}

function block(type: BlockType, text: string, extra: Partial<Block> = {}): Block {
  return { id: newBlockId(), type, text, children: [], meta: {}, ...extra };
}

function parseRegion(lines: readonly string[]): Block[] {
  const blocks: Block[] = [];
  let gap = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (isBlank(line)) {
      gap += 1;
      i += 1;
      continue;
    }
    const ind = indentOf(line);
    const rest = line.slice(ind);
    let parsed: { block: Block; next: number } | null = null;

    if (ind < 4) {
      for (const ext of BLOCK_EXTENSIONS) {
        if (!ext.matches(rest)) continue;
        const r = ext.parse(lines.map((l) => dedent(l, ind)), i);
        if (r) {
          parsed = { block: { meta: {}, ...r.block, id: newBlockId() }, next: r.next };
          break;
        }
      }
      parsed ??= parseFence(lines, i, ind, rest) ?? parseSimple(rest, i) ?? parseList(lines, i, ind, rest) ?? parseQuote(lines, i);
    }
    parsed ??= parseParagraph(lines, i, ind);

    parsed.block.meta.gapBefore = gap;
    if (ind > 0) parsed.block.meta.indent = ind;
    blocks.push(parsed.block);
    gap = 0;
    i = parsed.next;
  }
  return blocks;
}

function parseFence(lines: readonly string[], i: number, ind: number, rest: string): { block: Block; next: number } | null {
  const m = FENCE_RE.exec(rest);
  if (!m) return null;
  const fence = (m[1] ?? m[3])!;
  const info = (m[2] ?? m[4]) ?? '';
  const content: string[] = [];
  let j = i + 1;
  let closeLine: string | undefined;
  while (j < lines.length) {
    const l = lines[j]!;
    const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(l);
    if (close && close[1]![0] === fence[0] && close[1]!.length >= fence.length) {
      closeLine = dedent(l, ind);
      j += 1;
      break;
    }
    content.push(dedent(l, ind));
    j += 1;
  }
  const b = block('code', content.join('\n'), { lang: info.trim() });
  b.meta.fence = fence;
  if (info !== info.trim()) b.meta.info = info;
  if (closeLine === undefined) b.meta.unclosed = true;
  else if (closeLine !== fence) b.meta.closeLine = closeLine;
  return { block: b, next: j };
}

/** One-line blocks: divider and headings. */
function parseSimple(rest: string, i: number): { block: Block; next: number } | null {
  if (DIVIDER_RE.test(rest)) {
    const b = block('divider', '');
    if (rest !== '---') b.meta.rule = rest;
    return { block: b, next: i + 1 };
  }
  const h = HEADING_RE.exec(rest);
  if (h) {
    const type = (['heading1', 'heading2', 'heading3'] as const)[h[1]!.length - 1]!;
    return { block: block(type, h[2] ?? ''), next: i + 1 };
  }
  return null;
}

function parseList(lines: readonly string[], i: number, ind: number, rest: string): { block: Block; next: number } | null {
  const m = LIST_RE.exec(rest);
  if (!m) return null;
  const marker = m[1]!;
  const content = m[3]!;
  const markerGap = content === '' ? 1 : m[2]!.length;
  const offset = ind + marker.length + markerGap;

  // The item's region: following lines indented to its content, plus blank
  // lines that sit between such lines (never trailing ones — those belong to
  // whatever comes next).
  let j = i + 1;
  while (j < lines.length) {
    const l = lines[j]!;
    if (isBlank(l)) {
      let k = j;
      while (k < lines.length && isBlank(lines[k]!)) k += 1;
      if (k < lines.length && indentOf(lines[k]!) >= offset) {
        j = k;
        continue;
      }
      break;
    }
    if (indentOf(l) >= offset) j += 1;
    else break;
  }
  const region = lines.slice(i + 1, j).map((l) => (isBlank(l) ? '' : l.slice(offset)));
  const textLines = [content];
  let t = 0;
  while (t < region.length && !isBlank(region[t]!) && !startsBlock(region[t]!)) {
    textLines.push(region[t]!);
    t += 1;
  }

  const numbered = /^\d/.test(marker);
  let b: Block;
  const todo = numbered ? null : TODO_RE.exec(textLines[0]!);
  if (todo) {
    textLines[0] = todo[2] ?? '';
    b = block('todo', textLines.join('\n'), { checked: todo[1] !== ' ' });
    b.meta.marker = marker;
    if (todo[1] !== ' ') b.meta.checkChar = todo[1];
  } else if (numbered) {
    b = block('numbered', textLines.join('\n'));
    b.meta.num = Number.parseInt(marker, 10);
    b.meta.delim = marker.slice(-1);
  } else {
    b = block('bullet', textLines.join('\n'));
    b.meta.marker = marker;
  }
  if (markerGap !== 1) b.meta.markerGap = markerGap;
  b.children = parseRegion(region.slice(t));
  return { block: b, next: j };
}

function parseQuote(lines: readonly string[], i: number): { block: Block; next: number } | null {
  const out: string[] = [];
  let tight = false;
  let j = i;
  while (j < lines.length) {
    const l = lines[j]!;
    const ind = indentOf(l);
    if (isBlank(l) || ind >= 4 || l[ind] !== '>') break;
    let s = l.slice(ind + 1);
    if (s.startsWith(' ')) s = s.slice(1);
    else if (s !== '') tight = true;
    out.push(s);
    j += 1;
  }
  if (j === i) return null;
  const callout = CALLOUT_RE.exec(out[0]!);
  const b = callout ? block('callout', out.slice(1).join('\n')) : block('quote', out.join('\n'));
  if (callout) b.meta.calloutKind = callout[1];
  if (tight) b.meta.tight = true;
  return { block: b, next: j };
}

function parseParagraph(lines: readonly string[], i: number, ind: number): { block: Block; next: number } {
  const out = [lines[i]!.slice(ind)];
  let j = i + 1;
  while (j < lines.length && !isBlank(lines[j]!) && !startsBlock(lines[j]!)) {
    out.push(lines[j]!);
    j += 1;
  }
  return { block: block('paragraph', out.join('\n')), next: j };
}

/** Parse a markdown string into a block document. */
export function parseMarkdown(md: string): BlockDoc {
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  const lines = md.split(/\r?\n/);
  let trailing = 0;
  while (lines.length > 0 && isBlank(lines[lines.length - 1]!)) {
    lines.pop();
    trailing += 1;
  }
  // The first segment has no newline before it, so an all-blank document's
  // newline count is one less than its segment count.
  if (lines.length === 0) trailing = Math.max(0, trailing - 1);
  return { blocks: parseRegion(lines), trailing, eol };
}

// ── serialise ────────────────────────────────────────────────────────────────

/** Whether `b` written straight after `prev` (no blank line) would re-parse as part of it. */
function wouldMerge(prev: Block, b: Block): boolean {
  const quoteish = (t: BlockType) => t === 'quote' || t === 'callout';
  return (prev.type === 'paragraph' && b.type === 'paragraph') || (quoteish(prev.type) && quoteish(b.type));
}

function gapFor(prev: Block | null, b: Block, nested: boolean): number {
  const stored = b.meta.gapBefore;
  if (prev === null) {
    // A paragraph straight under its list item's text would join that text.
    if (nested && b.type === 'paragraph') return Math.max(stored ?? 1, 1);
    return stored ?? 0;
  }
  const g = stored ?? (LIST_TYPES.has(prev.type) && LIST_TYPES.has(b.type) ? 0 : 1);
  return g === 0 && wouldMerge(prev, b) ? 1 : g;
}

/** The number each numbered item is written (and shown) with, keyed by id. */
export function numberRuns(blocks: readonly Block[]): Map<string, number> {
  const nums = new Map<string, number>();
  let run: Block[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const start = run[0]!.meta.num ?? 1;
    const known = run.filter((b) => b.meta.num !== undefined);
    const lazy = known.length > 1 && known.every((b) => b.meta.num === start);
    run.forEach((b, k) => nums.set(b.id, lazy ? start : start + k));
    run = [];
  };
  for (const b of blocks) {
    if (b.type === 'numbered') run.push(b);
    else if (!isSkipped(b)) flush();
  }
  flush();
  return nums;
}

/** Empty paragraphs are editor spacing, which markdown has no form for; extensions say when theirs are empty. */
function isSkipped(b: Block): boolean {
  if (b.type === 'paragraph') return b.text === '';
  return BLOCK_EXTENSIONS.find((e) => e.type === b.type)?.isEmpty?.(b) ?? false;
}

function quoteLines(lines: readonly string[], tight: boolean | undefined): string[] {
  return lines.map((l) => (l === '' ? '>' : tight ? `>${l}` : `> ${l}`));
}

/** A block's own lines (no region indent) and the indent its children take. */
function renderBlock(b: Block, num: number | undefined, isLast: boolean): { lines: string[]; childIndent: number; indentAll: boolean } {
  const ext = BLOCK_EXTENSIONS.find((e) => e.type === b.type);
  if (ext) return { lines: ext.serialize(b), childIndent: 0, indentAll: true };
  const text = b.text.split('\n');
  switch (b.type) {
    case 'heading1':
    case 'heading2':
    case 'heading3': {
      const hashes = '#'.repeat(Number(b.type.slice(-1)));
      return { lines: [b.text === '' ? hashes : `${hashes} ${b.text.replace(/\n/g, ' ')}`], childIndent: 0, indentAll: true };
    }
    case 'divider':
      return { lines: [b.meta.rule ?? '---'], childIndent: 0, indentAll: true };
    case 'quote':
      return { lines: quoteLines(text, b.meta.tight), childIndent: 0, indentAll: true };
    case 'callout': {
      const kind = b.meta.calloutKind ?? 'NOTE';
      const body = b.text === '' ? [] : text;
      return { lines: quoteLines([`[!${kind}]`, ...body], b.meta.tight), childIndent: 0, indentAll: true };
    }
    case 'code': {
      const fence = b.meta.fence ?? '```';
      const lang = b.lang ?? '';
      const info = b.meta.info !== undefined && b.meta.info.trim() === lang ? b.meta.info : lang;
      // An empty body writes no lines (a fence around one blank line reads back empty).
      const lines = [fence + info, ...(b.text === '' ? [] : text)];
      if (!(b.meta.unclosed && isLast)) lines.push(b.meta.closeLine ?? fence);
      return { lines, childIndent: 0, indentAll: true };
    }
    case 'bullet':
    case 'numbered':
    case 'todo': {
      const marker = b.type === 'numbered' ? `${num ?? 1}${b.meta.delim ?? '.'}` : (b.meta.marker ?? '-');
      const width = marker.length + (b.meta.markerGap ?? 1);
      const head = marker + ' '.repeat(b.meta.markerGap ?? 1) + (b.type === 'todo' ? `[${b.checked ? (b.meta.checkChar ?? 'x') : ' '}] ` : '');
      const first = text[0] === '' ? head.trimEnd() : head + text[0];
      const pad = ' '.repeat(width);
      return { lines: [first, ...text.slice(1).map((l) => (l === '' ? '' : pad + l))], childIndent: width, indentAll: true };
    }
    case 'paragraph':
    default:
      // Continuation lines of a parsed paragraph keep their own indentation.
      return { lines: text, childIndent: 0, indentAll: false };
  }
}

function serializeRegion(blocks: readonly Block[], nested: boolean): string[] {
  const out: string[] = [];
  const nums = numberRuns(blocks);
  const kept = blocks.filter((b) => !isSkipped(b));
  let prev: Block | null = null;
  kept.forEach((b, k) => {
    out.push(...Array<string>(gapFor(prev, b, nested)).fill(''));
    const { lines, childIndent, indentAll } = renderBlock(b, nums.get(b.id), k === kept.length - 1);
    const ind = ' '.repeat(b.meta.indent ?? 0);
    lines.forEach((l, n) => out.push(l === '' ? '' : n === 0 || indentAll ? ind + l : l));
    if (b.children.length > 0) {
      const pad = ind + ' '.repeat(childIndent);
      for (const l of serializeRegion(b.children, true)) out.push(l === '' ? '' : pad + l);
    }
    prev = b;
  });
  return out;
}

/** Write a block document back to markdown. */
export function serializeBlocks(doc: BlockDoc): string {
  const lines = serializeRegion(doc.blocks, false);
  return lines.join(doc.eol) + doc.eol.repeat(doc.trailing);
}
