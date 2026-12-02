/**
 * Token-budget truncation (Phase 110 Theme B). Injected context can dwarf the prompt around it, so each
 * piece is cut to a budget by one of three strategies before it is substituted in.
 *
 * A "token" here is an estimate (`CHARS_PER_TOKEN` characters), not a tokenizer's count: the budget is a
 * guard rail against a 2 MB diff, not an exact fit, and a real tokenizer is model-specific.
 */

export const CHARS_PER_TOKEN = 4;

export type TruncationStrategy = 'head' | 'tail' | 'smart';
export const TRUNCATION_STRATEGIES: readonly TruncationStrategy[] = ['head', 'tail', 'smart'];

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export interface TruncationResult {
  text: string;
  truncated: boolean;
  /** Estimated tokens of the original text. */
  originalTokens: number;
  /** Estimated tokens of the returned text, marker included. */
  tokens: number;
}

const omitted = (lines: number): string => `[… ${lines} line${lines === 1 ? '' : 's'} omitted …]`;

function result(original: string, text: string): TruncationResult {
  return { text, truncated: text !== original, originalTokens: estimateTokens(original), tokens: estimateTokens(text) };
}

/** Keep whole lines from the start while they fit `chars`; always at least a clipped first line. */
function takeHead(lines: string[], chars: number): string[] {
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    const cost = line.length + 1;
    if (used + cost > chars) break;
    kept.push(line);
    used += cost;
  }
  if (kept.length === 0 && lines[0] !== undefined && chars > 0) kept.push(lines[0].slice(0, chars));
  return kept;
}

function takeTail(lines: string[], chars: number): string[] {
  return takeHead([...lines].reverse(), chars).reverse();
}

/** Split a unified diff into one chunk per file (a chunk starts at its `diff --git` line). */
function splitDiffFiles(lines: string[]): string[][] | null {
  const files: string[][] = [];
  for (const line of lines) {
    if (line.startsWith('diff --git ') || files.length === 0) files.push([line]);
    else files[files.length - 1]?.push(line);
  }
  return lines.some((l) => l.startsWith('diff --git ')) ? files : null;
}

/**
 * Smart: for a unified diff, give every file an equal share and keep each file's header and first
 * hunk lines, so the reader sees *which* files changed even when most of the body is gone. For any
 * other text, keep the start and the end (60/40) and drop the middle, where code and logs are least
 * informative.
 */
function smart(text: string, chars: number): string {
  const lines = text.split('\n');
  const files = splitDiffFiles(lines);
  if (files && files.length > 1) {
    const share = Math.max(1, Math.floor(chars / files.length));
    return files
      .map((file) => {
        const size = file.join('\n').length + 1;
        if (size <= share) return file.join('\n');
        const kept = takeHead(file, Math.max(0, share - 40));
        return [...kept, omitted(file.length - kept.length)].join('\n');
      })
      .join('\n');
  }
  const headChars = Math.floor(chars * 0.6);
  const head = takeHead(lines, headChars);
  const tail = takeTail(lines.slice(head.length), chars - headChars - 40);
  const dropped = lines.length - head.length - tail.length;
  return dropped > 0 ? [...head, omitted(dropped), ...tail].join('\n') : [...head, ...tail].join('\n');
}

/**
 * Cut `text` to roughly `budgetTokens`. Text that already fits is returned as it is. A non-positive
 * budget yields the empty string (marked truncated unless the text was empty). The cut leaves a
 * `[… N lines omitted …]` marker so a model, and a person previewing, can tell something is missing.
 */
export function truncateToBudget(text: string, budgetTokens: number, strategy: TruncationStrategy = 'smart'): TruncationResult {
  if (estimateTokens(text) <= budgetTokens) return result(text, text);
  if (budgetTokens <= 0) return result(text, '');
  const chars = budgetTokens * CHARS_PER_TOKEN;
  const lines = text.split('\n');
  let out: string;
  if (strategy === 'head') {
    const kept = takeHead(lines, chars - 40);
    out = [...kept, omitted(lines.length - kept.length)].join('\n');
  } else if (strategy === 'tail') {
    const kept = takeTail(lines, chars - 40);
    out = [omitted(lines.length - kept.length), ...kept].join('\n');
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
