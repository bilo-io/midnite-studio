import { formatNumber } from '@midnite/studio-frame';

import { TOKENIZERS, type TokenizerId } from '../tokenizer/engine';
import type { LivePreview } from './use-assembled';

/**
 * The live preview (Phase 110 Theme D): the assembled system and user text as the model would read it, the
 * variables still missing, and the prompt's size by each tokenizer.
 */
export function PreviewPane({ preview }: { preview: LivePreview }) {
  const { assembled, counts, pending, error } = preview;
  return (
    <section aria-label="Assembled preview" aria-busy={pending} className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Preview</h3>
        <span className="text-[11px] text-muted-foreground" data-testid="prompt-lab-pending">
          {pending ? 'Updating…' : counts ? `≈ ${formatNumber(counts.claude)} tokens (Claude)` : ''}
        </span>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {assembled && assembled.missing.length > 0 ? (
        <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
          Missing: {assembled.missing.map((n) => <code key={n} className="mx-0.5 font-mono">{n}</code>)}
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border bg-background">
        {assembled ? (
          <>
            {assembled.system.trim() ? (
              <PreviewBlock title="System" text={assembled.system} />
            ) : null}
            <PreviewBlock title="User" text={assembled.user} testId="prompt-lab-preview-user" />
          </>
        ) : (
          <p className="p-3 text-xs text-muted-foreground">{pending ? 'Assembling…' : 'Nothing to preview yet.'}</p>
        )}
      </div>
      {counts ? (
        <dl className="grid grid-cols-4 gap-1 text-center text-[10px] text-muted-foreground">
          {(Object.keys(TOKENIZERS) as TokenizerId[]).map((id) => (
            <div key={id} className="rounded border border-border px-1 py-0.5">
              <dt className="truncate">{TOKENIZERS[id].label}</dt>
              <dd className="font-mono text-foreground">{formatNumber(counts[id])}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

function PreviewBlock({ title, text, testId }: { title: string; text: string; testId?: string }) {
  return (
    <div className="border-b border-border last:border-b-0">
      <div className="sticky top-0 bg-muted/60 px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground backdrop-blur">{title}</div>
      <pre data-testid={testId} className="m-0 whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-5">
        {text || <span className="text-muted-foreground">(empty)</span>}
      </pre>
    </div>
  );
}
