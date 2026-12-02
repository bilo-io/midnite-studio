import { describe, expect, it } from 'vitest';

import { CHARS_PER_TOKEN, estimateAll, estimateTokensFast, estimateTokensFor, TOKENIZER_IDS } from './engine';

/**
 * Reference counts: what OpenAI's cl100k_base / o200k_base produce for these strings (they agree on all three).
 * No tokenizer is available offline in this repo, so these are the few counts known by heart, not a corpus; the
 * estimator is held to within one token on them, and the looser bounds below on longer text are property checks.
 */
const REFERENCE: { text: string; tokens: number }[] = [
  { text: 'hello world', tokens: 2 },
  { text: 'Hello, world!', tokens: 4 },
  { text: 'The quick brown fox jumps over the lazy dog', tokens: 9 },
  ];

const PROSE = 'Prompt templates keep the repeated parts of a request in one place. Variables are filled in when the prompt runs, and context from the repository is added within a token budget. '.repeat(20);
const CODE = `export function allocateBudget(sizes: number[], total: number): number[] {
  const sum = sizes.reduce((a, b) => a + b, 0);
  if (sum <= total) return sizes.slice();
  return sizes.map((size) => Math.floor((size / sum) * total));
}
`.repeat(20);
const MARKDOWN = '## Heading\n\n- item one\n- item two with `code`\n\n> quoted **bold** text and a [link](https://example.com/a/b)\n\n'.repeat(20);

describe('estimateTokensFor', () => {
  it('is within one token on a word the vocabulary splits (cl100k: "tiktoken is great!" is 6)', () => {
    expect(Math.abs(estimateTokensFor('tiktoken is great!', 'cl100k') - 6)).toBeLessThanOrEqual(1);
  });

  it('is 0 for empty text and a positive integer otherwise', () => {
    for (const id of TOKENIZER_IDS) {
      expect(estimateTokensFor('', id)).toBe(0);
      expect(estimateTokensFor(' ', id)).toBeGreaterThan(0);
      expect(Number.isInteger(estimateTokensFor('a b', id))).toBe(true);
    }
  });

  it('is within one token of the reference counts for cl100k and o200k', () => {
    for (const { text, tokens } of REFERENCE) {
      for (const id of ['cl100k', 'o200k'] as const) expect(Math.abs(estimateTokensFor(text, id) - tokens), `${id} ${text}`).toBeLessThanOrEqual(1);
    }
  });

  it('keeps long English prose within 25% of the 4-chars-per-token rule', () => {
    const ratio = estimateTokensFor(PROSE, 'cl100k') / estimateTokensFast(PROSE);
    expect(ratio).toBeGreaterThan(0.75);
    expect(ratio).toBeLessThan(1.25);
  });

  it('counts code and markdown above the prose density (punctuation costs tokens)', () => {
    expect(estimateTokensFor(CODE, 'cl100k') / CODE.length).toBeGreaterThan(estimateTokensFor(PROSE, 'cl100k') / PROSE.length);
    expect(estimateTokensFor(MARKDOWN, 'cl100k')).toBeGreaterThan(estimateTokensFast(MARKDOWN) * 0.7);
  });

  it('grows with the text and scales roughly linearly when it repeats', () => {
    const one = estimateTokensFor(CODE, 'o200k');
    const two = estimateTokensFor(CODE + CODE, 'o200k');
    expect(two).toBeGreaterThan(one);
    expect(Math.abs(two - 2 * one) / (2 * one)).toBeLessThan(0.02);
  });

  it('orders the tokenizers the way their vocabularies do: o200k <= cl100k <= claude', () => {
    for (const text of [PROSE, CODE, MARKDOWN]) {
      const c = estimateAll(text);
      expect(c.o200k).toBeLessThanOrEqual(c.cl100k);
      expect(c.cl100k).toBeLessThanOrEqual(c.claude);
    }
  });

  it('costs CJK per character, cheaper under o200k, and an emoji as several tokens', () => {
    const cjk = '日本語のテキストです'.repeat(10);
    expect(estimateTokensFor(cjk, 'cl100k')).toBeGreaterThan(cjk.length * 0.8);
    expect(estimateTokensFor(cjk, 'o200k')).toBeLessThan(estimateTokensFor(cjk, 'cl100k'));
    expect(estimateTokensFor('😀', 'cl100k')).toBeGreaterThanOrEqual(2);
  });

  it('treats a long unbroken run (a hash, a minified blob) as many tokens, not one', () => {
    expect(estimateTokensFor('a'.repeat(200), 'cl100k')).toBeGreaterThan(20);
  });

  it('splits digits into groups and counts a number accordingly', () => {
    expect(estimateTokensFor('1234567890', 'cl100k')).toBeGreaterThanOrEqual(4);
  });
});

describe('estimateTokensFor edge cases', () => {
  it('does not read a punctuation run that starts with a quote as a contraction', () => {
    expect(estimateTokensFor("'" + '='.repeat(40), 'cl100k')).toBeGreaterThan(10);
    expect(estimateTokensFor("it's", 'cl100k')).toBe(2);
  });
  it('keeps a decomposed accent with its word', () => {
    expect(estimateTokensFor('cafe\u0301', 'cl100k')).toBe(estimateTokensFor('caf\u00e9', 'cl100k'));
  });
});

describe('estimateTokensFast', () => {
  it('is the 4-characters-per-token guard rail the budget truncation uses', () => {
    expect(CHARS_PER_TOKEN).toBe(4);
    expect(estimateTokensFast('')).toBe(0);
    expect(estimateTokensFast('abcde')).toBe(2);
  });
});
