/**
 * Pure inline markdown formatting helpers for the block editor's selection
 * formatting toolbar. Each helper returns the updated block text and the
 * selection range to restore afterward.
 */

export interface FormatResult {
  text: string;
  start: number;
  end: number;
}

export type InlineFormatKind = 'bold' | 'italic' | 'underline' | 'strike' | 'code';

const MARKERS: Record<InlineFormatKind, { open: string; close: string }> = {
  bold: { open: '**', close: '**' },
  italic: { open: '*', close: '*' },
  underline: { open: '<u>', close: '</u>' },
  strike: { open: '~~', close: '~~' },
  code: { open: '`', close: '`' },
};

/**
 * Guard single `*` italic checks from matching the outer/inner half of `**` bold.
 */
function hasItalicBefore(text: string, start: number): boolean {
  if (start < 1 || text[start - 1] !== '*') return false;
  if (text[start - 2] === '*' && text[start - 3] !== '*') return false;
  return true;
}

function hasItalicAfter(text: string, end: number): boolean {
  if (text[end] !== '*') return false;
  if (text[end + 1] === '*' && text[end + 2] !== '*') return false;
  return true;
}

function isWrappedOutside(text: string, start: number, end: number, open: string, close: string): boolean {
  if (open === '*' && close === '*') {
    return hasItalicBefore(text, start) && hasItalicAfter(text, end);
  }
  return text.slice(start - open.length, start) === open && text.slice(end, end + close.length) === close;
}

function isWrappedInside(selected: string, open: string, close: string): boolean {
  if (selected.length < open.length + close.length) return false;
  if (!selected.startsWith(open) || !selected.endsWith(close)) return false;
  if (open === '*' && close === '*') {
    // Reject `**bold**` as italic unless it's `***both***`.
    if (selected.startsWith('**') && selected.endsWith('**') && !selected.startsWith('***')) {
      return false;
    }
  }
  return true;
}

/**
 * Check whether the current selection already has the given inline format
 * applied (either immediately inside or immediately outside the selection).
 */
export function hasInlineFormat(text: string, start: number, end: number, kind: InlineFormatKind): boolean {
  const { open, close } = MARKERS[kind];
  if (isWrappedOutside(text, start, end, open, close)) return true;
  const selected = text.slice(start, end);
  return isWrappedInside(selected, open, close);
}

/**
 * Toggle an inline markdown wrapper around `[start, end]`.
 * Keeps the inner text selected so pressing the button again cleanly unwraps.
 */
export function toggleInlineFormat(text: string, start: number, end: number, kind: InlineFormatKind): FormatResult {
  const { open, close } = MARKERS[kind];
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  const before = text.slice(0, lo);
  const selected = text.slice(lo, hi);
  const after = text.slice(hi);

  // Case 1: markers sit directly outside the selection.
  if (isWrappedOutside(text, lo, hi, open, close)) {
    const nextText = text.slice(0, lo - open.length) + selected + text.slice(hi + close.length);
    return { text: nextText, start: lo - open.length, end: hi - open.length };
  }

  // Case 2: markers sit at the edges of the selection itself.
  if (isWrappedInside(selected, open, close)) {
    const inner = selected.slice(open.length, selected.length - close.length);
    return { text: before + inner + after, start: lo, end: lo + inner.length };
  }

  // Case 3: wrap the selection.
  return {
    text: before + open + selected + close + after,
    start: lo + open.length,
    end: hi + open.length,
  };
}

export interface ParsedLink {
  label: string;
  url: string;
  replaceStart: number;
  replaceEnd: number;
}

const LINK_RE = /\[([^\]]*)\]\(([^)\s]+)\)/g;

/**
 * Return the markdown link covering or matching `[start, end]`, if any.
 */
export function parseMarkdownLink(text: string, start: number, end: number): ParsedLink | null {
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  LINK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = LINK_RE.exec(text)) !== null) {
    const mStart = m.index;
    const mEnd = mStart + m[0].length;
    if (lo >= mStart && hi <= mEnd) {
      return {
        label: m[1] ?? '',
        url: m[2] ?? '',
        replaceStart: mStart,
        replaceEnd: mEnd,
      };
    }
  }
  return null;
}

/**
 * Normalise a user-entered URL: leaves explicit schemes, absolute paths and
 * fragment links alone; prepends `https://` for bare domains.
 */
export function normalizeLinkUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Wrap the selection as `[text](url)` or update an existing link's URL.
 */
export function applyMarkdownLink(text: string, start: number, end: number, rawUrl: string): FormatResult {
  const url = normalizeLinkUrl(rawUrl);
  const existing = parseMarkdownLink(text, start, end);
  if (!url) {
    return existing ? removeMarkdownLink(text, start, end) : { text, start, end };
  }
  if (existing) {
    const next = `[${existing.label}](${url})`;
    return {
      text: text.slice(0, existing.replaceStart) + next + text.slice(existing.replaceEnd),
      start: existing.replaceStart,
      end: existing.replaceStart + next.length,
    };
  }
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  const label = text.slice(lo, hi) || url;
  const next = `[${label}](${url})`;
  return {
    text: text.slice(0, lo) + next + text.slice(hi),
    start: lo,
    end: lo + next.length,
  };
}

/**
 * Replace a markdown link covering `[start, end]` with its plain label text.
 */
export function removeMarkdownLink(text: string, start: number, end: number): FormatResult {
  const existing = parseMarkdownLink(text, start, end);
  if (!existing) return { text, start, end };
  return {
    text: text.slice(0, existing.replaceStart) + existing.label + text.slice(existing.replaceEnd),
    start: existing.replaceStart,
    end: existing.replaceStart + existing.label.length,
  };
}
