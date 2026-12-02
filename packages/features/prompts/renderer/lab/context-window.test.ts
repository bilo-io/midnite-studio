import { describe, expect, it } from 'vitest';

import type { ModelContextLimit } from '../tokenizer/limits';
import { contextWindowBreakdown, paddingFor, PADDING_MAX_TOKENS, splitPromptTokens, windowLevel } from './context-window';

const model = (contextWindow: number): ModelContextLimit => ({ id: 'm', label: 'M', contextWindow, tokenizer: 'claude', approximate: false });
const text = (n: number): string => 'x'.repeat(n);
const resolved = (n: number) => [{ token: '{{repo.diff}}', text: text(n), tokens: 0, originalTokens: 0, truncated: false }] as never;

describe('windowLevel', () => {
  it('warns from 80% and is over only past 100%', () => {
    expect(windowLevel(0.79)).toBe('ok');
    expect(windowLevel(0.8)).toBe('warn');
    expect(windowLevel(1)).toBe('warn');
    expect(windowLevel(1.0001)).toBe('over');
  });
});

describe('paddingFor', () => {
  it('is 5% of the window, capped', () => {
    expect(paddingFor(100_000)).toBe(5_000);
    expect(paddingFor(2_000_000)).toBe(PADDING_MAX_TOKENS);
  });
});

describe('splitPromptTokens', () => {
  it('sums to the total and takes repo text out of the other parts', () => {
    const r = splitPromptTokens(1000, { system: text(200), user: text(800), resolved: resolved(500) });
    expect(r.system + r.repo + r.user).toBe(1000);
    expect(r.repo).toBe(500);
    expect(r.system).toBeLessThan(r.user);
  });
  it('puts an empty prompt at zero and ignores failed tokens', () => {
    expect(splitPromptTokens(0, { system: '', user: '', resolved: [] })).toEqual({ system: 0, repo: 0, user: 0 });
    const failed = [{ token: 't', text: text(50), tokens: 0, originalTokens: 0, truncated: false, error: 'x' }] as never;
    expect(splitPromptTokens(100, { system: '', user: text(100), resolved: failed }).repo).toBe(0);
  });
});

describe('contextWindowBreakdown', () => {
  it('lays segments over the window with markers at 80% and 100%', () => {
    const b = contextWindowBreakdown(model(10_000), 4_000, { system: text(100), user: text(100), resolved: [] });
    expect(b.promptTokens).toBe(4_000);
    expect(b.totalTokens).toBe(4_500);
    expect(b.fraction).toBeCloseTo(0.45);
    expect(b.level).toBe('ok');
    expect(b.scale.warnPercent).toBeCloseTo(80);
    expect(b.scale.limitPercent).toBeCloseTo(100);
    expect(b.segments.reduce((n, s) => n + s.widthPercent, 0)).toBeCloseTo(45);
  });
  it('flags warn at 80% including padding', () => {
    expect(contextWindowBreakdown(model(10_000), 7_500, { system: '', user: text(10), resolved: [] }).level).toBe('warn');
  });
  it('rescales the bar when the prompt overflows, keeping the cutoff in view', () => {
    const b = contextWindowBreakdown(model(1_000), 3_000, { system: '', user: text(10), resolved: [] });
    expect(b.level).toBe('over');
    expect(b.remaining).toBeLessThan(0);
    expect(b.segments.reduce((n, s) => n + s.widthPercent, 0)).toBeCloseTo(100);
    expect(b.scale.limitPercent).toBeCloseTo((1_000 / b.totalTokens) * 100);
    expect(b.scale.limitPercent).toBeLessThan(100);
  });
});
