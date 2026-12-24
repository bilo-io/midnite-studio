/**
 * Settings search — the pure half (no React, no DOM): folding, matching, ranking and highlight
 * segmentation over a flat list of {@link SettingsSearchEntry}. The index itself is built from the
 * registries that already describe every page (`settings-search-index.ts`); this file only knows
 * entries and queries, so it is unit-tested on its own.
 *
 * The rule, the macOS System Settings one: every query token must match the start of some word in an
 * entry's label, section, description or keywords. A label hit outranks a section hit, which outranks a
 * description or keyword hit. A token of three or more characters may also match inside a label word
 * (ranked below every word-start label hit), and a token of four or more may be one typo away from a
 * label or keyword word start (ranked last) — enough to forgive "apperance", never enough to surprise.
 */

export type SettingsSearchEntry = {
  /** Unique across the index. */
  id: string;
  /** The page this entry opens (a `SettingsPageKey`; kept a string so this file stays registry-free). */
  pageId: string;
  /** `page`: the page itself. `section`: a heading on it. `setting`: one control. */
  kind: 'page' | 'section' | 'setting';
  label: string;
  description?: string;
  /** The label of the section the entry sits in, shown before it and matched too. */
  section?: string;
  keywords?: readonly string[];
  /** What to scroll to once the page is open: a `data-settings-section` slug and/or a `data-setting-key`. */
  anchor?: { section?: string; key?: string };
};

/** How a token matched, best first. The number is its score. */
export const MATCH_SCORE = {
  labelStart: 100,
  labelWord: 80,
  labelInside: 50,
  section: 40,
  keyword: 30,
  description: 25,
  fuzzyLabel: 15,
  fuzzyKeyword: 8,
  /** A token the entry's page answers (its title or synonyms) — context, never enough on its own. */
  page: 5,
} as const;

export type MatchField = 'label' | 'section' | 'description' | 'keywords' | 'page';

export type SettingsSearchHit = {
  entry: SettingsSearchEntry;
  score: number;
  /** The fields any token matched, so the UI can show the line that explains a non-label hit. */
  fields: ReadonlySet<MatchField>;
};

export type SettingsSearchPageResult = {
  pageId: string;
  /** The page's own entry, when the page title (or its keywords) matched. */
  page?: SettingsSearchHit;
  /** Matched sections and settings on the page, best first. */
  entries: SettingsSearchHit[];
  score: number;
};

const DIACRITICS = /\p{M}+/gu;

/** One character folded: lower-case, accents stripped. May be empty (a lone combining mark) or longer than one. */
const foldChar = (char: string): string =>
  char.normalize('NFD').replace(DIACRITICS, '').toLowerCase();

/** Case- and diacritic-insensitive form of `text`. */
export function fold(text: string): string {
  let out = '';
  for (const char of text) out += foldChar(char);
  return out;
}

/**
 * `text` folded, plus a map from each folded index back to the original string's UTF-16 index, so
 * a range found in the folded text highlights the right characters of the original.
 */
function foldWithMap(text: string): { folded: string; map: number[] } {
  let folded = '';
  const map: number[] = [];
  let index = 0;
  for (const char of text) {
    const f = foldChar(char);
    for (let i = 0; i < f.length; i += 1) map.push(index);
    folded += f;
    index += char.length;
  }
  map.push(text.length);
  return { folded, map };
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** The query's tokens: folded, split on anything that is not a letter or digit. */
export function tokenize(query: string): string[] {
  return fold(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

/** Start offsets of every word in a folded string: a letter or digit that follows anything else. */
function wordStarts(folded: string): number[] {
  const starts: number[] = [];
  let prevWord = false;
  for (let i = 0; i < folded.length; i += 1) {
    const isWord = WORD_CHAR.test(folded[i] as string);
    if (isWord && !prevWord) starts.push(i);
    prevWord = isWord;
  }
  return starts;
}

/** True when `a` and `b` (same length) are at most one substitution or one adjacent transposition apart. */
function withinOneEdit(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const diffs: number[] = [];
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      diffs.push(i);
      if (diffs.length > 2) return false;
    }
  }
  if (diffs.length <= 1) return true;
  const [i, j] = diffs as [number, number];
  return j === i + 1 && a[i] === b[j] && a[j] === b[i];
}

/** True when `token` is one edit from the start of a word of `folded` — a substitution, a transposition, a dropped or an extra letter. */
function fuzzyWordPrefix(folded: string, token: string): boolean {
  if (token.length < 4) return false;
  for (const start of wordStarts(folded)) {
    const word = folded.slice(start).match(/^[\p{L}\p{N}]+/u)?.[0] ?? '';
    if (word.startsWith(token)) return true;
    // Same length: substitution / transposition.
    if (word.length >= token.length && withinOneEdit(word.slice(0, token.length), token))
      return true;
    // A dropped letter in the query ("apearance"): the word prefix is one longer.
    if (word.length > token.length && oneDeletionApart(word.slice(0, token.length + 1), token))
      return true;
    // An extra letter in the query ("appearrance"): the token is one longer.
    if (word.length >= token.length - 1 && oneDeletionApart(token, word.slice(0, token.length - 1)))
      return true;
  }
  return false;
}

/** True when deleting exactly one character of `longer` gives `shorter`. */
function oneDeletionApart(longer: string, shorter: string): boolean {
  if (longer.length !== shorter.length + 1) return false;
  let i = 0;
  while (i < shorter.length && longer[i] === shorter[i]) i += 1;
  return longer.slice(i + 1) === shorter.slice(i);
}

const hasWordPrefix = (folded: string, token: string): boolean =>
  wordStarts(folded).some((start) => folded.startsWith(token, start));

type Folded = { label: string; section: string; description: string; keywords: string[] };

const foldedCache = new WeakMap<SettingsSearchEntry, Folded>();

function folded(entry: SettingsSearchEntry): Folded {
  let cached = foldedCache.get(entry);
  if (!cached) {
    cached = {
      label: fold(entry.label),
      section: fold(entry.section ?? ''),
      description: fold(entry.description ?? ''),
      keywords: (entry.keywords ?? []).map(fold),
    };
    foldedCache.set(entry, cached);
  }
  return cached;
}

/** The best way one token matches an entry, or `null`. */
function matchToken(f: Folded, token: string): { score: number; field: MatchField } | null {
  if (f.label.startsWith(token)) return { score: MATCH_SCORE.labelStart, field: 'label' };
  if (hasWordPrefix(f.label, token)) return { score: MATCH_SCORE.labelWord, field: 'label' };
  if (token.length >= 3 && f.label.includes(token))
    return { score: MATCH_SCORE.labelInside, field: 'label' };
  if (hasWordPrefix(f.section, token)) return { score: MATCH_SCORE.section, field: 'section' };
  if (f.keywords.some((k) => hasWordPrefix(k, token)))
    return { score: MATCH_SCORE.keyword, field: 'keywords' };
  if (hasWordPrefix(f.description, token))
    return { score: MATCH_SCORE.description, field: 'description' };
  if (fuzzyWordPrefix(f.label, token)) return { score: MATCH_SCORE.fuzzyLabel, field: 'label' };
  if (f.keywords.some((k) => fuzzyWordPrefix(k, token)))
    return { score: MATCH_SCORE.fuzzyKeyword, field: 'keywords' };
  return null;
}

/**
 * Score one entry against tokens: the sum of each token's best match, or `null` when any token misses.
 * With a `page` (the entry's page entry), a token the entry misses may be answered by the page's title
 * or synonyms instead — "dark theme" finds Appearance › Theme because "dark" is an Appearance word —
 * but at least one token must hit the entry itself.
 */
export function matchEntry(
  entry: SettingsSearchEntry,
  tokens: readonly string[],
  page?: SettingsSearchEntry,
): SettingsSearchHit | null {
  if (tokens.length === 0) return null;
  const f = folded(entry);
  const context = page && page !== entry ? folded(page) : null;
  let score = 0;
  let own = 0;
  const fields = new Set<MatchField>();
  for (const token of tokens) {
    const hit = matchToken(f, token);
    if (hit) {
      own += 1;
      score += hit.score;
      fields.add(hit.field);
      continue;
    }
    if (
      context &&
      (hasWordPrefix(context.label, token) || context.keywords.some((k) => hasWordPrefix(k, token)))
    ) {
      score += MATCH_SCORE.page;
      fields.add('page');
      continue;
    }
    return null;
  }
  if (own === 0) return null;
  // A shorter label is the more exact hit for the same tokens ("Theme" before "Theme colour override").
  score -= Math.min(f.label.length, 60) / 100;
  return { entry, score, fields };
}

/**
 * Run `query` over `entries`, grouped by page. Pages come back best hit first (ties keep `pageOrder`,
 * then index order); within a page, entries best first. An empty query returns `[]`.
 */
export function searchSettings(
  entries: readonly SettingsSearchEntry[],
  query: string,
  pageOrder: readonly string[] = [],
): SettingsSearchPageResult[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];
  const byPage = new Map<string, SettingsSearchPageResult>();
  const firstSeen = new Map<string, number>();
  const pageEntry = new Map<string, SettingsSearchEntry>();
  for (const entry of entries) if (entry.kind === 'page') pageEntry.set(entry.pageId, entry);
  entries.forEach((entry, index) => {
    if (!firstSeen.has(entry.pageId)) firstSeen.set(entry.pageId, index);
    const hit = matchEntry(entry, tokens, pageEntry.get(entry.pageId));
    if (!hit) return;
    let page = byPage.get(entry.pageId);
    if (!page) {
      page = { pageId: entry.pageId, entries: [], score: 0 };
      byPage.set(entry.pageId, page);
    }
    if (entry.kind === 'page') page.page = hit;
    else page.entries.push(hit);
    page.score = Math.max(page.score, hit.score);
  });
  const rank = (pageId: string): number => {
    const ordered = pageOrder.indexOf(pageId);
    return ordered === -1 ? pageOrder.length + (firstSeen.get(pageId) ?? 0) : ordered;
  };
  const results = [...byPage.values()];
  for (const page of results) page.entries.sort((a, b) => b.score - a.score);
  return results.sort((a, b) => b.score - a.score || rank(a.pageId) - rank(b.pageId));
}

export type HighlightSegment = { text: string; match: boolean };

/**
 * `text` split into plain and matched runs for `query`: every place a token starts a word (and, for a
 * token of three or more, anywhere inside one) is marked, overlapping runs merged. Folding is per
 * character, so "Théme" marks "Thé" for "the". A fuzzy-only hit marks nothing — the row still shows,
 * it just has no exact substring to point at.
 */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const tokens = tokenize(query);
  if (tokens.length === 0 || text.length === 0) return [{ text, match: false }];
  const { folded: f, map } = foldWithMap(text);
  const starts = new Set(wordStarts(f));
  const ranges: [number, number][] = [];
  for (const token of tokens) {
    let found = false;
    for (const start of starts) {
      if (f.startsWith(token, start)) {
        ranges.push([start, start + token.length]);
        found = true;
      }
    }
    if (!found && token.length >= 3) {
      let at = f.indexOf(token);
      while (at !== -1) {
        ranges.push([at, at + token.length]);
        at = f.indexOf(token, at + 1);
      }
    }
  }
  if (ranges.length === 0) return [{ text, match: false }];
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [from, to] of merged) {
    const start = map[from] as number;
    const end = map[to] as number;
    if (start > cursor) segments.push({ text: text.slice(cursor, start), match: false });
    if (end > start) segments.push({ text: text.slice(start, end), match: true });
    cursor = Math.max(cursor, end);
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });
  return segments;
}
