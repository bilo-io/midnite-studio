import { describe, expect, it } from 'vitest';

import {
  fold,
  highlightSegments,
  matchEntry,
  MATCH_SCORE,
  searchSettings,
  tokenize,
  type SettingsSearchEntry,
} from './settings-search';

/** Settings search's pure half: folding, the every-token rule, ranking and highlight runs. */
const entry = (
  over: Partial<SettingsSearchEntry> & Pick<SettingsSearchEntry, 'id' | 'label'>,
): SettingsSearchEntry => ({
  pageId: 'appearance',
  kind: 'setting',
  ...over,
});

const marked = (text: string, query: string) =>
  highlightSegments(text, query)
    .map((s) => (s.match ? `[${s.text}]` : s.text))
    .join('');

describe('fold and tokenize', () => {
  it('folds case and diacritics', () => {
    expect(fold('Thème Café ÅNGSTRÖM')).toBe('theme cafe angstrom');
  });

  it('splits on anything that is not a letter or digit', () => {
    expect(tokenize('  Dark-mode,  FONT_size ')).toEqual(['dark', 'mode', 'font', 'size']);
    expect(tokenize('  ')).toEqual([]);
  });
});

describe('matchEntry', () => {
  const theme = entry({
    id: 't',
    label: 'Theme',
    section: 'Look',
    description: 'Pick a palette',
    keywords: ['dark mode'],
  });

  it('needs every token to match somewhere', () => {
    expect(matchEntry(theme, ['the', 'dark'])).not.toBeNull();
    expect(matchEntry(theme, ['the', 'zebra'])).toBeNull();
  });

  it('matches word starts in label, section, description and keywords, accent-blind', () => {
    expect(matchEntry(theme, tokenize('thé'))?.fields.has('label')).toBe(true);
    expect(matchEntry(theme, ['look'])?.fields.has('section')).toBe(true);
    expect(matchEntry(theme, ['palette'])?.fields.has('description')).toBe(true);
    expect(matchEntry(theme, ['mode'])?.fields.has('keywords')).toBe(true);
  });

  it('does not match mid-word outside the label, nor mid-word in the label for short tokens', () => {
    expect(matchEntry(theme, ['ark'])).toBeNull();
    expect(matchEntry(theme, ['em'])).toBeNull();
    expect(matchEntry(theme, ['eme'])).not.toBeNull();
  });

  it('forgives one typo on a token of four or more, and never on shorter ones', () => {
    const appearance = entry({ id: 'a', label: 'Appearance' });
    for (const typo of ['apperance', 'appaerance', 'apearance', 'appearrance']) {
      expect(matchEntry(appearance, [typo]), typo).not.toBeNull();
    }
    expect(matchEntry(appearance, ['apx'])).toBeNull();
    expect(matchEntry(appearance, ['zzzearance'])).toBeNull();
  });
});

describe('ranking', () => {
  const tokens = ['term'];
  const score = (e: SettingsSearchEntry) => matchEntry(e, tokens)?.score ?? -1;

  it('ranks label start > label word > label inside > section > keyword > description > fuzzy', () => {
    const start = entry({ id: '1', label: 'Terminal font' });
    const word = entry({ id: '2', label: 'Open terminal' });
    const inside = entry({ id: '3', label: 'Determine' });
    const section = entry({ id: '4', label: 'Font', section: 'Terminal' });
    const keyword = entry({ id: '5', label: 'Font', keywords: ['terminal'] });
    const description = entry({ id: '6', label: 'Font', description: 'Used by the terminal' });
    const fuzzy = entry({ id: '7', label: 'Tarm settings' });
    const scores = [start, word, inside, section, keyword, description, fuzzy].map(score);
    expect(scores.every((s) => s > 0)).toBe(true);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect(Math.round(scores[0] as number)).toBe(MATCH_SCORE.labelStart);
  });

  it('prefers the shorter label for the same hit', () => {
    expect(score(entry({ id: 'a', label: 'Terminal' }))).toBeGreaterThan(
      score(entry({ id: 'b', label: 'Terminal font family' })),
    );
  });
});

describe('searchSettings', () => {
  const index: SettingsSearchEntry[] = [
    {
      id: 'page:appearance',
      pageId: 'appearance',
      kind: 'page',
      label: 'Appearance',
      keywords: ['dark mode'],
    },
    { id: 's:theme', pageId: 'appearance', kind: 'section', label: 'Theme', keywords: [] },
    {
      id: 'page:terminal',
      pageId: 'terminal',
      kind: 'page',
      label: 'Terminal',
      keywords: ['shell'],
    },
    {
      id: 'k:termTheme',
      pageId: 'terminal',
      kind: 'setting',
      label: 'Terminal theme',
      description: 'Colours for the shell',
    },
    {
      id: 'page:chords',
      pageId: 'chords',
      kind: 'page',
      label: 'Keyboard shortcuts',
      keywords: ['keybindings'],
    },
  ];

  it('returns nothing for an empty query', () => {
    expect(searchSettings(index, '   ')).toEqual([]);
  });

  it('groups hits by page, best page first, entries best first', () => {
    const results = searchSettings(index, 'theme');
    expect(results.map((r) => r.pageId)).toEqual(['appearance', 'terminal']);
    expect(results[0]?.page).toBeUndefined();
    expect(results[0]?.entries.map((h) => h.entry.id)).toEqual(['s:theme']);
    expect(results[1]?.entries.map((h) => h.entry.id)).toEqual(['k:termTheme']);
  });

  it('finds a page by a synonym its title does not say', () => {
    expect(searchSettings(index, 'dark').map((r) => r.pageId)).toEqual(['appearance']);
    expect(searchSettings(index, 'keybind').map((r) => r.pageId)).toEqual(['chords']);
  });

  it("lets the page's own words narrow its entries, but never stand in for them", () => {
    const results = searchSettings(index, 'dark theme');
    expect(results.map((r) => r.pageId)).toEqual(['appearance']);
    expect(results[0]?.entries.map((h) => h.entry.id)).toEqual(['s:theme']);
    expect(results[0]?.entries[0]?.fields.has('page')).toBe(true);
    // "shell" is only a Terminal synonym: the page matches, its entries do not ride along on it.
    const shell = searchSettings(index, 'shell');
    expect(shell.find((r) => r.pageId === 'terminal')?.page).toBeDefined();
    expect(shell.find((r) => r.pageId === 'terminal')?.entries.map((h) => h.entry.id)).toEqual([
      'k:termTheme',
    ]);
  });

  it('breaks score ties by the given page order', () => {
    const tied: SettingsSearchEntry[] = [
      { id: 'page:a', pageId: 'a', kind: 'page', label: 'Memory' },
      { id: 'page:b', pageId: 'b', kind: 'page', label: 'Memory' },
    ];
    expect(searchSettings(tied, 'mem').map((r) => r.pageId)).toEqual(['a', 'b']);
    expect(searchSettings(tied, 'mem', ['b', 'a']).map((r) => r.pageId)).toEqual(['b', 'a']);
  });
});

describe('highlightSegments', () => {
  it('marks word-start runs for each token', () => {
    expect(marked('Terminal theme', 'the term')).toBe('[Term]inal [the]me');
  });

  it('marks inside a word only for tokens of three or more that start no word', () => {
    expect(marked('Determine', 'term')).toBe('De[term]ine');
    expect(marked('Determine', 'te')).toBe('Determine');
  });

  it('merges overlapping runs and keeps the original characters', () => {
    expect(marked('Thème', 'the them')).toBe('[Thèm]e');
    const segments = highlightSegments('Thème', 'the');
    expect(segments.map((s) => s.text).join('')).toBe('Thème');
  });

  it('returns the text whole when nothing matches (a fuzzy-only hit)', () => {
    expect(highlightSegments('Appearance', 'apperance')).toEqual([
      { text: 'Appearance', match: false },
    ]);
    expect(highlightSegments('Appearance', '')).toEqual([{ text: 'Appearance', match: false }]);
  });
});
