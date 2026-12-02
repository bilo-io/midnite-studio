/**
 * Token-budget truncation (Phase 110 Theme B). Injected context can dwarf the prompt around it, so each
 * piece is cut to a budget by one of three strategies before it is substituted in.
 *
 * A "token" here is an estimate (`CHARS_PER_TOKEN` characters), not a tokenizer's count: the budget is a
 * guard rail against a 2 MB diff, not an exact fit, and a real tokenizer is model-specific.
 */


import { CHARS_PER_TOKEN, estimateTokensFast } from './tokenizer/engine';

export { CHARS_PER_TOKEN };

export type TruncationStrategy = 'head' | 'tail' | 'smart';
export const TRUNCATION_STRATEGIES: readonly TruncationStrategy[] = ['head', 'tail', 'smart'];

/** The same guard-rail estimate the tokenizer engine calls `estimateTokensFast`: one definition of it, not two. */
export const estimateTokens = estimateTokensFast;

export interface TruncationResult {
  text: string;
  truncated: boolean;
  /** Estimated tokens of the original text. */
  originalTokens: number;
  /** Estimated tokens of the returned text, marker included. */
  tokens: number;
}

const omitted = (lines: number): string => `[… ${lines} line${lines === 1 ? '' : 's'} omitted …]`;
/** Markers use at most this many characters; kept out of the room the text itself gets. */
const MARKER_ROOM = 40;
const CLIPPED = ' [… line clipped …]';
/** A budget this small (in characters) cannot hold text plus a marker: return nothing. */
const MIN_USEFUL_CHARS = MARKER_ROOM;

function result(original: string, text: string): TruncationResult {
  return { text, truncated: text !== original, originalTokens: estimateTokens(original), tokens: estimateTokens(text) };
}

/** A line cut to `chars`, with a marker so nobody reads the stump as the whole line. */
function clipLine(line: string, chars: number, from: 'start' | 'end'): string {
  const room = Math.max(1, chars - CLIPPED.length);
  return from === 'start' ? `${line.slice(0, room)}${CLIPPED}` : `${CLIPPED.trimStart()} ${line.slice(line.length - room)}`;
}

/** Keep whole lines from the start while they fit `chars`; a first line that alone does not fit is clipped. */
function takeHead(lines: string[], chars: number, from: 'start' | 'end' = 'start'): string[] {
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    const cost = line.length + 1;
    if (used + cost > chars) break;
    kept.push(line);
    used += cost;
  }
  if (kept.length === 0 && lines[0] !== undefined && chars > 0) kept.push(clipLine(lines[0], chars, from));
  return kept;
}

function takeTail(lines: string[], chars: number): string[] {
  return takeHead([...lines].reverse(), chars, 'end').reverse();
}

const TRAILER = /^# \d+ more changed file/;

/** Split a unified diff into one chunk per file (a chunk starts at its `diff --git` line). */
function splitDiffFiles(lines: string[]): string[][] | null {
  if (!lines.some((l) => l.startsWith('diff --git '))) return null;
  const files: string[][] = [];
  for (const line of lines) {
    if (line.startsWith('diff --git ') || files.length === 0) files.push([line]);
    else files[files.length - 1]?.push(line);
  }
  return files;
}

/**
 * Smart: for a unified diff, share the budget out by file (small files whole, the rest equal parts) and
 * always keep each file's first line, its header, clipped if need be, so the reader sees *which* files
 * changed even when most of the body is gone. A trailing "N more changed files" note is its own piece and
 * is never cut. For any other text, keep the start and the end (60/40) and drop the middle, where code and
 * logs are least informative.
 */
function smart(text: string, chars: number): string {
  let lines = text.split('\n');
  const trailer: string[] = [];
  while (lines.length > 1 && TRAILER.test(lines[lines.length - 1] ?? '')) trailer.unshift(lines.pop() as string);
  const files = splitDiffFiles(lines);
  if (files && files.length > 1) {
    const trailerChars = trailer.reduce((n, l) => n + l.length + 1, 0);
    const shares = allocateBudget(files.map((f) => f.join('\n').length + 1), Math.max(0, chars - trailerChars));
    const parts = files.map((file, i) => {
      const share = shares[i] ?? 0;
      if (file.join('\n').length + 1 <= share) return file.join('\n');
      const marker = omitted(file.length - 1);
      if (share < (file[0]?.length ?? 0) + marker.length + 2) return clipFirst(file[0] ?? '', share);
      const kept = takeHead(file, share - marker.length - 1);
      return [...kept, omitted(file.length - kept.length)].join('\n');
    });
    return [...parts, ...trailer].join('\n');
  }
  lines = text.split('\n');
  const headChars = Math.floor(chars * 0.6);
  const head = takeHead(lines, headChars);
  const tail = takeTail(lines.slice(head.length), chars - headChars - MARKER_ROOM);
  const dropped = lines.length - head.length - tail.length;
  return dropped > 0 ? [...head, omitted(dropped), ...tail].join('\n') : [...head, ...tail].join('\n');
}

/** A diff header kept at any cost: clipped to its share (at least one character), with no marker when there is no room for one. */
function clipFirst(line: string, share: number): string {
  const room = Math.max(1, share - 1);
  return line.length <= room ? line : line.slice(0, room);
}

/**
 * Cut `text` to roughly `budgetTokens`. Text that already fits is returned as it is. A budget of 40
 * characters or fewer (10 tokens) yields the empty string, as does a non-positive one, because it cannot
 * hold a marker beside any text. The cut leaves a `[… N lines omitted …]` marker so a model, and a person
 * previewing, can tell something is missing; a single over-long line is cut with a `[… line clipped …]` one.
 */
export function truncateToBudget(text: string, budgetTokens: number, strategy: TruncationStrategy = 'smart'): TruncationResult {
  if (estimateTokens(text) <= budgetTokens) return result(text, text);
  const chars = budgetTokens * CHARS_PER_TOKEN;
  if (chars <= MIN_USEFUL_CHARS) return result(text, '');
  const lines = text.split('\n');
  let out: string;
  if (strategy === 'head') {
    const kept = takeHead(lines, chars - MARKER_ROOM);
    out = [...kept, ...(lines.length > kept.length ? [omitted(lines.length - kept.length)] : [])].join('\n');
  } else if (strategy === 'tail') {
    const kept = takeTail(lines, chars - MARKER_ROOM);
    out = [...(lines.length > kept.length ? [omitted(lines.length - kept.length)] : []), ...kept].join('\n');
  } else {
    out = smart(text, chars);
  }
  return result(text, out);
}

/**
 * Split a total budget over pieces of the given sizes (water-filling): a piece smaller than its fair
 * share keeps its size and the unused remainder is shared out among the larger ones. Returns one
 * allowance per input size, in order.
 */
export function allocateBudget(sizes: readonly number[], total: number): number[] {
  const out = sizes.map(() => 0);
  let remaining = Math.max(0, total);
  let open = sizes.map((_, i) => i);
  while (open.length > 0) {
    const share = Math.floor(remaining / open.length);
    const fits = open.filter((i) => (sizes[i] ?? 0) <= share);
    if (fits.length === 0) {
      for (const i of open) out[i] = share;
      break;
    }
    for (const i of fits) {
      out[i] = sizes[i] ?? 0;
      remaining -= sizes[i] ?? 0;
    }
    open = open.filter((i) => !fits.includes(i));
  }
  return out;
}
