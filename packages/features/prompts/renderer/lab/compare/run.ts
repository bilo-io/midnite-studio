import { estimateTokensFor } from '../../tokenizer/engine';

/**
 * The multi-model comparison run (Phase 110 Theme F): one assembled prompt sent to several models, each
 * timed and capped.
 *
 * Pure apart from the injected runner and clock, so dispatch, ordering, truncation and cancellation are
 * tested without a bridge. The runner is whatever lane the host offers (`createChatsLaneRunner` in Studio).
 *
 * Nothing here runs on its own: `runComparison` is only ever called from the person's Run press.
 */

/** One model the matrix can send to. */
export interface ComparisonTarget {
  /** Unique within a run: engine, profile and model together. */
  id: string;
  label: string;
  /** The engine on the wire: a roster agent's id (a custom agent's base CLI) or `ollama`. */
  engine: string;
  agentProfileId: string | null;
  /** `null` is the agent CLI's own default model. */
  model: string | null;
  kind: 'agent' | 'ollama';
  /**
   * The prompt leaves this machine: an agent CLI's provider, or an Ollama `:cloud` model. A run that includes
   * one is confirmed first.
   */
  hosted: boolean;
  available: boolean;
  /** Why an unavailable target cannot run. */
  reason?: string;
}

export type TargetRunEvent = { kind: 'delta'; text: string } | { kind: 'usage'; outputTokens: number };

export interface TargetRunOutcome {
  status: 'done' | 'error' | 'cancelled';
  error?: string;
}

/**
 * Sends `prompt` to one target. Streams text through `onEvent` and resolves once the model has finished, failed
 * or been cancelled through `signal`. Must not reject; a runner that does is treated as an error outcome.
 */
export type TargetRunner = (
  target: ComparisonTarget,
  prompt: string,
  opts: { signal: AbortSignal; onEvent: (event: TargetRunEvent) => void },
) => Promise<TargetRunOutcome>;

export const COMPARE_LIMITS = {
  /** Models one run may include. */
  maxTargets: 4,
  /** Models running at once; the rest queue. */
  concurrency: 2,
  /** One output's characters before the run is stopped and the cell marked truncated. */
  maxOutputChars: 50_000,
  /** The chats lane's own message cap. */
  maxPromptChars: 200_000,
} as const;

export type CellStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled' | 'truncated';

export interface ComparisonCell {
  targetId: string;
  status: CellStatus;
  output: string;
  error: string | null;
  /** Milliseconds from dispatch to the first streamed text. */
  ttftMs: number | null;
  /** Milliseconds from dispatch to settling. */
  totalMs: number | null;
  /** Estimated completion tokens: fast while streaming, the cl100k estimate once settled. */
  estimatedTokens: number;
  /** The engine's own output-token count, when it reported one. */
  reportedTokens: number | null;
}

export const isSettled = (status: CellStatus): boolean => status !== 'queued' && status !== 'running';

export function queuedCell(targetId: string): ComparisonCell {
  return { targetId, status: 'queued', output: '', error: null, ttftMs: null, totalMs: null, estimatedTokens: 0, reportedTokens: null };
}

export interface RunComparisonOptions {
  targets: readonly ComparisonTarget[];
  prompt: string;
  runner: TargetRunner;
  /** Aborting it cancels every running target and skips the queued ones. */
  signal: AbortSignal;
  /** Called with a fresh array whenever a cell changes. */
  onUpdate: (cells: ComparisonCell[]) => void;
  now?: () => number;
  concurrency?: number;
  maxOutputChars?: number;
  /** Settled-output token estimate. */
  countTokens?: (text: string) => number;
}

const fastTokens = (text: string): number => Math.ceil(text.length / 4);
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Run every target (unavailable ones are refused up front), at most `concurrency` at a time. Never rejects. */
export async function runComparison(options: RunComparisonOptions): Promise<ComparisonCell[]> {
  const {
    targets,
    prompt,
    runner,
    signal,
    onUpdate,
    now = () => performance.now(),
    concurrency = COMPARE_LIMITS.concurrency,
    maxOutputChars = COMPARE_LIMITS.maxOutputChars,
    countTokens = (text: string) => estimateTokensFor(text, 'cl100k'),
  } = options;
  const picked = targets.slice(0, COMPARE_LIMITS.maxTargets);
  const cells = picked.map((t) => queuedCell(t.id));
  const emit = (): void => onUpdate(cells.slice());
  const patch = (i: number, next: Partial<ComparisonCell>): void => {
    cells[i] = { ...cells[i]!, ...next };
    emit();
  };

  const runOne = async (i: number): Promise<void> => {
    const target = picked[i]!;
    if (signal.aborted) {
      patch(i, { status: 'cancelled' });
      return;
    }
    if (!target.available) {
      patch(i, { status: 'error', error: target.reason ?? `${target.label} is unavailable`, totalMs: 0 });
      return;
    }
    const startedAt = now();
    const own = new AbortController();
    const relay = (): void => own.abort();
    signal.addEventListener('abort', relay, { once: true });
    let truncated = false;
    patch(i, { status: 'running' });
    const onEvent = (event: TargetRunEvent): void => {
      const cell = cells[i]!;
      if (cell.status !== 'running' || truncated) return;
      if (event.kind === 'usage') {
        patch(i, { reportedTokens: event.outputTokens });
        return;
      }
      if (event.text.length === 0) return;
      let output = cell.output + event.text;
      if (output.length > maxOutputChars) {
        output = output.slice(0, maxOutputChars);
        truncated = true;
      }
      patch(i, { output, estimatedTokens: fastTokens(output), ...(cell.ttftMs === null ? { ttftMs: Math.round(now() - startedAt) } : {}) });
      if (truncated) own.abort();
    };
    let outcome: TargetRunOutcome;
    try {
      outcome = await runner(target, prompt, { signal: own.signal, onEvent });
    } catch (error) {
      outcome = { status: 'error', error: message(error) };
    } finally {
      signal.removeEventListener('abort', relay);
    }
    const output = cells[i]!.output;
    const status: CellStatus = truncated
      ? 'truncated'
      : signal.aborted && outcome.status !== 'done'
        ? 'cancelled'
        : outcome.status;
    patch(i, {
      status,
      error: status === 'error' ? (outcome.error ?? 'The model failed without saying why') : status === 'truncated' ? `Stopped at ${maxOutputChars.toLocaleString('en-US')} characters` : null,
      totalMs: Math.round(now() - startedAt),
      estimatedTokens: countTokens(output),
    });
  };

  emit();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < picked.length) {
      const i = next;
      next += 1;
      await runOne(i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, picked.length)) }, worker));
  return cells.slice();
}

/** The confirm line for a run that sends the prompt off this machine, or `null` when every target is local. */
export function hostedWarning(targets: readonly ComparisonTarget[]): string | null {
  const hosted = targets.filter((t) => t.hosted);
  if (hosted.length === 0) return null;
  const names = hosted.map((t) => t.label).join(', ');
  return `This sends the assembled prompt — repository context included — to ${hosted.length === 1 ? 'a hosted model' : `${hosted.length} hosted models`} (${names}). It runs on your account${hosted.length === 1 ? ' with that provider' : 's with those providers'} and may use paid quota.`;
}

/** A daemon address on this machine. Anything else — a remote `OLLAMA_HOST` — means the prompt leaves it. */
export function isLoopbackHost(host: string): boolean {
  const trimmed = host.trim();
  if (trimmed === '') return true;
  let name: string;
  try {
    name = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`).hostname;
  } catch {
    return false;
  }
  name = name.replace(/^\[|\]$/g, '').toLowerCase();
  return name === 'localhost' || name === '::1' || name === '0.0.0.0' || /^127\./.test(name);
}

/** An Ollama model that runs on ollama.com rather than this machine (`gpt-oss:120b-cloud`, `…:cloud`). */
export function isHostedOllamaModel(name: string): boolean {
  return /(?:[:-])cloud$/i.test(name.trim());
}
