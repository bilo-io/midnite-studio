import { LoadingRegion, SEVERITY_STYLE, useNow } from '@midnite/studio-frame';
import type { SecurityFindingSeverity } from '@midnite/studio-shared';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { LuRotateCcw, LuTriangleAlert } from 'react-icons/lu';

import { useCountUp } from './use-count-up';

/**
 * On every endless animation here: it holds still while the window has lost focus (`useWindowFocusGate`, set by the
 * pane). Entrances are left alone, since pausing one at its first frame would hide what it reveals.
 */
export const HOLD_WHEN_BLURRED = '[html[data-window-focused=false]_&]:[animation-play-state:paused]';

/** One severity, one colour, one glyph and one word, wherever it is drawn. Derived from `@midnite/studio-frame`. */
export const SEVERITY_LOOK: Record<
  SecurityFindingSeverity,
  { label: string; icon: ComponentType<{ className?: string }>; fill: string; stroke: string; text: string }
> = {
  critical: {
    label: SEVERITY_STYLE.critical.label,
    icon: SEVERITY_STYLE.critical.icon,
    fill: SEVERITY_STYLE.critical.fill,
    stroke: SEVERITY_STYLE.critical.stroke,
    text: SEVERITY_STYLE.critical.text,
  },
  high: {
    label: SEVERITY_STYLE.high.label,
    icon: SEVERITY_STYLE.high.icon,
    fill: SEVERITY_STYLE.high.fill,
    stroke: SEVERITY_STYLE.high.stroke,
    text: SEVERITY_STYLE.high.text,
  },
  medium: {
    label: SEVERITY_STYLE.medium.label,
    icon: SEVERITY_STYLE.medium.icon,
    fill: SEVERITY_STYLE.medium.fill,
    stroke: SEVERITY_STYLE.medium.stroke,
    text: SEVERITY_STYLE.medium.text,
  },
  low: {
    label: SEVERITY_STYLE.low.label,
    icon: SEVERITY_STYLE.low.icon,
    fill: SEVERITY_STYLE.low.fill,
    stroke: SEVERITY_STYLE.low.stroke,
    text: SEVERITY_STYLE.low.text,
  },
  info: {
    label: SEVERITY_STYLE.info.label,
    icon: SEVERITY_STYLE.info.icon,
    fill: SEVERITY_STYLE.info.fill,
    stroke: SEVERITY_STYLE.info.stroke,
    text: SEVERITY_STYLE.info.text,
  },
};

export const plural = (n: number, noun: string): string => `${n.toLocaleString()} ${noun}${n === 1 ? '' : 's'}`;

function agoText(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

/** A time that keeps itself current off the renderer's one shared clock. */
export function Ago({ at }: { at: number }) {
  const now = useNow();
  return <time dateTime={new Date(at).toISOString()}>{agoText(at, now.getTime())}</time>;
}

/** The headline figure. The run-up is for the eye; a screen reader is given the value. */
export function CountUp({ value, className = '' }: { value: number; className?: string }) {
  const shown = useCountUp(value);
  return (
    <span className={`font-bold tabular-nums tracking-tight ${className}`}>
      <span aria-hidden>{shown.toLocaleString()}</span>
      <span className="sr-only">{value.toLocaleString()}</span>
    </span>
  );
}

/** False on the first frame and true after it, so a bar has a zero to grow from. */
export function useGrown(): boolean {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return grown;
}

export function Shimmer({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-lane-sweep rounded bg-gradient-to-r from-muted via-muted-foreground/40 to-muted bg-[length:200%_100%] [animation-duration:1.6s] ${HOLD_WHEN_BLURRED} ${className}`}
    />
  );
}

/** What a widget shows until its first answer. */
export function WidgetShimmer({ label }: { label: string }) {
  return (
    <LoadingRegion label={label} className="flex h-full flex-col gap-3 pt-1">
      <Shimmer className="h-9 w-24" />
      <Shimmer className="h-3 w-full" />
      <Shimmer className="h-3 w-4/5" />
      <Shimmer className="h-3 w-3/5" />
    </LoadingRegion>
  );
}

export function WidgetError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 text-center">
      <LuTriangleAlert aria-hidden className="h-6 w-6 text-destructive" />
      <p className="text-xs text-muted-foreground">Could not read {what}.</p>
      <button
        type="button"
        onClick={onRetry}
        className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-accent"
      >
        <LuRotateCcw aria-hidden className="h-3 w-3" />
        Try again
      </button>
    </div>
  );
}

/** Nothing to show, said as the answer it is. */
export function WidgetEmpty({ icon: Icon, title, body, good = false }: { icon: ComponentType<{ className?: string }>; title: string; body?: string; good?: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
      <span className={`rounded-full p-2.5 ${good ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
        <Icon aria-hidden className="h-5 w-5" />
      </span>
      <p className="text-sm font-semibold">{title}</p>
      {body ? <p className="max-w-xs text-[11px] text-muted-foreground">{body}</p> : null}
    </div>
  );
}

export type Tone = 'red' | 'amber' | 'green' | 'neutral';
const DOT: Record<Tone, { fill: string; rgb: string }> = {
  red: { fill: 'bg-red-600', rgb: '220 38 38' },
  amber: { fill: 'bg-amber-400', rgb: '251 191 36' },
  green: { fill: 'bg-emerald-500', rgb: '16 185 129' },
  neutral: { fill: 'bg-muted-foreground/50', rgb: '113 113 122' },
};

/** A state dot. It pulses only for something under way or wrong, so a still board means nothing needs you. */
export function PulseDot({ tone, pulse = false }: { tone: Tone; pulse?: boolean }) {
  const { fill, rgb } = DOT[tone];
  return (
    <span
      aria-hidden
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${fill} ${pulse ? `animate-dot-pulse ${HOLD_WHEN_BLURRED}` : ''}`}
      style={{ '--pulse-a': `rgb(${rgb} / 0.65)`, '--pulse-b': `rgb(${rgb} / 0)` } as React.CSSProperties}
    />
  );
}

export type Segment = { key: string; label: string; value: number; fill: string };

/** One whole split into parts, each as wide as its share. The caller labels it: this is the picture alone. */
export function SegmentBar({ segments, scale = 1, className = 'h-2' }: { segments: readonly Segment[]; /** Share of the track the whole bar fills. */ scale?: number; className?: string }) {
  const grown = useGrown();
  return (
    <div aria-hidden className={`flex gap-0.5 overflow-hidden rounded-full transition-[width] duration-700 ease-out ${className}`} style={{ width: `${grown ? scale * 100 : 0}%` }}>
      {segments
        .filter((s) => s.value > 0)
        .map((s) => (
          <span
            key={s.key}
            title={`${s.label}: ${s.value.toLocaleString()}`}
            className={`min-w-[3px] rounded-sm transition-[flex-grow] duration-700 ${s.fill}`}
            style={{ flexGrow: s.value, flexBasis: 0 }}
          />
        ))}
    </div>
  );
}

const RING = 100;
/** Drawn even for one finding among hundreds; the legend beside the ring has the exact figure. */
const MIN_ARC = 1.5;

/** The arcs of a ring whose whole is `RING` long: small parts are held at a visible size, and the rest share what is left. */
export function ringArcs(values: readonly number[], gap: number): { start: number; length: number }[] {
  const total = values.reduce((sum, v) => sum + v, 0);
  const parts = values.filter((v) => v > 0).length;
  if (total === 0) return values.map(() => ({ start: 0, length: 0 }));
  if (parts === 1) {
    return values.map((v) => ({ start: 0, length: v > 0 ? RING : 0 }));
  }
  const room = RING - parts * gap;
  const small = (v: number): boolean => v > 0 && (v / total) * room < MIN_ARC;
  const held = values.filter(small).length * MIN_ARC;
  const largeTotal = values.reduce((sum, v) => sum + (small(v) ? 0 : v), 0);
  let at = 0;
  return values.map((v) => {
    if (v === 0) return { start: at, length: 0 };
    const length = small(v) ? MIN_ARC : (v / largeTotal) * (room - held);
    const arc = { start: at, length };
    at += length + gap;
    return arc;
  });
}

/** A ring of severities with its total in the middle. */
export function SeverityRing({
  counts,
  active,
  onHover,
  children,
}: {
  counts: Record<SecurityFindingSeverity, number>;
  active: SecurityFindingSeverity | null;
  onHover: (severity: SecurityFindingSeverity | null) => void;
  children: ReactNode;
}) {
  const grown = useGrown();
  const severities = Object.keys(SEVERITY_LOOK) as SecurityFindingSeverity[];
  const arcs = ringArcs(severities.map((s) => counts[s]), 1.2);
  return (
    <div className="relative aspect-square w-full max-w-[11rem]">
      <svg aria-hidden viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r="41" fill="none" strokeWidth="10" className="stroke-muted" />
        {severities.map((severity, i) => {
          const arc = arcs[i];
          if (!arc || arc.length === 0) return null;
          return (
            <circle
              key={severity}
              cx="50"
              cy="50"
              r="41"
              fill="none"
              pathLength={RING}
              strokeWidth={active === severity ? 14 : 10}
              strokeDasharray={`${grown ? arc.length : 0} ${RING}`}
              strokeDashoffset={-arc.start}
              onMouseEnter={() => onHover(severity)}
              onMouseLeave={() => onHover(null)}
              className={`transition-[stroke-dasharray,stroke-dashoffset,stroke-width,opacity] duration-700 ease-out ${SEVERITY_LOOK[severity].stroke} ${active !== null && active !== severity ? 'opacity-40' : ''}`}
            >
              <title>{`${SEVERITY_LOOK[severity].label}: ${counts[severity].toLocaleString()}`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}
