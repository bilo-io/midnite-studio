import { useEffect, useRef, useState, type RefObject } from 'react';

import { cellAt, lineCells, type View } from '../sims/grid';
import type { RlePattern } from '../sims/rle';
import { DEFAULT_VIEW, panViewBy, shouldShowGridlines, zoomViewAt } from '../sims/visual-helpers';

export type AutomataCanvasProps = {
  w: number;
  h: number;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  view: View;
  onView(view: View): void;
  /** Life-like only: pointer strokes toggle cells. `final` is true on pointer-up. */
  editable: boolean;
  onStroke(cells: [number, number][], erase: boolean, final: boolean): void;
  /** Optional crisp gridlines overlay when zoomed in (zoom >= 3×). */
  showGrid?: boolean;
  /** Optional pattern preview following the cursor before click-to-place. */
  previewPattern?: RlePattern | null;
  onPlacePattern?: (pattern: RlePattern, ox: number, oy: number) => void;
  onCancelPreview?: () => void;
};

/**
 * The grid as a pixelated canvas, one pixel per cell.
 * Wheel zooms 1–16× about the pointer; middle-drag, Space-drag, or Shift-drag pans;
 * a plain drag draws (left: alive; right or Alt: dead); when a stamp preview is active,
 * hovering previews it and clicking places it.
 */
export function AutomataCanvas(p: AutomataCanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef(p.view);
  view.current = p.view;
  const onView = useRef(p.onView);
  onView.current = p.onView;
  const drag = useRef<{ kind: 'pan' | 'draw'; erase: boolean; last: [number, number] | null; x: number; y: number } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);

  const hasPreview = Boolean(p.previewPattern);
  const onCancelPreview = useRef(p.onCancelPreview);
  onCancelPreview.current = p.onCancelPreview;

  // Track Space for space-drag panning and Escape to cancel pattern placement.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && e.target === document.body) {
        setSpaceDown(true);
      } else if (e.key === 'Escape' && hasPreview) {
        onCancelPreview.current?.();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceDown(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [hasPreview]);

  // A native, non-passive wheel listener: React's `onWheel` cannot preventDefault, and the page must not scroll.
  useEffect(() => {
    const el = host.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left - rect.width / 2;
      const py = e.clientY - rect.top - rect.height / 2;
      onView.current(zoomViewAt(v, factor, px, py));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const cell = (e: React.PointerEvent): [number, number] | null => {
    const c = p.canvasRef.current;
    return c === null ? null : cellAt(e.clientX, e.clientY, c.getBoundingClientRect(), p.w, p.h);
  };

  const endStroke = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'draw') p.onStroke([], d.erase, true);
  };

  const gridActive = shouldShowGridlines(p.showGrid ?? true, p.view.zoom);
  const canvasW = p.w * p.view.zoom;
  const canvasH = p.h * p.view.zoom;
  const canvasTransform = `translate(calc(-50% + ${p.view.x}px), calc(-50% + ${p.view.y}px))`;
  const isTransformed = p.view.zoom !== 1 || p.view.x !== 0 || p.view.y !== 0;

  return (
    <div
      ref={host}
      role="img"
      aria-label="Cellular automaton"
      data-gridlines={gridActive ? 'on' : 'off'}
      data-stamp-preview={p.previewPattern ? 'on' : 'off'}
      className={`relative h-full min-h-64 flex-1 overflow-hidden bg-black/50 ${spaceDown ? 'cursor-grab' : p.previewPattern ? 'cursor-crosshair' : ''}`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerLeave={() => setHoverCell(null)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        if (e.shiftKey || e.button === 1 || spaceDown) {
          drag.current = { kind: 'pan', erase: false, last: null, x: e.clientX, y: e.clientY };
          return;
        }
        if (p.previewPattern && p.editable) {
          const c = cell(e);
          if (c !== null) {
            if (e.button === 2) {
              p.onCancelPreview?.();
            } else {
              p.onPlacePattern?.(p.previewPattern, c[0], c[1]);
            }
          }
          return;
        }
        if (!p.editable) return;
        const erase = e.button === 2 || e.altKey;
        const c = cell(e);
        drag.current = { kind: 'draw', erase, last: c, x: e.clientX, y: e.clientY };
        if (c !== null) p.onStroke([c], erase, false);
      }}
      onPointerMove={(e) => {
        if (p.previewPattern && p.editable) {
          setHoverCell(cell(e));
        }
        const d = drag.current;
        if (d === null) return;
        if (d.kind === 'pan') {
          onView.current(panViewBy(view.current, e.clientX - d.x, e.clientY - d.y));
          d.x = e.clientX;
          d.y = e.clientY;
          return;
        }
        const c = cell(e);
        if (c === null) return;
        p.onStroke(d.last === null ? [c] : lineCells(d.last, c), d.erase, false);
        d.last = c;
      }}
      onPointerUp={endStroke}
      onPointerCancel={endStroke}
    >
      <canvas
        ref={p.canvasRef}
        width={p.w}
        height={p.h}
        data-testid="automata-canvas"
        className="absolute left-1/2 top-1/2"
        style={{
          width: canvasW,
          height: canvasH,
          imageRendering: 'pixelated',
          transform: canvasTransform,
        }}
      />
      {gridActive && (
        <div
          aria-hidden="true"
          data-testid="automata-gridlines"
          className="pointer-events-none absolute left-1/2 top-1/2"
          style={{
            width: canvasW,
            height: canvasH,
            transform: canvasTransform,
            backgroundImage:
              'linear-gradient(to right, rgba(148,163,184,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.22) 1px, transparent 1px)',
            backgroundSize: `${p.view.zoom}px ${p.view.zoom}px`,
          }}
        />
      )}
      {p.previewPattern && hoverCell && (
        <div
          aria-hidden="true"
          data-testid="automata-stamp-preview"
          className="pointer-events-none absolute left-1/2 top-1/2"
          style={{
            width: canvasW,
            height: canvasH,
            transform: canvasTransform,
          }}
        >
          {p.previewPattern.cells.map(([cx, cy], idx) => {
            const tx = (((hoverCell[0] + cx) % p.w) + p.w) % p.w;
            const ty = (((hoverCell[1] + cy) % p.h) + p.h) % p.h;
            return (
              <span
                key={idx}
                className="absolute bg-cyan-300/60 ring-1 ring-cyan-200/80"
                style={{
                  left: tx * p.view.zoom,
                  top: ty * p.view.zoom,
                  width: Math.max(1, p.view.zoom),
                  height: Math.max(1, p.view.zoom),
                }}
              />
            );
          })}
        </div>
      )}
      <div className="absolute bottom-2 right-2 flex items-center gap-2">
        {isTransformed && (
          <button
            type="button"
            className="rounded border border-border bg-background/85 px-2 py-0.5 text-xs text-foreground shadow-sm backdrop-blur hover:bg-muted"
            onClick={() => onView.current(DEFAULT_VIEW)}
          >
            Reset view
          </button>
        )}
        <span className="pointer-events-none rounded bg-background/70 px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground backdrop-blur">
          {p.view.zoom.toFixed(1)}×
        </span>
      </div>
    </div>
  );
}
