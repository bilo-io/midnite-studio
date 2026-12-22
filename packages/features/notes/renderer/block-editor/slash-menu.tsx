import { useEffect, useRef } from 'react';

import type { BlockSpec } from './block-specs';

/**
 * The `/` menu: a listbox under the block being typed in. Focus stays in the
 * block's textarea (the menu is driven by its keydown), so the listbox only
 * renders and reports clicks; `activeIndex` is owned by the editor.
 */
export function SlashMenu({
  items,
  activeIndex,
  onPick,
  onHover,
}: {
  items: readonly BlockSpec[];
  activeIndex: number;
  onPick: (spec: BlockSpec) => void;
  onHover: (index: number) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  return (
    <div
      ref={listRef}
      role="listbox"
      aria-label="Insert block"
      data-testid="block-slash-menu"
      className="absolute left-12 top-full z-30 mt-1 max-h-72 w-64 overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
      // Keep the textarea focused: a mousedown here would blur it first.
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.length === 0 ? (
        <div className="px-2 py-1.5 text-xs text-muted-foreground">No matching blocks</div>
      ) : (
        items.map((spec, k) => {
          const Icon = spec.icon;
          return (
            <div
              key={spec.type}
              role="option"
              aria-selected={k === activeIndex}
              data-testid={`slash-item-${spec.type}`}
              onMouseEnter={() => onHover(k)}
              onClick={() => onPick(spec)}
              className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm ${
                k === activeIndex ? 'bg-accent text-accent-foreground' : ''
              }`}
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border bg-background">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <span className="flex-1">{spec.label}</span>
              {spec.hint && <span className="font-mono text-[11px] text-muted-foreground">{spec.hint}</span>}
            </div>
          );
        })
      )}
    </div>
  );
}
