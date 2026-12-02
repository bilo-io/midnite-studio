import type { DiffLine, FileDiff } from '@midnite/studio-shared';

/**
 * Two model outputs as a `FileDiff` (Phase 110 Theme F), so the comparison shows them in the app's one diff
 * renderer. An LCS over lines with a word-level pass on paired changed lines; past `MAX_CELLS` it degrades to
 * "all removed, all added" rather than spending the render thread on a huge table.
 */

const MAX_CELLS = 1_000_000;

type Op = { kind: 'ctx' | 'add' | 'del'; text: string };

function lineOps(a: string[], b: string[]): Op[] {
  if (a.length * b.length > MAX_CELLS) {
    return [...a.map((text) => ({ kind: 'del' as const, text })), ...b.map((text) => ({ kind: 'add' as const, text }))];
  }
  const cols = b.length + 1;
  const lcs = new Uint32Array((a.length + 1) * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * cols + j] = a[i] === b[j] ? lcs[(i + 1) * cols + j + 1]! + 1 : Math.max(lcs[(i + 1) * cols + j]!, lcs[i * cols + j + 1]!);
    }
  }
  const out: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: 'ctx', text: a[i]! });
      i++;
      j++;
    } else if (lcs[(i + 1) * cols + j]! >= lcs[i * cols + j + 1]!) {
      out.push({ kind: 'del', text: a[i++]! });
    } else {
      out.push({ kind: 'add', text: b[j++]! });
    }
  }
  while (i < a.length) out.push({ kind: 'del', text: a[i++]! });
  while (j < b.length) out.push({ kind: 'add', text: b[j++]! });
  return out;
}

const splitLines = (text: string): string[] => (text === '' ? [] : text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'));

/** The span of `line` that differs from `other`, after their common prefix and suffix. Empty when identical. */
export function changedSpan(line: string, other: string): { start: number; end: number }[] {
  let start = 0;
  while (start < line.length && start < other.length && line[start] === other[start]) start++;
  let end = line.length;
  let otherEnd = other.length;
  while (end > start && otherEnd > start && line[end - 1] === other[otherEnd - 1]) {
    end--;
    otherEnd--;
  }
  return end > start ? [{ start, end }] : [];
}

/** `before` → `after` as one whole-text hunk (every line in context). `labels` name the two sides. */
export function outputDiff(before: string, after: string, labels: { before: string; after: string }): FileDiff {
  const ops = lineOps(splitLines(before), splitLines(after));
  const lines: DiffLine[] = [];
  let oldNo = 0;
  let newNo = 0;
  let insertions = 0;
  let deletions = 0;
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k]!;
    if (op.kind === 'ctx') {
      oldNo++;
      newNo++;
      lines.push({ kind: 'ctx', oldNo, newNo, text: op.text, ranges: [], noNewline: false });
      continue;
    }
    // Pair a deletion run with the addition run after it, line for line, for the intraline highlight.
    if (op.kind === 'del') {
      let delEnd = k;
      while (delEnd < ops.length && ops[delEnd]!.kind === 'del') delEnd++;
      let addEnd = delEnd;
      while (addEnd < ops.length && ops[addEnd]!.kind === 'add') addEnd++;
      const dels = ops.slice(k, delEnd);
      const adds = ops.slice(delEnd, addEnd);
      dels.forEach((d, n) => {
        oldNo++;
        deletions++;
        const pair = adds[n];
        lines.push({ kind: 'del', oldNo, newNo: null, text: d.text, ranges: pair ? changedSpan(d.text, pair.text) : [], noNewline: false });
      });
      adds.forEach((a, n) => {
        newNo++;
        insertions++;
        const pair = dels[n];
        lines.push({ kind: 'add', oldNo: null, newNo, text: a.text, ranges: pair ? changedSpan(a.text, pair.text) : [], noNewline: false });
      });
      k = addEnd - 1;
      continue;
    }
    newNo++;
    insertions++;
    lines.push({ kind: 'add', oldNo: null, newNo, text: op.text, ranges: [], noNewline: false });
  }
  return {
    path: labels.after,
    oldPath: labels.before,
    change: 'modified',
    binary: false,
    oldMode: null,
    newMode: null,
    hunks: lines.length === 0 ? [] : [{ oldStart: oldNo > 0 ? 1 : 0, oldLines: oldNo, newStart: newNo > 0 ? 1 : 0, newLines: newNo, heading: '', lines }],
    insertions,
    deletions,
    contextLines: lines.length,
    combined: false,
    truncated: false,
    droppedLines: 0,
  };
}
