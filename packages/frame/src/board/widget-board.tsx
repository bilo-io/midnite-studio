import { useCallback, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react';

import GridLayout, { useContainerWidth, type LayoutItem } from 'react-grid-layout';
import { LuGripHorizontal, LuTrash2 } from 'react-icons/lu';

import { motionMs } from '../layout/motion';
import {
  BOARD_COLS,
  BOARD_MARGIN,
  BOARD_ROW_HEIGHT,
  moveBoardWidget,
  readingOrder,
  removeBoardWidget,
  resizeBoardWidget,
  sameBoardLayout,
  type BoardItem,
  type BoardWidgetSpec,
} from './board-layout';

const DRAG_HANDLE_CLASS = 'widget-board-drag-handle';
const NO_DRAG_CLASS = 'widget-board-no-drag';

/**
 * The grid's own look, in utilities: `react-grid-layout`'s stylesheet is imported by Studio alone, so without
 * these a suite app has no visible drop target and a resize handle that is laid out as a stray block.
 */
const GRID_CLASS = [
  'relative',
  '[&>.react-grid-item]:transition-[transform,width,height] [&>.react-grid-item]:duration-[var(--board-glide)]',
  '[&>.react-draggable-dragging]:!transition-none [&>.react-draggable-dragging]:z-20 [&>.react-draggable-dragging]:shadow-xl',
  '[&>.resizing]:!transition-none [&>.resizing]:z-20 [&>.resizing]:shadow-xl',
  '[&>.react-grid-placeholder]:rounded-lg [&>.react-grid-placeholder]:border [&>.react-grid-placeholder]:border-dashed',
  // The grid still renders a handle on a tile that cannot be resized, and says so with this class.
  '[&>.react-resizable-hide>[data-testid=widget-board-resize]]:hidden',
  '[&>.react-grid-placeholder]:border-primary/50 [&>.react-grid-placeholder]:!bg-primary/20',
].join(' ');

/** `...props` is not optional: the grid clones this element to add the pointer handlers that do the resizing. */
function ResizeCorner({ ref, className: _own, ...props }: { ref: Ref<HTMLElement> } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      {...props}
      ref={ref as Ref<HTMLSpanElement>}
      aria-hidden
      data-testid="widget-board-resize"
      className={`${NO_DRAG_CLASS} absolute bottom-0 right-0 z-10 flex h-5 w-5 cursor-se-resize touch-none items-end justify-end p-1`}
    >
      <span className="h-2 w-2 border-b-2 border-r-2 border-muted-foreground/70" />
    </span>
  );
}

export type WidgetBoardProps<Id extends string> = {
  layout: readonly BoardItem<Id>[];
  specs: Readonly<Record<Id, BoardWidgetSpec<Id>>>;
  /** Drag, resize, remove and the arrow keys are live only while editing. */
  editing: boolean;
  onLayoutChange: (next: BoardItem<Id>[]) => void;
  renderWidget: (id: Id) => ReactNode;
  /** Beside the tile's title: a count, a link. Not draggable, so its controls stay clickable. */
  renderHeaderExtra?: (id: Id) => ReactNode;
  /** Extra classes on one tile (a state tint). */
  tileClassName?: (id: Id) => string;
  /** Below this width the tiles stack in reading order, full width, and pointer drag is off. Default: never. */
  stackBelow?: number;
};

/**
 * A re-arrangeable board of widgets: drag by the header, resize by the corner, and, for a keyboard, a grip button
 * per tile whose arrow keys move it in reading order and whose Shift+arrows resize it. Controlled: the caller
 * owns the layout and where it is stored.
 */
export function WidgetBoard<Id extends string>({
  layout,
  specs,
  editing,
  onLayoutChange,
  renderWidget,
  renderHeaderExtra,
  tileClassName,
  stackBelow = 0,
}: WidgetBoardProps<Id>) {
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 960 });
  const [announcement, setAnnouncement] = useState('');
  const latest = useRef(layout);
  latest.current = layout;

  const commit = useCallback(
    (next: BoardItem<Id>[]) => {
      if (!sameBoardLayout(next, latest.current)) onLayoutChange(next);
    },
    [onLayoutChange],
  );

  const ordered = readingOrder(layout);
  const stacked = width < stackBelow;

  const onGripKey = (event: KeyboardEvent, id: Id): void => {
    const back = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
    const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
    if (!back && !forward) return;
    event.preventDefault();
    const spec = specs[id];
    const step = back ? -1 : 1;
    if (event.shiftKey) {
      const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      const next = resizeBoardWidget(layout, spec, horizontal ? { w: step, h: 0 } : { w: 0, h: step });
      const size = next.find((item) => item.i === id);
      commit(next);
      if (size) setAnnouncement(`${spec.title}: ${size.w} columns by ${size.h} rows`);
      return;
    }
    const next = moveBoardWidget(layout, id, step);
    commit(next);
    const place = readingOrder(next).findIndex((item) => item.i === id) + 1;
    setAnnouncement(`${spec.title}: position ${place} of ${next.length}`);
  };

  const tile = (item: BoardItem<Id>): ReactNode => {
    const spec = specs[item.i];
    return (
      <section
        aria-label={spec.title}
        data-widget={item.i}
        className={`flex h-full flex-col overflow-hidden rounded-lg border border-border/80 bg-card text-card-foreground shadow-sm ${tileClassName?.(item.i) ?? ''}`}
      >
        <header
          className={`flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5 ${
            editing && !stacked ? `${DRAG_HANDLE_CLASS} cursor-grab select-none active:cursor-grabbing` : ''
          }`}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {editing ? (
              <button
                type="button"
                aria-label={`Move ${spec.title}`}
                title="Drag, or use the arrow keys to move and Shift with the arrow keys to resize"
                onKeyDown={(event) => onGripKey(event, item.i)}
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LuGripHorizontal aria-hidden className="h-3.5 w-3.5" />
              </button>
            ) : null}
            <h3 className="truncate text-xs font-semibold">{spec.title}</h3>
          </div>
          <div className={`${NO_DRAG_CLASS} flex shrink-0 cursor-auto items-center gap-1`}>
            {renderHeaderExtra?.(item.i)}
            {editing ? (
              <button
                type="button"
                aria-label={`Remove ${spec.title}`}
                onClick={() => commit(removeBoardWidget(layout, item.i))}
                className="rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LuTrash2 aria-hidden className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">{renderWidget(item.i)}</div>
      </section>
    );
  };

  return (
    <div ref={containerRef} data-testid="widget-board" style={{ '--board-glide': `${motionMs()}ms` } as CSSProperties}>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {!mounted ? null : stacked ? (
        <div className="flex flex-col gap-3">
          {ordered.map((item) => (
            <div key={item.i} style={{ height: item.h * (BOARD_ROW_HEIGHT + BOARD_MARGIN[1]) - BOARD_MARGIN[1] }}>
              {tile(item)}
            </div>
          ))}
        </div>
      ) : (
        <GridLayout
          className={GRID_CLASS}
          width={width}
          layout={layout.map((item) => ({ ...item, minW: specs[item.i].minW, minH: specs[item.i].minH }))}
          gridConfig={{ cols: BOARD_COLS, rowHeight: BOARD_ROW_HEIGHT, margin: BOARD_MARGIN, containerPadding: [0, 0] }}
          dragConfig={{ enabled: editing, handle: `.${DRAG_HANDLE_CLASS}`, cancel: `.${NO_DRAG_CLASS}` }}
          resizeConfig={{ enabled: editing, handleComponent: (_axis, ref) => <ResizeCorner ref={ref} /> }}
          onLayoutChange={(next: readonly LayoutItem[]) =>
            commit(next.filter((n) => Object.hasOwn(specs, n.i)).map((n) => ({ i: n.i as Id, x: n.x, y: n.y, w: n.w, h: n.h })))
          }
        >
          {/* Reading order in the DOM too, so Tab follows what is on screen. */}
          {ordered.map((item) => (
            <div key={item.i}>{tile(item)}</div>
          ))}
        </GridLayout>
      )}
    </div>
  );
}
