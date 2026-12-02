import type { AgentRunVerdict } from '@midnite/studio-shared';

/**
 * A run's Check as a pill in the Runs list (Phase 94 Theme D) — the same tones as the loop tab's pill,
 * kept here because a feature never imports another. No verdict, or one that could not run, is
 * "Unchecked", never red.
 */
export function RunVerdictPill({ verdict }: { verdict: AgentRunVerdict | undefined }) {
  const tone = verdict?.outcome ?? 'none';
  const label =
    verdict?.outcome === 'pass'
      ? 'Green'
      : verdict?.outcome === 'fail'
        ? verdict.failed > 0
          ? `Red ${verdict.failed}`
          : 'Red'
        : 'Unchecked';
  const cls =
    tone === 'pass'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
      : tone === 'fail'
        ? 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400'
        : 'border-border bg-muted/50 text-muted-foreground';
  return (
    <span
      data-testid="run-verdict-pill"
      data-tone={tone}
      title={verdict ? `${verdict.suiteId}: ${verdict.passed} passed, ${verdict.failed} failed` : 'No Check ran'}
      className={`inline-flex shrink-0 items-center rounded-full border px-1.5 text-[10px] font-medium leading-4 ${cls}`}
    >
      {label}
    </span>
  );
}
