import 'katex/dist/katex.min.css';

import katex from 'katex';
import { useState } from 'react';

import type { CellLineResult, CellResult } from '../compute/evaluate';

function renderKatex(tex: string | undefined): string | null {
  if (tex === undefined) return null;
  try {
    return katex.renderToString(tex, { throwOnError: false, strict: 'ignore' });
  } catch {
    return null;
  }
}

function LineRow({ entry, showLineNumber }: { entry: CellLineResult; showLineNumber: boolean }) {
  if (!entry.ok) {
    return (
      <div
        role="alert"
        data-line-number={entry.line}
        data-line-status="error"
        className="flex flex-wrap items-baseline gap-2 rounded border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-xs text-red-400"
      >
        <span className="font-mono font-semibold">Line {entry.line}:</span>
        <span>{entry.message}</span>
      </div>
    );
  }
  const html = renderKatex(entry.tex);
  return (
    <div
      data-line-number={entry.line}
      data-line-status={entry.warning ? 'warning' : 'ok'}
      className={`flex flex-wrap items-baseline gap-3 rounded px-2 py-0.5 text-sm ${
        entry.warning ? 'border border-amber-500/30 bg-amber-500/10' : ''
      }`}
    >
      {showLineNumber ? <span className="font-mono text-[11px] opacity-50">L{entry.line}</span> : null}
      {html !== null ? <span dangerouslySetInnerHTML={{ __html: html }} /> : null}
      <span className="font-mono text-xs opacity-70">{entry.text}</span>
      {entry.warning ? (
        <span className="text-[11px] text-amber-400" title={entry.warning}>
          {entry.warning}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The result rows under a compute cell (Phase 126 Theme D, Phase 158 Theme B):
 * renders inline per-line KaTeX + monospace values for multi-line cells with a `Last line` / `All lines`
 * toggle, highlights failing line numbers, and surfaces variable name clashes.
 */
export function ComputeResult({ result, pending }: { result: CellResult | undefined; pending: boolean }) {
  const [mode, setMode] = useState<'all' | 'last'>('all');

  if (result === undefined) {
    return pending ? <p className="px-2 text-xs opacity-60">Computing…</p> : null;
  }

  const lines = result.lines;
  if (lines !== undefined && lines.length > 0) {
    const isMultiLine = lines.length > 1;
    const visible = isMultiLine && mode === 'last' ? [lines[lines.length - 1]!] : lines;
    const showLineNumbers = isMultiLine;
    return (
      <div className="space-y-1 px-2 pt-1" data-testid="compute-result">
        {isMultiLine ? (
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              aria-pressed={mode === 'all'}
              onClick={() => setMode('all')}
              className={`rounded border px-1.5 py-0.5 text-[11px] transition-colors ${
                mode === 'all' ? 'border-border bg-muted font-medium' : 'border-transparent opacity-60 hover:opacity-100'
              }`}
            >
              All lines
            </button>
            <button
              type="button"
              aria-pressed={mode === 'last'}
              onClick={() => setMode('last')}
              className={`rounded border px-1.5 py-0.5 text-[11px] transition-colors ${
                mode === 'last' ? 'border-border bg-muted font-medium' : 'border-transparent opacity-60 hover:opacity-100'
              }`}
            >
              Last line
            </button>
          </div>
        ) : null}
        <div className="space-y-0.5">
          {visible.map((entry) => (
            <LineRow key={`${entry.line}-${entry.source}`} entry={entry} showLineNumber={showLineNumbers} />
          ))}
        </div>
        {pending ? <span className="px-2 text-xs opacity-60">Computing…</span> : null}
      </div>
    );
  }

  if (!result.ok) {
    return (
      <p role="alert" className="px-2 text-xs text-red-400">
        Line {result.line}: {result.message}
      </p>
    );
  }
  const html = renderKatex(result.tex);
  return (
    <div className="flex flex-wrap items-baseline gap-3 px-2 text-sm" data-testid="compute-result">
      {html !== null ? <span dangerouslySetInnerHTML={{ __html: html }} /> : null}
      <span className="font-mono text-xs opacity-70">{result.text}</span>
      {pending ? <span className="text-xs opacity-60">Computing…</span> : null}
    </div>
  );
}
