/**
 * Reusable grid-tile shell for `HologramGlobe` with optional bottom dock
 * (e.g., timeline scrubber), inspector drawer, status banners, and an
 * accessible Expand-to-Modal (`z-dialog`, Escape dismiss, focus trap).
 */

import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LuMaximize2, LuMinimize2 } from 'react-icons/lu';

import { useEscapeDismiss } from '../../kit/kit-ui';
import { useFocusTrap } from '../../lib/use-focus-trap';
import { HologramGlobe, type HologramGlobeProps } from './hologram-globe';

export type GlobeTileProps = Omit<HologramGlobeProps, 'density'> & {
  title?: string;
  /** Controlled expanded modal state. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** Optional header strip inside the expanded modal (e.g., refresh & freshness pill). */
  modalHeaderExtra?: ReactNode;
  /** Optional non-blocking notice banner above the globe canvas. */
  banner?: ReactNode;
  /** Optional bottom dock below the globe canvas (e.g., per-date timeline scrubber). */
  bottomDock?: ReactNode;
  /** Optional side/overlay inspector drawer (e.g., country breakdown panel). */
  inspectorDrawer?: ReactNode;
  /** Optional compact footer below the bottom dock (e.g., source status strip). */
  footer?: ReactNode;
  /** Show an inline expand button in the top-right corner when no outer header provides one. */
  showExpandButton?: boolean;
};

export function GlobeTile({
  title = '3D Hologram Globe',
  expanded: controlledExpanded,
  onExpandedChange,
  modalHeaderExtra,
  banner,
  bottomDock,
  inspectorDrawer,
  footer,
  showExpandButton = false,
  className = '',
  ...globeProps
}: GlobeTileProps) {
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = controlledExpanded ?? ownExpanded;
  const setExpanded = (next: boolean) => {
    if (controlledExpanded === undefined) setOwnExpanded(next);
    onExpandedChange?.(next);
  };

  const modalRef = useRef<HTMLDivElement>(null);
  useEscapeDismiss(expanded, () => setExpanded(false));
  useFocusTrap(modalRef, expanded);

  const renderCore = (density: 'compact' | 'expanded') => (
    <div
      data-globe-interactive
      className={`flex h-full min-h-0 flex-col overflow-hidden ${className}`}
    >
      {banner ? <div className="shrink-0">{banner}</div> : null}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <HologramGlobe {...globeProps} density={density} />
          {showExpandButton && density === 'compact' ? (
            <button
              type="button"
              aria-label={`Expand ${title}`}
              title={`Expand ${title}`}
              data-testid="globe-expand-button"
              onClick={(event) => {
                event.stopPropagation();
                setExpanded(true);
              }}
              className="pointer-events-auto absolute right-2 top-2 z-popover flex h-7 w-7 items-center justify-center rounded-md border border-border/80 bg-background/80 text-muted-foreground shadow-sm backdrop-blur-md transition-colors duration-150 hover:bg-accent hover:text-foreground"
            >
              <LuMaximize2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {inspectorDrawer ? (
          density === 'expanded' ? (
            <aside className="h-full w-[340px] shrink-0 overflow-y-auto border-l border-border bg-card/95 backdrop-blur-md">
              {inspectorDrawer}
            </aside>
          ) : (
            <aside className="absolute bottom-2 right-2 top-11 z-popover w-[270px] max-w-[85%] overflow-y-auto rounded-lg border border-border bg-card/95 shadow-xl backdrop-blur-md">
              {inspectorDrawer}
            </aside>
          )
        ) : null}
      </div>

      {bottomDock ? (
        <div className="shrink-0 border-t border-border/70 bg-background/60 px-2.5 py-1.5 backdrop-blur-sm">
          {bottomDock}
        </div>
      ) : null}

      {footer ? (
        <div className="shrink-0 border-t border-border/60 bg-background/40 px-2.5 py-1">
          {footer}
        </div>
      ) : null}
    </div>
  );

  return (
    <>
      {!expanded ? (
        renderCore('compact')
      ) : (
        <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
          Expanded in modal view
        </div>
      )}

      {expanded && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setExpanded(false);
              }}
              className="fixed inset-0 z-dialog flex items-center justify-center bg-background/75 p-4 backdrop-blur-sm"
            >
              <div
                ref={modalRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                data-testid="globe-expanded-modal"
                className="flex h-[88vh] w-[92vw] max-w-[1440px] flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-2xl focus:outline-none"
              >
                <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
                  <h2 className="text-sm font-semibold text-foreground">{title}</h2>
                  <div className="flex items-center gap-2">
                    {modalHeaderExtra}
                    <button
                      type="button"
                      aria-label={`Close expanded ${title}`}
                      data-testid="globe-close-modal"
                      onClick={() => setExpanded(false)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground"
                    >
                      <LuMinimize2 className="h-3.5 w-3.5" />
                      <span>Close</span>
                    </button>
                  </div>
                </header>
                <div className="min-h-0 flex-1">{renderCore('expanded')}</div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
