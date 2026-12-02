import type { AssembledPrompt } from '../assemble';
import type { ModelContextLimit } from '../tokenizer/limits';

/**
 * The context window visualizer's math (Phase 110 Theme E): the prompt's token count split into the parts a
 * person controls, laid against the chosen model's window with warning and cutoff markers. Pure, so the gauge,
 * the thresholds and the layout scaling are all testable without a DOM.
 */

/** From this fraction of the window up, the gauge warns. */
export const WINDOW_WARN = 0.8;
/** At this fraction the window is full: past it the prompt is cut off or rejected. */
export const WINDOW_LIMIT = 1;
/** The reply headroom and tool-schema allowance set aside, as a fraction of the window... */
export const PADDING_FRACTION = 0.05;
/** ...capped, so a million-token window does not reserve fifty thousand tokens. */
export const PADDING_MAX_TOKENS = 8_192;

export type SegmentId = 'system' | 'repo' | 'user' | 'padding';
export type WindowLevel = 'ok' | 'warn' | 'over';

export interface Segment {
  id: SegmentId;
  label: string;
  tokens: number;
  /** Fraction of the window, unclamped. */
  fraction: number;
  /** Width as a percent of the bar, clamped so the segments never overflow it. */
  widthPercent: number;
}

export interface ContextWindowBreakdown {
  model: ModelContextLimit;
  segments: Segment[];
  /** Prompt tokens only: system, repo and user. */
  promptTokens: number;
  /** Prompt plus the padding. */
  totalTokens: number;
  fraction: number;
  level: WindowLevel;
  /** Tokens left in the window; negative once over. */
  remaining: number;
  /** Where the 80% and 100% markers sit, as a percent of the bar. */
  scale: { warnPercent: number; limitPercent: number; barTokens: number };
}

export const SEGMENT_LABELS: Record<SegmentId, string> = {
  system: 'System prompt',
  repo: 'Repo context',
  user: 'User instructions',
  padding: 'Tools / safety padding',
};

export function windowLevel(fraction: number): WindowLevel {
  if (fraction > WINDOW_LIMIT) return 'over';
  if (fraction >= WINDOW_WARN) return 'warn';
  return 'ok';
}

export function paddingFor(contextWindow: number): number {
  return Math.min(PADDING_MAX_TOKENS, Math.round(contextWindow * PADDING_FRACTION));
}

/**
 * Splits `total` (the prompt counted with the model's tokenizer) over system, repo and user text by character
 * share. Repo characters are the resolved context tokens' text, taken out of whichever part held them, so the
 * three parts always sum to `total`.
 */
export function splitPromptTokens(total: number, assembled: Pick<AssembledPrompt, 'system' | 'user' | 'resolved'>): { system: number; repo: number; user: number } {
  const t = Math.max(0, Math.round(total));
  const sysChars = assembled.system.trim().length;
  const userChars = assembled.user.length;
  const all = sysChars + userChars;
  if (t === 0 || all === 0) return { system: 0, repo: 0, user: t };
  const repoChars = Math.min(all, assembled.resolved.reduce((n, r) => (r.error ? n : n + r.text.length), 0));
  const repo = Math.round((t * repoChars) / all);
  const rest = t - repo;
  const ownSys = Math.max(0, sysChars - Math.round((repoChars * sysChars) / all));
  const ownUser = Math.max(0, userChars - Math.round((repoChars * userChars) / all));
  const own = ownSys + ownUser;
  const system = own === 0 ? 0 : Math.round((rest * ownSys) / own);
  return { system, repo, user: rest - system };
}

/** The whole breakdown for one model; `promptTokens` is the prompt counted with that model's tokenizer. */
export function contextWindowBreakdown(model: ModelContextLimit, promptTokens: number, assembled: Pick<AssembledPrompt, 'system' | 'user' | 'resolved'>): ContextWindowBreakdown {
  const window = model.contextWindow;
  const parts = splitPromptTokens(promptTokens, assembled);
  const padding = paddingFor(window);
  const raw: Array<[SegmentId, number]> = [
    ['system', parts.system],
    ['repo', parts.repo],
    ['user', parts.user],
    ['padding', padding],
  ];
  const totalTokens = raw.reduce((n, [, t]) => n + t, 0);
  // The bar is the window until the prompt outgrows it, then the prompt itself, so an overflow still shows every part in proportion with the cutoff marker pulled in.
  const barTokens = Math.max(window, totalTokens);
  const segments = raw.map(([id, tokens]) => ({
    id,
    label: SEGMENT_LABELS[id],
    tokens,
    fraction: tokens / window,
    widthPercent: (tokens / barTokens) * 100,
  }));
  const fraction = totalTokens / window;
  return {
    model,
    segments,
    promptTokens: parts.system + parts.repo + parts.user,
    totalTokens,
    fraction,
    level: windowLevel(fraction),
    remaining: window - totalTokens,
    scale: { warnPercent: ((window * WINDOW_WARN) / barTokens) * 100, limitPercent: (window / barTokens) * 100, barTokens },
  };
}
