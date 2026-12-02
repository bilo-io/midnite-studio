import { LuX } from 'react-icons/lu';

import { formatNumber } from '@midnite/studio-frame';

import type { AssembledPrompt } from '../assemble';
import { DEFAULT_CONTEXT_BUDGET } from '../context-collector';
import type { TokenCounts } from '../tokenizer/engine';
import { simulateBudget, type Saturation, type SaturationLevel } from '../tokenizer/limits';
import { ContextWindowVisualizer } from './context-window-view';

/**
 * The context inspection drawer (Phase 110 Theme D): what each dynamic token resolved to (Theme B), how much
 * of the injected-context budget it took and whether it was cut, every problem the collector reported, and
 * the whole prompt against each model's context window (Theme C's budget simulator).
 */

export const CONTEXT_BUDGETS = [2_000, 4_000, DEFAULT_CONTEXT_BUDGET, 16_000, 32_000, 64_000] as const;

const LEVEL_BAR: Record<SaturationLevel, string> = {
  ok: 'bg-emerald-500',
  warn: 'bg-amber-500',
  critical: 'bg-orange-600',
  over: 'bg-destructive',
};

const percent = (fraction: number): string => `${fraction < 0.001 && fraction > 0 ? '<0.1' : (fraction * 100).toFixed(fraction < 0.1 ? 1 : 0)}%`;

export function ContextDrawer({
  assembled,
  counts,
  budget,
  onBudgetChange,
  repoName,
  targetModels,
  onClose,
}: {
  assembled: AssembledPrompt | null;
  counts: TokenCounts | null;
  budget: number;
  onBudgetChange: (budget: number) => void;
  repoName: string | null;
  /** The open template's `targetModels`, which pick the visualizer's default window. */
  targetModels?: readonly string[];
  onClose: () => void;
}) {
  const saturations: Saturation[] = counts ? simulateBudget(counts) : [];
  return (
    <aside
      aria-label="Context inspector"
      className="absolute inset-y-0 right-0 z-30 flex w-[min(24rem,90%)] flex-col border-l border-border bg-card shadow-xl"
    >
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">Context</h3>
          <p className="truncate text-[11px] text-muted-foreground">{repoName ? `Resolved from ${repoName}` : 'No repository selected — repo tokens stay empty'}</p>
        </div>
        <button type="button" aria-label="Close context inspector" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onClose}>
          <LuX aria-hidden />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-3 text-xs">
        <ContextWindowVisualizer assembled={assembled} counts={counts} targetModels={targetModels} />

        <section aria-label="Injected context" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Injected context</h4>
            <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
              Budget
              <select
                aria-label="Context budget"
                className="rounded border border-border bg-background px-1 py-0.5 text-[11px]"
                value={budget}
                onChange={(e) => onBudgetChange(Number(e.target.value))}
              >
                {CONTEXT_BUDGETS.map((b) => (
                  <option key={b} value={b}>
                    {formatNumber(b)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {assembled ? (
            <>
              <BudgetBar used={assembled.injectedTokens} total={budget} />
              {assembled.resolved.length === 0 ? (
                <p className="text-muted-foreground">
                  No context tokens. Type <code className="font-mono">{'{{repo.diff}}'}</code>, <code className="font-mono">{'{{file:path}}'}</code> or a file / diff / graph variable to inject some.
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {assembled.resolved.map((r, i) => (
                    <li key={`${r.token}-${i}`} className="rounded-md border border-border">
                      <details>
                        <summary className="flex cursor-pointer items-center justify-between gap-2 px-2 py-1">
                          <code className="min-w-0 truncate font-mono text-violet-700 dark:text-violet-300">{r.token}</code>
                          <span className={`shrink-0 text-[10px] ${r.error ? 'text-destructive' : 'text-muted-foreground'}`}>
                            {r.error ? 'failed' : `${formatNumber(r.tokens)} tok${r.truncated ? ` · cut from ${formatNumber(r.originalTokens)}` : ''}`}
                          </span>
                        </summary>
                        {r.error ? <p className="px-2 pb-1 text-destructive">{r.error}</p> : null}
                        <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words border-t border-border px-2 py-1 font-mono text-[11px] leading-4">{r.text}</pre>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
              {assembled.problems.length > 0 ? (
                <ul aria-label="Context problems" className="flex flex-col gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                  {assembled.problems.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="text-muted-foreground">Assembling…</p>
          )}
        </section>

        <section aria-label="Context windows" className="flex flex-col gap-2">
          <h4 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Context windows</h4>
          {saturations.length === 0 ? <p className="text-muted-foreground">Counting…</p> : null}
          <ul className="flex flex-col gap-1.5">
            {saturations.map((s) => (
              <li key={s.model.id} data-level={s.level}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate">
                    {s.model.label}
                    {s.model.approximate ? <span className="text-muted-foreground" title="The window is a family default, not this model's published figure"> ~</span> : null}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                    {formatNumber(s.tokens)} / {formatNumber(s.model.contextWindow)} · {percent(s.fraction)}
                    {s.inputCost !== null ? ` · $${s.inputCost.toFixed(s.inputCost < 0.01 ? 4 : 2)}` : ''}
                  </span>
                </div>
                <div className="mt-0.5 h-1.5 overflow-hidden rounded bg-muted" role="meter" aria-label={`${s.model.label} context use`} aria-valuemin={0} aria-valuemax={s.model.contextWindow} aria-valuenow={Math.min(s.tokens, s.model.contextWindow)}>
                  <div className={`h-full ${LEVEL_BAR[s.level]}`} style={{ width: `${Math.min(100, Math.max(s.fraction * 100, s.tokens > 0 ? 1 : 0))}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[10px] text-muted-foreground">Counts are offline estimates, not billing figures.</p>
        </section>
      </div>
    </aside>
  );
}

function BudgetBar({ used, total }: { used: number; total: number }) {
  const fraction = total > 0 ? used / total : 0;
  return (
    <div>
      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>{formatNumber(used)} of {formatNumber(total)} tokens injected</span>
        <span>{percent(fraction)}</span>
      </div>
      <div className="mt-0.5 h-1.5 overflow-hidden rounded bg-muted" role="meter" aria-label="Injected context budget" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(used, total)}>
        <div className={`h-full ${fraction >= 1 ? 'bg-amber-500' : 'bg-violet-500'}`} style={{ width: `${Math.min(100, fraction * 100)}%` }} />
      </div>
    </div>
  );
}
