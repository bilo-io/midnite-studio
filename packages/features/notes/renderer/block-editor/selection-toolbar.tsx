import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  LuBold,
  LuCheck,
  LuCode,
  LuItalic,
  LuLink,
  LuStrikethrough,
  LuUnderline,
  LuUnlink,
  LuX,
} from 'react-icons/lu';

import {
  hasInlineFormat,
  parseMarkdownLink,
  type InlineFormatKind,
} from './inline-format';

export interface SelectionAnchor {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface SelectionState {
  blockId: string;
  start: number;
  end: number;
  text: string;
  anchor: SelectionAnchor;
}

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 8;
const FALLBACK_WIDTH = 236;
const FALLBACK_HEIGHT = 36;

/**
 * Pure position helper: prefers below the selection, flips above if it would
 * overflow the bottom of the viewport, and clamps horizontally within
 * `[VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN]`.
 */
export function computeToolbarPosition(
  anchor: SelectionAnchor,
  toolbarSize: { width: number; height: number },
  viewport: { width: number; height: number },
): { top: number; left: number; placement: 'below' | 'above' } {
  const width = toolbarSize.width > 0 ? toolbarSize.width : FALLBACK_WIDTH;
  const height = toolbarSize.height > 0 ? toolbarSize.height : FALLBACK_HEIGHT;
  const centerX = (anchor.left + anchor.right) / 2;
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - width - VIEWPORT_MARGIN);
  const left = Math.min(Math.max(VIEWPORT_MARGIN, Math.round(centerX - width / 2)), maxLeft);

  const belowTop = Math.round(anchor.bottom + ANCHOR_GAP);
  const aboveTop = Math.round(anchor.top - height - ANCHOR_GAP);
  const fitsBelow = belowTop + height <= viewport.height - VIEWPORT_MARGIN;
  const fitsAbove = aboveTop >= VIEWPORT_MARGIN;

  if (fitsBelow || !fitsAbove) {
    return { top: Math.max(VIEWPORT_MARGIN, belowTop), left, placement: 'below' };
  }
  return { top: aboveTop, left, placement: 'above' };
}

/**
 * Approximate a textarea's selected range in viewport coordinates using a
 * hidden mirror div. Falls back to the textarea's own bounding box when
 * layout metrics are unavailable (e.g. jsdom).
 */
export function measureTextareaSelection(el: HTMLTextAreaElement, start: number, end: number): SelectionAnchor {
  const rect = el.getBoundingClientRect();
  if (typeof document === 'undefined' || (rect.width === 0 && rect.height === 0)) {
    return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
  }

  try {
    const style = window.getComputedStyle(el);
    const mirror = document.createElement('div');
    const props = [
      'boxSizing',
      'fontFamily',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'letterSpacing',
      'lineHeight',
      'textTransform',
      'wordSpacing',
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
      'borderTopWidth',
      'borderRightWidth',
      'borderBottomWidth',
      'borderLeftWidth',
    ] as const;
    mirror.style.position = 'fixed';
    mirror.style.visibility = 'hidden';
    mirror.style.pointerEvents = 'none';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.wordWrap = 'break-word';
    mirror.style.overflow = 'hidden';
    mirror.style.top = `${rect.top}px`;
    mirror.style.left = `${rect.left}px`;
    mirror.style.width = `${rect.width}px`;
    for (const p of props) {
      mirror.style[p] = style[p];
    }

    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    const before = document.createTextNode(el.value.slice(0, lo));
    const span = document.createElement('span');
    span.textContent = el.value.slice(lo, hi) || '\u200b';
    const after = document.createTextNode(el.value.slice(hi));
    mirror.append(before, span, after);
    document.body.appendChild(mirror);

    const spanRect = span.getBoundingClientRect();
    document.body.removeChild(mirror);

    if (spanRect.width === 0 && spanRect.height === 0) {
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    }
    return {
      top: Math.max(rect.top, spanRect.top - el.scrollTop),
      bottom: Math.min(rect.bottom, spanRect.bottom - el.scrollTop),
      left: Math.max(rect.left, spanRect.left - el.scrollLeft),
      right: Math.min(rect.right, spanRect.right - el.scrollLeft),
    };
  } catch {
    return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
  }
}

const FORMAT_BUTTONS: readonly { kind: InlineFormatKind; label: string; icon: typeof LuBold }[] = [
  { kind: 'bold', label: 'Bold', icon: LuBold },
  { kind: 'italic', label: 'Italic', icon: LuItalic },
  { kind: 'underline', label: 'Underline', icon: LuUnderline },
  { kind: 'strike', label: 'Strikethrough', icon: LuStrikethrough },
  { kind: 'code', label: 'Inline code', icon: LuCode },
];

export function SelectionToolbar({
  selection,
  onFormat,
  onApplyLink,
  onRemoveLink,
  onClose,
}: {
  selection: SelectionState;
  onFormat: (kind: InlineFormatKind) => void;
  onApplyLink: (url: string) => void;
  onRemoveLink: () => void;
  onClose: () => void;
}) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; placement: 'below' | 'above' }>(() =>
    computeToolbarPosition(
      selection.anchor,
      { width: FALLBACK_WIDTH, height: FALLBACK_HEIGHT },
      { width: typeof window !== 'undefined' ? window.innerWidth : 1200, height: typeof window !== 'undefined' ? window.innerHeight : 800 },
    ),
  );

  const existingLink = parseMarkdownLink(selection.text, selection.start, selection.end);

  // Reset inline URL editor if selection moves to another block.
  useEffect(() => {
    setLinkMode(false);
    setUrlDraft(existingLink?.url ?? '');
  }, [selection.blockId, existingLink?.url]);

  useLayoutEffect(() => {
    const el = toolbarRef.current;
    const width = el?.offsetWidth ?? FALLBACK_WIDTH;
    const height = el?.offsetHeight ?? FALLBACK_HEIGHT;
    setPos(
      computeToolbarPosition(
        selection.anchor,
        { width, height },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [selection.anchor, linkMode]);

  useEffect(() => {
    if (linkMode) urlInputRef.current?.focus();
  }, [linkMode]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!toolbarRef.current || !target) return;
      if (toolbarRef.current.contains(target)) return;
      if (linkMode) onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [linkMode, onClose]);

  const submitLink = (e: FormEvent) => {
    e.preventDefault();
    onApplyLink(urlDraft);
    setLinkMode(false);
  };

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label="Text formatting"
      data-testid="block-selection-toolbar"
      data-placement={pos.placement}
      style={{ top: pos.top, left: pos.left }}
      className="fixed z-50 flex items-center gap-0.5 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
    >
      {linkMode ? (
        <form onSubmit={submitLink} className="flex items-center gap-1">
          <input
            ref={urlInputRef}
            type="text"
            aria-label="Link URL"
            data-testid="selection-link-input"
            value={urlDraft}
            placeholder="https://example.com"
            onChange={(e) => setUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setLinkMode(false);
              }
            }}
            className="h-7 w-48 rounded border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
          />
          <button
            type="submit"
            aria-label="Apply link"
            data-testid="selection-link-apply"
            className="flex h-7 w-7 items-center justify-center rounded bg-primary text-primary-foreground hover:opacity-90"
          >
            <LuCheck className="h-3.5 w-3.5" aria-hidden />
          </button>
          {existingLink && (
            <button
              type="button"
              aria-label="Remove link"
              data-testid="selection-link-remove"
              onClick={() => {
                onRemoveLink();
                setLinkMode(false);
              }}
              className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <LuUnlink className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          <button
            type="button"
            aria-label="Cancel link"
            onClick={() => setLinkMode(false)}
            className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          >
            <LuX className="h-3.5 w-3.5" aria-hidden />
          </button>
        </form>
      ) : (
        <>
          {FORMAT_BUTTONS.map(({ kind, label, icon: Icon }) => {
            const active = hasInlineFormat(selection.text, selection.start, selection.end, kind);
            return (
              <button
                key={kind}
                type="button"
                aria-label={label}
                aria-pressed={active}
                data-testid={`selection-format-${kind}`}
                // Prevent mousedown from clearing the textarea's selection.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onFormat(kind)}
                className={`flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-accent hover:text-accent-foreground ${
                  active ? 'bg-accent text-accent-foreground' : 'text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />
              </button>
            );
          })}
          <div className="mx-0.5 h-4 w-px bg-border" aria-hidden />
          <button
            type="button"
            aria-label="Link"
            aria-pressed={Boolean(existingLink)}
            data-testid="selection-format-link"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setUrlDraft(existingLink?.url ?? '');
              setLinkMode(true);
            }}
            className={`flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-accent hover:text-accent-foreground ${
              existingLink ? 'bg-accent text-accent-foreground' : 'text-foreground'
            }`}
          >
            <LuLink className="h-3.5 w-3.5" aria-hidden />
          </button>
        </>
      )}
    </div>
  );
}
