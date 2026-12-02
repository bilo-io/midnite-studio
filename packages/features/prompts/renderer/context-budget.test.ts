import { describe, expect, it } from 'vitest';

import { allocateBudget, estimateTokens, truncateToBudget } from './context-budget';

const lines = (n: number): string => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n');

describe('truncateToBudget', () => {
  it('returns text that fits unchanged', () => {
    const r = truncateToBudget('short', 100);
    expect(r).toMatchObject({ text: 'short', truncated: false });
  });

  it('head keeps the start and marks the cut', () => {
    const r = truncateToBudget(lines(200), 50, 'head');
    expect(r.truncated).toBe(true);
    expect(r.text.startsWith('line 1\n')).toBe(true);
    expect(r.text).toMatch(/\[… \d+ lines omitted …\]$/);
    expect(r.tokens).toBeLessThanOrEqual(50);
  });

  it('tail keeps the end and marks the cut', () => {
    const r = truncateToBudget(lines(200), 50, 'tail');
    expect(r.text.startsWith('[… ')).toBe(true);
    expect(r.text.endsWith('line 200')).toBe(true);
    expect(r.tokens).toBeLessThanOrEqual(50);
  });

  it('smart keeps both ends of plain text and drops the middle', () => {
    const r = truncateToBudget(lines(500), 80, 'smart');
    expect(r.text.startsWith('line 1\n')).toBe(true);
    expect(r.text.endsWith('line 500')).toBe(true);
    expect(r.text).toContain('lines omitted');
    expect(r.tokens).toBeLessThanOrEqual(80);
  });

  it('smart gives every file of a diff a share, so each header survives', () => {
    const file = (n: string): string => [`diff --git a/${n} b/${n}`, '@@ -1,3 +1,3 @@', ...Array.from({ length: 300 }, (_, i) => `+${n} ${i}`)].join('\n');
    const diff = ['a.ts', 'b.ts', 'c.ts'].map(file).join('\n');
    const r = truncateToBudget(diff, 150, 'smart');
    for (const n of ['a.ts', 'b.ts', 'c.ts']) expect(r.text).toContain(`diff --git a/${n} b/${n}`);
    expect(r.tokens).toBeLessThanOrEqual(150);
  });

  it('clips a single over-long line and says so', () => {
    for (const strategy of ['head', 'tail', 'smart'] as const) {
      const r = truncateToBudget('x'.repeat(10_000), 100, strategy);
      expect(r.text).toContain('[… line clipped …]');
      expect(r.text.length).toBeLessThan(500);
      expect(r.truncated).toBe(true);
    }
  });

  it('returns nothing for a budget of 40 characters or fewer', () => {
    expect(truncateToBudget('a\nb\nc\n'.repeat(100), 10, 'head').text).toBe('');
    expect(truncateToBudget('a\nb\nc\n'.repeat(100), 2, 'tail').text).toBe('');
    expect(truncateToBudget('a\nb\nc\n'.repeat(100), 10, 'smart').text).toBe('');
    expect(truncateToBudget('a\nb\nc\n'.repeat(100), 11, 'head').text).not.toBe('');
  });

  it('smart keeps every file header of a 41-file diff at 400 tokens', () => {
    const diff = Array.from({ length: 41 }, (_, i) => `diff --git a/f${i} b/f${i}\n@@ -1,1 +1,1 @@\n${'+x'.repeat(200)}`).join('\n');
    const r = truncateToBudget(diff, 400, 'smart');
    expect((r.text.match(/^diff --git/gm) ?? []).length).toBe(41);
    expect(r.tokens).toBeLessThanOrEqual(400);
  });

  it('smart keeps every header even when the budget is smaller than the headers need, and never cuts the trailer', () => {
    const diff = [
      ...Array.from({ length: 41 }, (_, i) => `diff --git a/f${i} b/f${i}\n${'+x'.repeat(300)}`),
      '# 7 more changed file(s) not shown: a, b, c, d, e, f, g',
    ].join('\n');
    const r = truncateToBudget(diff, 300, 'smart');
    for (let i = 0; i < 41; i++) expect(r.text).toContain(`diff --git a/f${i}`.slice(0, 12));
    expect((r.text.match(/^diff --git/gm) ?? []).length).toBe(41);
    expect(r.text.endsWith('# 7 more changed file(s) not shown: a, b, c, d, e, f, g')).toBe(true);
  });

  it('a zero budget yields empty text', () => {
    expect(truncateToBudget('abc', 0)).toMatchObject({ text: '', truncated: true });
    expect(truncateToBudget('', 0)).toMatchObject({ text: '', truncated: false });
  });
});

describe('allocateBudget', () => {
  it('lets small pieces keep their size and shares the rest', () => {
    expect(allocateBudget([10, 500, 500], 410)).toEqual([10, 200, 200]);
  });
  it('splits evenly when everything is large', () => {
    expect(allocateBudget([100, 100], 60)).toEqual([30, 30]);
  });
  it('gives everyone their size when the total is ample', () => {
    expect(allocateBudget([5, 6], 1000)).toEqual([5, 6]);
  });
  it('handles no pieces and a negative total', () => {
    expect(allocateBudget([], 10)).toEqual([]);
    expect(allocateBudget([5], -3)).toEqual([0]);
  });
});

it('estimateTokens rounds up', () => {
  expect(estimateTokens('abcde')).toBe(2);
});
