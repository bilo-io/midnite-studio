import { LOOP_MODELS } from '@midnite/studio-shared';

import type { TokenizerId } from './engine';

/**
 * Context windows and approximate prices for the budget simulator (Phase 110 Theme C).
 *
 * Model ids are not invented here: the Claude rows are built from `LOOP_MODELS` (shared), so a model added or
 * renamed there appears here with the Claude defaults, and the other rows are the ids `ai-models.ts` already
 * names as each provider's cheap tier, plus the one local family a prompt template already mentions
 * (`llama3.1`). A window is a snapshot like every model table in this repo: `approximate` rows are a family
 * default rather than a figure read from the vendor's page, and a price is omitted rather than guessed.
 */
export interface ModelContextLimit {
  /** A model id as the rest of the app spells it (`claude-sonnet-5-5`, `gpt-5-mini`). */
  id: string;
  label: string;
  /** Tokens the model can hold, prompt plus reply. */
  contextWindow: number;
  /** The tokenizer whose estimate best matches this model's own. */
  tokenizer: TokenizerId;
  /** US dollars per million input tokens, when known. */
  inputPerMTok?: number;
  /** US dollars per million output tokens, when known. */
  outputPerMTok?: number;
  /** True when the window is a family default, not a published figure for this exact model. */
  approximate: boolean;
}

/** The Claude family's standard window; the 1M-token variants are opt-in and not assumed. */
export const CLAUDE_CONTEXT_WINDOW = 200_000;

const CLAUDE_PRICES: Readonly<Record<string, { in: number; out: number }>> = {
  'claude-haiku-4-5': { in: 1, out: 5 },
};

const CLAUDE_LIMITS: ModelContextLimit[] = LOOP_MODELS.filter((m) => m.cliModel !== null).map((m) => {
  const cli = m.cliModel as string;
  const price = CLAUDE_PRICES[cli];
  return {
    id: cli,
    label: m.label,
    contextWindow: CLAUDE_CONTEXT_WINDOW,
    tokenizer: 'claude',
    ...(price ? { inputPerMTok: price.in, outputPerMTok: price.out } : {}),
    approximate: true,
  };
});

export const MODEL_CONTEXT_LIMITS: readonly ModelContextLimit[] = [
  ...CLAUDE_LIMITS,
  { id: 'gpt-5-mini', label: 'GPT-5 mini', contextWindow: 400_000, tokenizer: 'o200k', inputPerMTok: 0.25, outputPerMTok: 2, approximate: false },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', contextWindow: 1_048_576, tokenizer: 'o200k', inputPerMTok: 0.3, outputPerMTok: 2.5, approximate: true },
  { id: 'grok-4-fast', label: 'Grok 4 Fast', contextWindow: 2_000_000, tokenizer: 'o200k', inputPerMTok: 0.2, outputPerMTok: 0.5, approximate: true },
  { id: 'llama3.1', label: 'Llama 3.1 (local)', contextWindow: 128_000, tokenizer: 'llama3', inputPerMTok: 0, outputPerMTok: 0, approximate: false },
];

export function findModelLimit(modelId: string): ModelContextLimit | null {
  return MODEL_CONTEXT_LIMITS.find((m) => m.id === modelId) ?? null;
}

export type SaturationLevel = 'ok' | 'warn' | 'critical' | 'over';

/** Used at or above this fraction of the window the gauge warns / turns critical. */
export const SATURATION_WARN = 0.7;
export const SATURATION_CRITICAL = 0.9;

export interface Saturation {
  model: ModelContextLimit;
  tokens: number;
  /** Fraction of the window used; may exceed 1. */
  fraction: number;
  level: SaturationLevel;
  /** Tokens left in the window; negative once the prompt is over it. */
  remaining: number;
  /** Input cost in US dollars, or null when the model has no known price. */
  inputCost: number | null;
}

export function saturationLevel(fraction: number): SaturationLevel {
  if (fraction > 1) return 'over';
  if (fraction >= SATURATION_CRITICAL) return 'critical';
  if (fraction >= SATURATION_WARN) return 'warn';
  return 'ok';
}

/** One model's gauge for a prompt of `tokens` tokens, already counted with that model's tokenizer. */
export function saturationFor(model: ModelContextLimit, tokens: number): Saturation {
  const fraction = tokens / model.contextWindow;
  return {
    model,
    tokens,
    fraction,
    level: saturationLevel(fraction),
    remaining: model.contextWindow - tokens,
    inputCost: model.inputPerMTok === undefined ? null : (tokens / 1_000_000) * model.inputPerMTok,
  };
}

/** Every model's gauge for a prompt, given a counter per tokenizer (`TokenCounts` from the engine or the worker). */
export function simulateBudget(counts: Readonly<Record<TokenizerId, number>>, models: readonly ModelContextLimit[] = MODEL_CONTEXT_LIMITS): Saturation[] {
  return models.map((model) => saturationFor(model, counts[model.tokenizer]));
}
