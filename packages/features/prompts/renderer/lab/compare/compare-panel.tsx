import { useMemo, useState, type ComponentType } from 'react';
import { LuBookmark, LuBookmarkCheck, LuCircleStop, LuGitCompareArrows, LuPlay, LuTrash2, LuX } from 'react-icons/lu';

import { EmptyState, formatNumber } from '@midnite/studio-frame';
import { PROMPT_LIMITS, type FileDiff, type PromptRunBookmark } from '@midnite/studio-shared';

import { COMPARE_LIMITS, hostedWarning, isSettled, type ComparisonCell, type ComparisonTarget, type TargetRunner } from './run';
import { outputDiff } from './text-diff';
import { useComparison } from './use-comparison';

/**
 * The comparison run (Phase 110 Theme F): pick up to four models, press Run, and read their answers side by
 * side with time to first token, completion time and estimated completion tokens; diff any two, note what you
 * think, and bookmark the best into the template's history.
 *
 * Nothing is sent until Run is pressed, and a run that includes a hosted model asks first. Closing the panel
 * cancels whatever is still running.
 */

export interface ComparePanelProps {
  /** The assembled prompt, system part first. */
  prompt: string;
  /** False while the preview is assembling or has nothing to send. */
  promptReady: boolean;
  /** The models the host can send to — a hook, called only while the panel is open so probes wait for it. */
  useTargets: () => readonly ComparisonTarget[];
  runner: TargetRunner;
  DiffView?: ComponentType<{ diff: FileDiff }> | undefined;
  history: readonly PromptRunBookmark[];
  onBookmark: (bookmark: PromptRunBookmark) => void;
  onRemoveBookmark: (id: string) => void;
  /** Ask before a run that sends the prompt off this machine. */
  confirm: (body: string, onConfirm: () => void) => void;
  onClose: () => void;
}

const BUTTON = 'inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50';

export const formatMs = (ms: number | null): string => (ms === null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

const STATUS_LABEL: Record<ComparisonCell['status'], string> = {
  queued: 'Queued',
  running: 'Running…',
  done: 'Done',
  error: 'Failed',
  cancelled: 'Cancelled',
  truncated: 'Truncated',
};

let bookmarks = 0;

/** Characters of a still-streaming output the cell draws. */
const STREAM_TAIL = 4_000;
const TRUNCATED_MARK = '\n… (truncated)';

/** The output a bookmark keeps, marked when it is not the whole answer. */
export function historyOutput(cell: Pick<ComparisonCell, 'output' | 'status'>): string {
  const max = PROMPT_LIMITS.historyOutputLength;
  if (cell.output.length <= max && cell.status !== 'truncated') return cell.output;
  return `${cell.output.slice(0, max - TRUNCATED_MARK.length)}${TRUNCATED_MARK}`;
}

export function ComparePanel(props: ComparePanelProps) {
  const { prompt, promptReady, useTargets, runner, DiffView, history, onBookmark, onRemoveBookmark, confirm, onClose } = props;
  const targets = useTargets();
  const run = useComparison(runner);
  const available = useMemo(() => targets.filter((t) => t.available), [targets]);
  const [selected, setSelected] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [diffPair, setDiffPair] = useState<[string | null, string | null]>([null, null]);

  const picked = targets.filter((t) => selected.includes(t.id));
  const tooLong = prompt.length > COMPARE_LIMITS.maxPromptChars;
  const canRun = promptReady && !tooLong && picked.length > 0 && !run.running;

  const toggle = (id: string): void =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= COMPARE_LIMITS.maxTargets ? s : [...s, id]));

  const start = (): void => {
    const go = (): void => {
      setNotes({});
      setSaved(new Set());
      setDiffPair([picked[0]?.id ?? null, picked[1]?.id ?? null]);
      run.start(picked, prompt);
    };
    const warning = hostedWarning(picked);
    if (warning) confirm(warning, go);
    else go();
  };

  const bookmark = (target: ComparisonTarget, cell: ComparisonCell): void => {
    bookmarks += 1;
    onBookmark({
      id: `run-${Date.now().toString(36)}-${bookmarks}`,
      at: new Date().toISOString(),
      engine: target.engine,
      model: target.model === null || target.model.length > PROMPT_LIMITS.modelLength ? null : target.model,
      label: target.label.slice(0, PROMPT_LIMITS.titleLength),
      output: historyOutput(cell),
      note: (notes[target.id] ?? '').slice(0, PROMPT_LIMITS.historyNoteLength),
      ttftMs: cell.ttftMs,
      totalMs: cell.totalMs ?? 0,
      estimatedTokens: cell.estimatedTokens,
      reportedTokens: cell.reportedTokens,
    });
    setSaved((s) => new Set(s).add(target.id));
  };

  const cellFor = (id: string | null): ComparisonCell | undefined => (id ? run.cells.find((c) => c.targetId === id) : undefined);
  const labelFor = (id: string | null): string => run.targets.find((t) => t.id === id)?.label ?? '';
  const [aId, bId] = diffPair;
  const a = cellFor(aId);
  const b = cellFor(bId);
  const diff = useMemo(
    () => (a && b && aId !== bId && isSettled(a.status) && isSettled(b.status) ? outputDiff(a.output, b.output, { before: labelFor(aId), after: labelFor(bId) }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labels follow the ids
    [a?.output, b?.output, a?.status, b?.status, aId, bId],
  );

  return (
    <section
      aria-label="Compare models"
      data-testid="prompt-lab-compare"
      className="absolute inset-0 z-20 flex min-h-0 flex-col gap-3 overflow-auto bg-background p-3"
    >
      <header className="flex items-center gap-2">
        <LuGitCompareArrows aria-hidden />
        <h3 className="text-sm font-medium">Compare models</h3>
        <span className="text-[11px] text-muted-foreground">
          Up to {COMPARE_LIMITS.maxTargets} models, {COMPARE_LIMITS.concurrency} at a time. Read-only: no model can edit files.
        </span>
        <button type="button" className={`${BUTTON} ml-auto`} onClick={onClose} aria-label="Close comparison">
          <LuX aria-hidden />
        </button>
      </header>

      {available.length === 0 ? (
        <EmptyState
          icon={LuGitCompareArrows}
          title="No model available to compare"
          body="Start Ollama and pull a model on the Models page, or install an agent CLI with a headless mode. Nothing is sent until one is ready."
        />
      ) : (
        <>
          <fieldset className="flex flex-wrap gap-1.5" aria-label="Models to compare" disabled={run.running}>
            {targets.map((t) => {
              const on = selected.includes(t.id);
              const full = !on && selected.length >= COMPARE_LIMITS.maxTargets;
              return (
                <label
                  key={t.id}
                  title={t.available ? (full ? `At most ${COMPARE_LIMITS.maxTargets} models per run` : undefined) : t.reason}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${on ? 'border-primary bg-primary/10' : 'border-border'} ${!t.available || full ? 'opacity-50' : ''}`}
                >
                  <input type="checkbox" checked={on} disabled={!t.available || full} onChange={() => toggle(t.id)} />
                  <span>{t.label}</span>
                  <span className="text-[10px] text-muted-foreground">{t.hosted ? 'hosted' : 'local'}</span>
                </label>
              );
            })}
          </fieldset>

          <div className="flex items-center gap-2">
            <button type="button" className={BUTTON} disabled={!canRun} onClick={start}>
              <LuPlay aria-hidden /> Run {picked.length > 0 ? `on ${picked.length} model${picked.length === 1 ? '' : 's'}` : ''}
            </button>
            {run.running ? (
              <button type="button" className={BUTTON} onClick={run.cancel}>
                <LuCircleStop aria-hidden /> Cancel
              </button>
            ) : null}
            <span className="text-[11px] text-muted-foreground" role="status">
              {tooLong
                ? `The prompt is over ${formatNumber(COMPARE_LIMITS.maxPromptChars)} characters — too long to send.`
                : !promptReady
                  ? 'Waiting for the assembled prompt…'
                  : picked.length === 0
                    ? 'Choose the models to compare.'
                    : ''}
            </span>
          </div>
        </>
      )}

      {run.cells.length > 0 ? (
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${run.cells.length}, minmax(14rem, 1fr))` }}
          role="table"
          aria-label="Comparison matrix"
        >
          {run.cells.map((cell) => {
            const target = run.targets.find((t) => t.id === cell.targetId);
            if (!target) return null;
            const settled = isSettled(cell.status);
            return (
              <article key={cell.targetId} role="cell" data-testid={`compare-cell-${cell.targetId}`} className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border p-2">
                <div className="flex items-center gap-2">
                  <span className="truncate text-xs font-medium">{target.label}</span>
                  <span className={`ml-auto text-[10px] ${cell.status === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}>{STATUS_LABEL[cell.status]}</span>
                </div>
                <dl className="grid grid-cols-3 gap-1 text-center text-[10px] text-muted-foreground">
                  <div className="rounded border border-border px-1 py-0.5">
                    <dt>First token</dt>
                    <dd className="font-mono text-foreground">{formatMs(cell.ttftMs)}</dd>
                  </div>
                  <div className="rounded border border-border px-1 py-0.5">
                    <dt>Completion</dt>
                    <dd className="font-mono text-foreground">{formatMs(cell.totalMs)}</dd>
                  </div>
                  <div className="rounded border border-border px-1 py-0.5" title={cell.reportedTokens !== null ? `The engine reported ${formatNumber(cell.reportedTokens)}` : 'Offline estimate (cl100k)'}>
                    <dt>Tokens</dt>
                    <dd className="font-mono text-foreground">
                      ≈ {formatNumber(cell.estimatedTokens)}
                      {cell.reportedTokens !== null ? ` · ${formatNumber(cell.reportedTokens)}` : ''}
                    </dd>
                  </div>
                </dl>
                {cell.error ? <p className="text-[11px] text-destructive">{cell.error}</p> : null}
                <pre className="m-0 max-h-72 min-h-16 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-muted/30 p-2 font-mono text-xs leading-5">
                  {/* While streaming only the tail is drawn: re-laying out 50k characters a frame buys nothing. */}
                  {cell.output ? (settled || cell.output.length <= STREAM_TAIL ? cell.output : `…${cell.output.slice(-STREAM_TAIL)}`) : <span className="text-muted-foreground">{settled ? '(no output)' : '…'}</span>}
                </pre>
                <textarea
                  aria-label={`Evaluation note for ${target.label}`}
                  placeholder="Evaluation note…"
                  maxLength={PROMPT_LIMITS.historyNoteLength}
                  rows={2}
                  className="rounded border border-border bg-background p-1.5 text-xs"
                  value={notes[target.id] ?? ''}
                  onChange={(e) => setNotes((n) => ({ ...n, [target.id]: e.target.value }))}
                />
                <button
                  type="button"
                  className={BUTTON}
                  disabled={!settled || cell.output === '' || saved.has(target.id)}
                  onClick={() => bookmark(target, cell)}
                >
                  {saved.has(target.id) ? <LuBookmarkCheck aria-hidden /> : <LuBookmark aria-hidden />}
                  {saved.has(target.id) ? 'Bookmarked' : 'Bookmark as preferred'}
                </button>
              </article>
            );
          })}
        </div>
      ) : null}

      {run.cells.length > 1 ? (
        <section aria-label="Output diff" className="flex min-h-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium">Diff</span>
            <DiffSide label="From" value={aId} cells={run.cells} labelFor={labelFor} onChange={(v) => setDiffPair([v, bId])} />
            <DiffSide label="To" value={bId} cells={run.cells} labelFor={labelFor} onChange={(v) => setDiffPair([aId, v])} />
            {diff ? (
              <span className="text-muted-foreground">
                <span className="text-emerald-600">+{diff.insertions}</span> <span className="text-destructive">−{diff.deletions}</span> lines
              </span>
            ) : null}
          </div>
          {diff ? (
            <div className="h-80 min-h-0 overflow-hidden rounded-md border border-border" data-testid="compare-diff">
              {DiffView ? <DiffView diff={diff} /> : <PlainDiff diff={diff} />}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">Pick two different models that have finished to see where their answers differ.</p>
          )}
        </section>
      ) : null}

      <section aria-label="Bookmarked outputs" className="flex flex-col gap-1.5">
        <h4 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Template history</h4>
        {history.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">No bookmarked outputs yet. Bookmarks are saved with the template.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {[...history].reverse().map((h) => (
              <li key={h.id} className="flex items-start gap-2 rounded border border-border p-1.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex gap-2">
                    <span className="font-medium">{h.label}</span>
                    <span className="text-muted-foreground">{new Date(h.at).toLocaleString()}</span>
                    <span className="text-muted-foreground">
                      {formatMs(h.ttftMs)} · {formatMs(h.totalMs)} · ≈ {formatNumber(h.estimatedTokens)} tokens
                    </span>
                  </div>
                  {h.note ? <p className="italic text-muted-foreground">{h.note}</p> : null}
                  <p className="line-clamp-2 font-mono text-[11px]">{h.output}</p>
                </div>
                <button type="button" className={BUTTON} aria-label={`Remove bookmark ${h.label}`} onClick={() => onRemoveBookmark(h.id)}>
                  <LuTrash2 aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

function DiffSide(props: {
  label: string;
  value: string | null;
  cells: readonly ComparisonCell[];
  labelFor: (id: string) => string;
  onChange: (id: string) => void;
}) {
  return (
    <label className="inline-flex items-center gap-1">
      <span className="text-muted-foreground">{props.label}</span>
      <select className="rounded border border-border bg-background px-1 py-0.5 text-xs" value={props.value ?? ''} onChange={(e) => props.onChange(e.target.value)}>
        {props.cells.map((c) => (
          <option key={c.targetId} value={c.targetId}>
            {props.labelFor(c.targetId)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The fallback renderer when the app offers no diff view: one row per line, tinted by kind. */
export function PlainDiff({ diff }: { diff: FileDiff }) {
  const lines = diff.hunks.flatMap((h) => h.lines);
  return (
    <div className="h-full overflow-auto font-mono text-xs leading-5" data-testid="compare-plain-diff">
      {lines.map((line, i) => (
        <div
          key={i}
          data-kind={line.kind}
          className={line.kind === 'add' ? 'bg-emerald-500/10' : line.kind === 'del' ? 'bg-red-500/10' : ''}
        >
          <span className="inline-block w-4 select-none text-center text-muted-foreground">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}</span>
          <span className="whitespace-pre-wrap break-words">{line.text}</span>
        </div>
      ))}
    </div>
  );
}
