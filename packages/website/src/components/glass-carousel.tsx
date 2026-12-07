import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { LuChevronLeft, LuChevronRight, LuPause, LuPlay } from 'react-icons/lu';

import { useReducedMotion } from '../hooks/use-reduced-motion';
import { useSwipe } from '../hooks/use-swipe';

/** `d` wrapped into (-n/2, n/2]: how many steps right (+) or left (-) of the selected card. */
const wrap = (d: number, n: number) => {
  const x = ((d % n) + n) % n;
  return x > n / 2 ? x - n : x;
};

/** Each card's place relative to the selected one; `gen` bumps when it jumps across the ring. */
type Place = { offset: number; gen: number };
type Ring = { active: number; places: Place[] };

const ringAt = (active: number, n: number, prev?: Ring, step = 0): Ring => ({
  active,
  places: Array.from({ length: n }, (_, i) => {
    const offset = wrap(i - active, n);
    const before = prev?.places[i];
    // A card that would have to cross the stage to get to its new side is remounted there.
    return { offset, gen: before ? before.gen + (before.offset - step === offset ? 0 : 1) : 0 };
  }),
});

/** What a card needs from the carousel: whether it is selected, and the props for its glass element. */
export type CardSlot = {
  selected: boolean;
  cardProps: {
    className: string;
    tabIndex?: number;
    onClick: (e: MouseEvent) => void;
  };
};

export type GlassCarouselProps<T> = {
  items: readonly T[];
  keyOf: (item: T) => string;
  titleOf: (item: T) => string;
  /** The carousel's name ("The midnyte apps") and one item's ("app"), for its labels. */
  label: string;
  noun: string;
  /** How many cards show on either side of the selected one. */
  reach?: number;
  /** Turns to the next card every this many ms, while on screen and not hovered, focused or dragged. */
  interval?: number;
  renderCard: (item: T, index: number, slot: CardSlot) => ReactNode;
};

const SPEEDS = { 3: 1, 2: 1.4, 1: 1.9 } as const;

/**
 * A ring of glass cards: the selected one in the middle, `reach` smaller ones
 * stacked at either side, wrapping round at both ends. Arrows, dots, arrow keys
 * and (on touch) sideways swipes page it; with `interval` it also turns on its
 * own, with a progress bar, a speed button and a pause button. Each turn sweeps
 * a shimmer across the selected card and cascades it outwards through the
 * stack.
 *
 * Ported from bilo.dev (`bilo-io/bilo`, `src/components/ui/GlassCarousel.tsx`),
 * without the router: a card is a plain link, so the selected one simply
 * navigates. The cards move by CSS transitions on a `--pos` per card, and the
 * drag offset is a CSS variable, so nothing re-renders per frame. Styles are
 * the `.ws-gc-*` rules in `styles/landing.css`.
 */
export function GlassCarousel<T>(props: GlassCarouselProps<T>) {
  return props.items.length ? <RingView {...props} /> : null;
}

function RingView<T>({ items, keyOf, titleOf, label, noun, reach = 3, interval = 3200, renderCard }: GlassCarouselProps<T>) {
  const n = items.length;
  const [ring, setRing] = useState<Ring>(() => ringAt(0, n));
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 3>(3);
  const [autoplaying, setAutoplaying] = useState(false);
  const [cycleKey, setCycleKey] = useState(0);
  const scheduleRef = useRef<() => void>(() => {});
  const reducedMotion = useReducedMotion();
  const { active } = ring;
  const regionRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLUListElement>(null);

  /** Select card `to`, turning the ring the short way round. */
  const go = (to: number) =>
    setRing((prev) => (to === prev.active ? prev : ringAt(to, n, prev, wrap(to - prev.active, n))));
  /** Turn one card along, from wherever the ring is now (so quick repeats all count). */
  const turn = (dir: 1 | -1) => setRing((prev) => (n > 1 ? ringAt((prev.active + dir + n) % n, n, prev, dir) : prev));

  // A turn by hand stops the autoplay for good, as carousel guidance asks; the play button restarts it.
  const turnByHand = (dir: 1 | -1) => {
    setPaused(true);
    turn(dir);
  };
  const goByHand = (to: number) => {
    setPaused(true);
    go(to);
  };
  const effectiveInterval = interval ? Math.round(interval * SPEEDS[speed]) : 0;
  const cycleSpeed = () => {
    setSpeed((s) => (s === 3 ? 2 : s === 2 ? 1 : 3));
    setCycleKey((k) => k + 1);
  };

  useSwipe(stageRef, turnByHand, () => n > 1, { glide: true });

  // The selected card's drift and shimmer run only while the carousel is on screen.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => stage.toggleAttribute('data-live', !!e?.isIntersecting));
    io.observe(stage);
    return () => io.disconnect();
  }, []);

  // Auto-advance. `schedule` decides whether the ring may turn and (re)starts the one timer. It
  // holds while off screen, in a hidden tab, under reduced motion, when paused, or while the
  // visitor points at, keyboard-focuses or drags the selected card.
  useEffect(() => {
    const region = regionRef.current;
    const stage = stageRef.current;
    if (!effectiveInterval || n < 2 || !region || !stage || typeof IntersectionObserver === 'undefined') {
      setAutoplaying(false);
      return;
    }
    let onScreen = false;
    let hovered = false;
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      const focused = !!region.querySelector(':focus-visible');
      const run =
        !paused && onScreen && !hovered && !focused && !document.hidden && !reducedMotion && !stage.hasAttribute('data-dragging');
      setAutoplaying(run);
      if (run) timer = window.setTimeout(() => turn(1), effectiveInterval);
    };
    scheduleRef.current = schedule;
    const overActive = (target: EventTarget | null) =>
      !!(target as HTMLElement | null)?.closest?.('.ws-gc-slide[data-pos="0"] .ws-gc-card');
    schedule();
    const io = new IntersectionObserver(([e]) => {
      onScreen = !!e?.isIntersecting;
      schedule();
    });
    io.observe(stage);
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const next = overActive(e.target);
      if (next !== hovered) {
        hovered = next;
        stage.toggleAttribute('data-hover-active', hovered);
        schedule();
      }
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !hovered) return;
      hovered = false;
      stage.removeAttribute('data-hover-active');
      schedule();
    };
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerleave', onLeave);
    region.addEventListener('focusin', schedule);
    region.addEventListener('focusout', schedule);
    document.addEventListener('visibilitychange', schedule);
    const drag = new MutationObserver(schedule);
    drag.observe(stage, { attributes: true, attributeFilter: ['data-dragging'] });
    return () => {
      window.clearTimeout(timer);
      scheduleRef.current = () => {};
      stage.removeAttribute('data-hover-active');
      io.disconnect();
      drag.disconnect();
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerleave', onLeave);
      region.removeEventListener('focusin', schedule);
      region.removeEventListener('focusout', schedule);
      document.removeEventListener('visibilitychange', schedule);
    };
    // `turn` only calls setRing, so it need not be a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveInterval, n, paused, reducedMotion]);

  // Any turn, by hand or by timer, or a speed change restarts the timer from the current card.
  useEffect(() => {
    scheduleRef.current();
  }, [active, cycleKey]);

  const current = items[active];
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1);
  const showAutoplay = !!interval && !reducedMotion;

  return (
    <div ref={regionRef} role="region" aria-roledescription="carousel" aria-label={label}>
      <ul
        ref={stageRef}
        className="ws-gc-stage"
        tabIndex={0}
        aria-label={`${Noun}s, use the arrow keys to page`}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            turnByHand(e.key === 'ArrowRight' ? 1 : -1);
          }
        }}
      >
        {items.map((item, i) => {
          const place = ring.places[i] ?? { offset: 0, gen: 0 };
          const pos = Math.max(-(reach + 1), Math.min(reach + 1, place.offset));
          const selected = pos === 0;
          const shown = Math.abs(pos) <= reach;
          // A side card is a shortcut to itself: a click brings it to the middle instead of following it.
          const onClick = (e: MouseEvent) => {
            if (selected) return;
            e.preventDefault();
            goByHand(i);
          };
          return (
            <li
              key={`${keyOf(item)}-${place.gen}`}
              className={`ws-gc-slide${place.gen ? ' ws-gc-slide--in' : ''}`}
              data-pos={pos}
              style={{ '--pos': pos, '--dist': Math.abs(pos) } as CSSProperties}
              aria-hidden={selected ? undefined : true}
              inert={!shown}
            >
              <div className="ws-gc-frame" role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${n}: ${titleOf(item)}`}>
                {renderCard(item, i, {
                  selected,
                  cardProps: { className: 'ws-gc-card group', tabIndex: selected ? undefined : -1, onClick },
                })}
                {!reducedMotion && shown ? <span key={`shimmer-${active}`} className="ws-gc-shimmer" aria-hidden="true" /> : null}
              </div>
            </li>
          );
        })}
      </ul>
      {/* Silent while it turns on its own, so a screen reader is not interrupted every few seconds. */}
      <p className="sr-only" aria-live={autoplaying ? 'off' : 'polite'}>
        {current ? `${Noun} ${active + 1} of ${n}: ${titleOf(current)}` : ''}
      </p>

      {n > 1 ? (
        <>
          <div className="mt-6 flex items-center justify-center gap-3 sm:gap-4">
            {showAutoplay ? (
              <button
                type="button"
                className="ws-gc-btn font-mono text-xs font-semibold tabular-nums"
                onClick={cycleSpeed}
                aria-label={`Autoplay speed x${speed}, click to change`}
              >
                x{speed}
              </button>
            ) : null}
            <button type="button" className="ws-gc-btn" onClick={() => turnByHand(-1)} aria-label={`Previous ${noun}`}>
              <LuChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="hidden flex-wrap items-center justify-center gap-2 sm:flex">
              {items.map((item, i) => (
                <button
                  key={keyOf(item)}
                  type="button"
                  className="ws-gc-dot"
                  aria-label={`Go to ${titleOf(item)}`}
                  aria-current={i === active ? 'true' : undefined}
                  onClick={() => goByHand(i)}
                />
              ))}
            </div>
            <p className="font-mono text-sm text-fg-muted sm:hidden" aria-hidden="true">
              {String(active + 1).padStart(2, '0')} / {String(n).padStart(2, '0')}
            </p>
            <button type="button" className="ws-gc-btn" onClick={() => turnByHand(1)} aria-label={`Next ${noun}`}>
              <LuChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
            {showAutoplay ? (
              <button
                type="button"
                className="ws-gc-btn"
                onClick={() => setPaused((v) => !v)}
                aria-label={paused ? 'Play autoplay' : 'Pause autoplay'}
              >
                {paused ? <LuPlay className="h-4 w-4" aria-hidden="true" /> : <LuPause className="h-4 w-4" aria-hidden="true" />}
              </button>
            ) : null}
          </div>
          {showAutoplay ? (
            <div className="ws-gc-progress mx-auto mt-3" aria-hidden="true">
              <div
                key={`${active}-${cycleKey}-${autoplaying ? 'run' : 'pause'}`}
                className={`ws-gc-progress-bar${autoplaying ? ' ws-gc-progress-bar--running' : ''}`}
                style={{ '--ws-gc-interval': `${effectiveInterval}ms` } as CSSProperties}
              />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
