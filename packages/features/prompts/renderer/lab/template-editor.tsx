import { useId, useMemo, useRef, useState, type KeyboardEvent, type UIEvent } from 'react';

import {
  applyCompletion,
  completionContext,
  completionsFor,
  highlightSegments,
  type Completion,
  type CompletionContext,
  type SegmentKind,
} from './editor-tokens';

/**
 * A template body editor (Phase 110 Theme D): a plain textarea over a highlight layer, so `{{variables}}` and
 * dynamic context tokens are coloured without a code-editor dependency, plus an autocomplete list that opens
 * after `{{`. The textarea is the real control (undo, IME, selection, accessibility); the layer under it only
 * paints, and both share one font, padding and wrap so the colours sit exactly under the glyphs.
 */

const SEGMENT_CLASS: Record<SegmentKind, string> = {
  text: '',
  variable: 'rounded-sm bg-sky-500/20 text-sky-600 dark:text-sky-300',
  undeclared: 'rounded-sm bg-amber-500/20 text-amber-700 underline decoration-dotted dark:text-amber-300',
  context: 'rounded-sm bg-violet-500/20 text-violet-700 dark:text-violet-300',
  escaped: 'text-muted-foreground',
};

/** Shared by the layer and the textarea: any difference here misaligns the highlight. */
const TEXT_BOX = 'whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-5';

export function TemplateEditor({
  label,
  value,
  onChange,
  variables,
  placeholder,
  minRows = 6,
  testId,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  variables: readonly { name: string; label?: string }[];
  placeholder?: string;
  minRows?: number;
  testId?: string;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const layer = useRef<HTMLPreElement>(null);
  const listId = useId();
  const [context, setContext] = useState<CompletionContext | null>(null);
  const [active, setActive] = useState(0);

  const declared = useMemo(() => new Set(variables.map((v) => v.name)), [variables]);
  const segments = useMemo(() => highlightSegments(value, declared), [value, declared]);
  const options = useMemo(() => (context ? completionsFor(context.query, variables) : []), [context, variables]);
  const open = context !== null && options.length > 0;

  const refresh = (text: string, caret: number): void => {
    const next = completionContext(text, caret);
    setContext(next);
    setActive(0);
  };

  const accept = (completion: Completion): void => {
    const el = textarea.current;
    if (!el || !context) return;
    const result = applyCompletion(value, el.selectionStart, context, completion);
    onChange(result.text);
    setContext(completion.open ? { start: context.start, query: completion.insert } : null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(result.caret, result.caret);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (!open) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => (i + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => (i - 1 + options.length) % options.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      const pick = options[active];
      if (!pick) return;
      event.preventDefault();
      accept(pick);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setContext(null);
    }
  };

  const onScroll = (event: UIEvent<HTMLTextAreaElement>): void => {
    if (layer.current) layer.current.scrollTop = event.currentTarget.scrollTop;
  };

  return (
    <div className="flex min-h-0 flex-col gap-1">
      <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
      <div className="relative rounded-md border border-border bg-background focus-within:ring-1 focus-within:ring-ring">
        <pre ref={layer} aria-hidden="true" className={`${TEXT_BOX} pointer-events-none absolute inset-0 m-0 overflow-hidden text-foreground`}>
          {segments.map((segment, i) =>
            segment.kind === 'text' ? (
              <span key={i}>{segment.text}</span>
            ) : (
              <span key={i} data-segment={segment.kind} className={SEGMENT_CLASS[segment.kind]}>
                {segment.text}
              </span>
            ),
          )}
          {/* A trailing newline needs a glyph after it, or the layer is one line short of the textarea. */}
          {'​'}
        </pre>
        <textarea
          ref={textarea}
          aria-label={label}
          data-testid={testId}
          value={value}
          placeholder={placeholder}
          rows={minRows}
          spellCheck={false}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          className={`${TEXT_BOX} relative block w-full resize-y bg-transparent text-transparent caret-foreground outline-none placeholder:text-muted-foreground selection:bg-sky-500/30`}
          onChange={(event) => {
            onChange(event.target.value);
            refresh(event.target.value, event.target.selectionStart);
          }}
          onClick={(event) => refresh(event.currentTarget.value, event.currentTarget.selectionStart)}
          onKeyUp={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') {
              refresh(event.currentTarget.value, event.currentTarget.selectionStart);
            }
          }}
          onKeyDown={onKeyDown}
          onScroll={onScroll}
          onBlur={() => setContext(null)}
        />
        {open ? (
          <ul
            id={listId}
            role="listbox"
            aria-label="Placeholder suggestions"
            className="absolute left-2 right-2 top-full z-20 mt-1 max-h-56 overflow-auto rounded-md border border-border bg-popover py-1 text-xs shadow-lg"
          >
            {options.map((option, i) => (
              <li
                key={option.label}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={`flex cursor-pointer items-baseline justify-between gap-3 px-2 py-1 ${i === active ? 'bg-accent text-accent-foreground' : ''}`}
                // mousedown, not click: the textarea's blur would close the list before a click lands.
                onMouseDown={(event) => {
                  event.preventDefault();
                  accept(option);
                }}
              >
                <span className="font-mono">{`{{${option.label}${option.open ? '…' : ''}}}`}</span>
                <span className="truncate text-muted-foreground">{option.detail}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
