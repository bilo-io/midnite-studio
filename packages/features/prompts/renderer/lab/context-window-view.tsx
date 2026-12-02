import { useMemo, useState } from 'react';
import { LuTriangleAlert } from 'react-icons/lu';

import { formatNumber } from '@midnite/studio-frame';

import type { AssembledPrompt } from '../assemble';
import type { TokenCounts } from '../tokenizer/engine';
import { findModelLimit, MODEL_CONTEXT_LIMITS, type ModelContextLimit } from '../tokenizer/limits';
import { contextWindowBreakdown, SEGMENT_LABELS, WINDOW_WARN, type SegmentId, type WindowLevel } from './context-window';

/**
 * The context window visualizer (Phase 110 Theme E): a gauge for the chosen target model's window and one
 * stacked bar splitting the prompt into system prompt, repo context, user instructions and padding, with
 * markers at 80% and 100%. The math lives in `context-window.ts`.
 */

const SEGMENT_COLOR: Record<SegmentId, string> = {
  system: 'bg-sky-500',
  repo: 'bg-violet-500',
  user: 'bg-emerald-500',
  padding: 'bg-zinc-400 dark:bg-zinc-600',
};

const LEVEL_TEXT: Record<WindowLevel, string> = {
  ok: 'text-emerald-600 dark:text-emerald-400',
  warn: 'text-amber-600 dark:text-amber-400',
  over: 'text-destructive',
};

const LEVEL_BAR: Record<WindowLevel, string> = { ok: 'bg-emerald-500', warn: 'bg-amber-500', over: 'bg-destructive' };

const SEGMENT_ORDER: SegmentId[] = ['system', 'repo', 'user', 'padding'];

const pct = (fraction: number): string => `${(fraction * 100).toFixed(fraction < 0.1 ? 1 : 0)}%`;

/** The model a template targets, when one of its `targetModels` is a model with a known window; else the first known one. */
export function defaultTargetModel(targetModels: readonly string[] | undefined): ModelContextLimit {
  for (const id of targetModels ?? []) {
    const found = findModelLimit(id);
    if (found) return found;
  }
  return MODEL_CONTEXT_LIMITS[0] as ModelContextLimit;
}

/** A gauge of `fraction` of a window with the 80% marker and, once over, the cutoff. */
export function ContextWindowGauge({ fraction, level, label }: { fraction: number; level: WindowLevel; label: string }) {
  const filled = Math.min(100, Math.max(0, fraction * 100));
  return (
    <div className="relative h-2 rounded bg-muted" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(fraction, 1) * 100)} data-level={level}>
      <div className={`h-full rounded ${LEVEL_BAR[level]}`} style={{ width: `${filled}%` }} />
      <span aria-hidden className="absolute inset-y-[-2px] w-px bg-foreground/40" style={{ left: `${WINDOW_WARN * 100}%` }} />
    </div>
  );
}

export function ContextWindowVisualizer({
  assembled,
  counts,
  targetModels,
}: {
  assembled: AssembledPrompt | null;
  counts: TokenCounts | null;
  targetModels?: readonly string[];
}) {
  const [modelId, setModelId] = useState<string | null>(null);
  const [active, setActive] = useState<SegmentId | null>(null);
  const model = (modelId ? findModelLimit(modelId) : null) ?? defaultTargetModel(targetModels);
  const breakdown = useMemo(() => (assembled && counts ? contextWindowBreakdown(model, counts[model.tokenizer], assembled) : null), [assembled, counts, model]);

  return (
    <section aria-label="Context window" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Target window</h4>
        <select aria-label="Target model" className="max-w-[10rem] rounded border border-border bg-background px-1 py-0.5 text-[11px]" value={model.id} onChange={(e) => setModelId(e.target.value)}>
          {MODEL_CONTEXT_LIMITS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
      {breakdown ? (
        <>
          <div className="flex items-baseline justify-between gap-2" data-level={breakdown.level}>
            <span className={`text-base font-semibold ${LEVEL_TEXT[breakdown.level]}`}>{pct(breakdown.fraction)}</span>
            <span className="font-mono text-[10px] text-muted-foreground">
              {formatNumber(breakdown.totalTokens)} / {formatNumber(model.contextWindow)} tok
            </span>
          </div>
          <ContextWindowGauge fraction={breakdown.fraction} level={breakdown.level} label={`${model.label} context window used`} />
          {breakdown.level !== 'ok' ? (
            <p role="alert" className={`flex items-start gap-1 text-[11px] ${LEVEL_TEXT[breakdown.level]}`}>
              <LuTriangleAlert aria-hidden className="mt-0.5 shrink-0" />
              {breakdown.level === 'over'
                ? `Over the window by ${formatNumber(-breakdown.remaining)} tokens: the end of the prompt is cut off.`
                : `Past ${WINDOW_WARN * 100}% of the window, ${formatNumber(breakdown.remaining)} tokens left.`}
            </p>
          ) : null}
          <div className="relative pt-3">
            <div role="group" aria-label="Token breakdown" className="relative flex h-5 overflow-hidden rounded bg-muted">
              {breakdown.segments
                .filter((s) => s.tokens > 0)
                .map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`${s.label}: ${formatNumber(s.tokens)} tokens`}
                    aria-pressed={active === s.id}
                    data-segment={s.id}
                    className={`h-full min-w-[2px] border-r border-background/60 ${SEGMENT_COLOR[s.id]} ${active && active !== s.id ? 'opacity-40' : ''}`}
                    style={{ width: `${s.widthPercent}%` }}
                    onClick={() => setActive(active === s.id ? null : s.id)}
                    onMouseEnter={() => setActive(s.id)}
                    onMouseLeave={() => setActive(null)}
                  />
                ))}
            </div>
            <Marker label="80%" percent={breakdown.scale.warnPercent} />
            <Marker label="100%" percent={breakdown.scale.limitPercent} cutoff={breakdown.level === 'over'} />
          </div>
          <ul className="grid grid-cols-2 gap-x-2 gap-y-1">
            {SEGMENT_ORDER.map((id) => {
              const s = breakdown.segments.find((x) => x.id === id);
              if (!s) return null;
              return (
                <li key={id} className={`flex items-center gap-1.5 text-[11px] ${active && active !== id ? 'opacity-50' : ''}`} onMouseEnter={() => setActive(id)} onMouseLeave={() => setActive(null)}>
                  <span aria-hidden className={`size-2 shrink-0 rounded-sm ${SEGMENT_COLOR[id]}`} />
                  <span className="min-w-0 truncate">{SEGMENT_LABELS[id]}</span>
                  <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">
                    {formatNumber(s.tokens)} · {pct(s.fraction)}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-[10px] text-muted-foreground">
            Padding reserves room for the reply and tool schemas. The split is by text share, so it is an estimate.
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">Counting…</p>
      )}
    </section>
  );
}

function Marker({ label, percent, cutoff }: { label: string; percent: number; cutoff?: boolean }) {
  return (
    <span data-marker={label} className="pointer-events-none absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${Math.min(100, percent)}%` }}>
      <span className={`text-[9px] leading-3 ${cutoff ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>{label}</span>
      <span className={`h-[1.25rem] w-px ${cutoff ? 'bg-destructive' : 'bg-foreground/50'}`} />
    </span>
  );
}
