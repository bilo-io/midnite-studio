import type { LoopRunRecord, TestRunReason } from '@midnite/studio-shared';

/**
 * A run's Check, as a pill (Phase 94 Theme B) — the suite's own exit and
 * counts, never a model's opinion of its work.
 *
 * `null` for a run with no Check, which is every run of a loop whose Check is
 * off and every run recorded before the theme. A run that ended and has no
 * verdict yet is `checking`: the suite runs in main after the iteration ends.
 */
export type VerdictTone = 'pass' | 'fail' | 'unavailable' | 'checking';

export type VerdictPillModel = { tone: VerdictTone; label: string; title: string };

const REASON_LABEL: Record<TestRunReason, string> = {
  'no-suite': 'suite not found',
  untrusted: 'suite not trusted',
  'not-installed': 'runner not installed',
  'timed-out': 'timed out',
  'parse-failed': 'output unreadable',
  'other-checkout': 'ran in another worktree',
};

export function verdictPill(run: LoopRunRecord): VerdictPillModel | null {
  if (!run.verifySuiteId) return null;
  const verdict = run.verdict;
  if (!verdict) {
    if (run.status === 'running') return null;
    return { tone: 'checking', label: 'Checking…', title: `Running ${run.verifySuiteId}` };
  }
  if (verdict.outcome === 'pass') {
    return { tone: 'pass', label: `Pass ${verdict.passed}`, title: `${verdict.suiteId}: ${verdict.passed} passed, ${verdict.skipped} skipped` };
  }
  if (verdict.outcome === 'fail') {
    return {
      tone: 'fail',
      label: verdict.failed > 0 ? `Fail ${verdict.failed}` : 'Fail',
      title: `${verdict.suiteId}: ${verdict.failed} failed, ${verdict.passed} passed`,
    };
  }
  const why = verdict.reason ? REASON_LABEL[verdict.reason] : 'no result';
  return { tone: 'unavailable', label: 'Unchecked', title: `${verdict.suiteId}: ${why}` };
}

const TONE_CLASS: Record<VerdictTone, string> = {
  pass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  fail: 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400',
  unavailable: 'border-border bg-muted/50 text-muted-foreground',
  checking: 'border-border bg-muted/50 text-muted-foreground',
};

export function VerdictPill({ run }: { run: LoopRunRecord }) {
  const model = verdictPill(run);
  if (!model) return null;
  return (
    <span
      data-testid="loop-verdict-pill"
      data-tone={model.tone}
      title={model.title}
      className={`inline-flex shrink-0 items-center rounded-full border px-1.5 text-[10px] font-medium leading-4 ${TONE_CLASS[model.tone]}`}
    >
      {model.label}
    </span>
  );
}
