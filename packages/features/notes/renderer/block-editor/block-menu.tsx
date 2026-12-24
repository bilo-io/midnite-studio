import { useEffect, useRef } from 'react';
import { LuCheck, LuTrash2 } from 'react-icons/lu';

import type { BlockSpec } from './block-specs';
import type { BlockType } from './model';

/**
 * Popover opened by clicking a block's drag handle: lets the user convert the
 * block to another element type ("Turn into") or delete it.
 */
export function BlockMenu({
  specs,
  currentType,
  onConvert,
  onDelete,
  onClose,
}: {
  specs: readonly BlockSpec[];
  currentType: BlockType;
  onConvert: (spec: BlockSpec) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!menuRef.current || !target) return;
      if (menuRef.current.contains(target)) return;
      // Clicking the handle itself is toggled by the handle's own click handler.
      if ((target as Element).closest?.('[data-testid="block-drag-handle"]')) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Block options"
      data-testid="block-handle-menu"
      className="absolute left-6 top-full z-40 mt-1 max-h-80 w-60 overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        Turn into
      </div>
      {specs.map((spec) => {
        const Icon = spec.icon;
        const active = spec.type === currentType;
        return (
          <button
            key={spec.type}
            type="button"
            role="menuitemradio"
            aria-checked={active}
            data-testid={`block-menu-item-${spec.type}`}
            onClick={() => onConvert(spec)}
            className={`flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
              active ? 'bg-accent/60 text-accent-foreground' : ''
            }`}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border bg-background">
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </span>
            <span className="flex-1 truncate">{spec.label}</span>
            {active ? (
              <LuCheck className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
            ) : (
              spec.hint && <span className="font-mono text-[11px] text-muted-foreground">{spec.hint}</span>
            )}
          </button>
        );
      })}
      <div className="my-1 border-t border-border" />
      <button
        type="button"
        role="menuitem"
        data-testid="block-menu-delete"
        onClick={onDelete}
        className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-destructive transition-colors hover:bg-destructive/10"
      >
        <LuTrash2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>Delete</span>
      </button>
    </div>
  );
}
