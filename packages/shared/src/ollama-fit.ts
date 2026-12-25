import { z } from 'zod';

import { AGENT_MIN_CONTEXT_LENGTH } from './ollama';

/** The Mac the models run on: what decides which of them are usable. */
export const OllamaMachineSchema = z.object({
  /** e.g. `Apple M5`. */
  chip: z.string(),
  /** Bytes. */
  totalMemory: z.number().positive(),
});
export type OllamaMachine = z.infer<typeof OllamaMachineSchema>;

const GIB = 1024 ** 3;

/** The share of a Mac's memory its GPU may use: Ollama reports 17.8 of 24 GiB. */
const GPU_SHARE = 0.74;
/** What a loaded model needs on top of its file before it has read anything. */
const LOADED_OVERHEAD = GIB;
/** Room for the long prompts a coding CLI sends. */
const CODING_HEADROOM = 4 * GIB;

/**
 * Whether a model of `size` bytes on disk runs entirely on the GPU. `tight`
 * loads, but a long conversation may not fit. An estimate: the exact need
 * depends on the model's architecture and how much context is in use.
 */
export type OllamaModelFit = 'fits' | 'tight' | 'too-big';

export function ollamaModelFit(size: number, totalMemory: number): OllamaModelFit {
  const budget = totalMemory * GPU_SHARE;
  if (size + LOADED_OVERHEAD > budget) return 'too-big';
  return size + CODING_HEADROOM > budget ? 'tight' : 'fits';
}

/** Tokens in the turn {@link codingTurnSeconds} estimates: a coding CLI's opening prompt, and a short answer. */
const TURN_PROMPT_TOKENS = 20_000;
const TURN_ANSWER_TOKENS = 500;

/** Seconds until a coding CLI's first answer is complete, at the measured speeds. */
export function codingTurnSeconds(speed: { readPerSecond: number; writePerSecond: number }): number {
  return TURN_PROMPT_TOKENS / speed.readPerSecond + TURN_ANSWER_TOKENS / speed.writePerSecond;
}

/** The longest first answer a suggested model may take, when any tested model manages it. */
export const SUGGESTED_TURN_SECONDS = 30;

/** `"8.1B"` → 8.1e9; 0 when Ollama gives no size. */
export function parseParameterSize(value: string | undefined): number {
  const match = /^([\d.]+)\s*([KMBT])$/i.exec(value?.trim() ?? '');
  if (!match) return 0;
  const scale = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[match[2]!.toUpperCase() as 'K' | 'M' | 'B' | 'T'];
  const count = Number(match[1]);
  return Number.isFinite(count) ? count * scale : 0;
}

export type OllamaSuggestionCandidate = {
  name: string;
  /** `null` when the models run on another machine, whose memory is unknown. */
  fit: OllamaModelFit | null;
  capabilities: readonly string[];
  /** The model's own limit; `null` when it reports none. */
  contextLength: number | null;
  parameterSize: string | undefined;
  speed: { readPerSecond: number; writePerSecond: number } | null;
};

/**
 * The largest tested model that can drive a coding CLI and gives its first
 * answer within {@link SUGGESTED_TURN_SECONDS}, else the fastest one. Size
 * stands in for ability, because nothing here measures how good answers are.
 */
export function suggestOllamaModel(
  candidates: readonly OllamaSuggestionCandidate[],
): { name: string; turnSeconds: number } | null {
  const usable = candidates.flatMap((c) => {
    if (!c.speed || c.fit === 'too-big' || !c.capabilities.includes('tools')) return [];
    if (c.contextLength !== null && c.contextLength < AGENT_MIN_CONTEXT_LENGTH) return [];
    return [{ ...c, turnSeconds: codingTurnSeconds(c.speed), parameters: parseParameterSize(c.parameterSize) }];
  });
  const roomy = usable.filter((c) => c.fit !== 'tight');
  const pool = roomy.length > 0 ? roomy : usable;
  const quick = pool.filter((c) => c.turnSeconds <= SUGGESTED_TURN_SECONDS);
  const [best] =
    quick.length > 0
      ? quick.sort((a, b) => b.parameters - a.parameters || a.turnSeconds - b.turnSeconds)
      : pool.sort((a, b) => a.turnSeconds - b.turnSeconds);
  return best ? { name: best.name, turnSeconds: best.turnSeconds } : null;
}
