import { LOOP_MODELS } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { estimateAll } from './engine';
import { findModelLimit, MODEL_CONTEXT_LIMITS, saturationFor, saturationLevel, simulateBudget } from './limits';

describe('MODEL_CONTEXT_LIMITS', () => {
  it('has a row for every Claude model the loops list, by its CLI id', () => {
    for (const m of LOOP_MODELS) if (m.cliModel) expect(findModelLimit(m.cliModel), m.cliModel).not.toBeNull();
  });
  it('has unique ids and positive windows', () => {
    expect(new Set(MODEL_CONTEXT_LIMITS.map((m) => m.id)).size).toBe(MODEL_CONTEXT_LIMITS.length);
    for (const m of MODEL_CONTEXT_LIMITS) expect(m.contextWindow).toBeGreaterThan(0);
  });
  it('knows no price rather than a guessed one for a model without one', () => {
    expect(findModelLimit('claude-opus-5-5')?.inputPerMTok).toBeUndefined();
    expect(findModelLimit('claude-haiku-4-5')?.inputPerMTok).toBe(1);
  });
});

describe('saturation', () => {
  it('names the level at the thresholds', () => {
    expect(saturationLevel(0.69)).toBe('ok');
    expect(saturationLevel(0.7)).toBe('warn');
    expect(saturationLevel(0.9)).toBe('critical');
    expect(saturationLevel(1)).toBe('critical');
    expect(saturationLevel(1.01)).toBe('over');
  });
  it('computes fraction, remaining and cost for one model', () => {
    const model = findModelLimit('claude-haiku-4-5')!;
    const s = saturationFor(model, 100_000);
    expect(s.fraction).toBe(0.5);
    expect(s.remaining).toBe(100_000);
    expect(s.inputCost).toBeCloseTo(0.1);
    expect(saturationFor(findModelLimit('claude-opus-5-5')!, 10).inputCost).toBeNull();
  });
  it('simulates every model with its own tokenizer', () => {
    const rows = simulateBudget(estimateAll('hello world '.repeat(5000)));
    expect(rows).toHaveLength(MODEL_CONTEXT_LIMITS.length);
    const claude = rows.find((r) => r.model.id === 'claude-haiku-4-5')!;
    const gpt = rows.find((r) => r.model.id === 'gpt-5-mini')!;
    expect(claude.tokens).toBeGreaterThanOrEqual(gpt.tokens);
  });
});
