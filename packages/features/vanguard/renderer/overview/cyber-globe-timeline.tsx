/**
 * Interactive per-date UTC timeline scrubber & date-range window selector for
 * the Global Cyberattack Map bottom dock.
 */

import { useRef, useState } from 'react';
import { LuCalendar, LuX } from 'react-icons/lu';

import {
  TIME_WINDOWS,
  formatUtcDayShort,
  type CyberTimeWindow,
  type DailyBucket,
} from './cyber-globe-derive';

export type CyberGlobeTimelineProps = {
  window: CyberTimeWindow;
  onWindowChange: (next: CyberTimeWindow) => void;
  byDate: readonly DailyBucket[];
  maxDailyCount: number;
  pinnedDate: string | null;
  onPinDate: (date: string | null) => void;
  totalIncidents: number;
  activeCountryCount: number;
};

export function CyberGlobeTimeline({
  window,
  onWindowChange,
  byDate,
  maxDailyCount,
  pinnedDate,
  onPinDate,
  totalIncidents,
  activeCountryCount,
}: CyberGlobeTimelineProps) {
  const [hovered, setHovered] = useState<DailyBucket | null>(null);
  const barRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const readout =
    hovered ??
    (pinnedDate ? byDate.find((b) => b.date === pinnedDate) ?? null : null);

  return (
    <div data-globe-interactive className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1" role="group" aria-label="Time window">
          {TIME_WINDOWS.map((w) => (
            <button
              key={w}
              type="button"
              data-testid={`cyber-window-${w}`}
              aria-pressed={window === w}
              onClick={() => {
                onWindowChange(w);
                onPinDate(null);
              }}
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors duration-150 ${
                window === w
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/70 text-muted-foreground hover:bg-accent hover:text-foreground'
              }`}
            >
              {w}
            </button>
          ))}
        </div>

        <div className="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
          {pinnedDate ? (
            <span
              data-testid="cyber-pinned-date"
              className="inline-flex items-center gap-1 rounded-full border border-primary/60 bg-primary/15 px-1.5 py-0.5 font-medium text-foreground"
            >
              <LuCalendar aria-hidden className="h-2.5 w-2.5 text-primary" />
              <span>Pinned: {formatUtcDayShort(pinnedDate)}</span>
              <button
                type="button"
                aria-label="Clear pinned date"
                onClick={() => onPinDate(null)}
                className="rounded-full p-px hover:bg-primary/20"
              >
                <LuX className="h-2.5 w-2.5" />
              </button>
            </span>
          ) : null}

          <span className="truncate tabular-nums" data-testid="cyber-timeline-readout">
            {readout
              ? `${readout.label} · ${readout.count} ${readout.count === 1 ? 'attack' : 'attacks'} · ${readout.countryCount} ${readout.countryCount === 1 ? 'country' : 'countries'}`
              : `${totalIncidents.toLocaleString()} ${totalIncidents === 1 ? 'attack' : 'attacks'} · ${activeCountryCount} ${activeCountryCount === 1 ? 'country' : 'countries'}`}
          </span>
        </div>
      </div>

      {/* Interactive per-date UTC sparkline bars */}
      <div
        role="group"
        aria-label="Daily cyberattacks timeline"
        className="flex h-7 items-end gap-[2px] rounded bg-muted/40 px-1 py-1"
      >
        {byDate.map((bucket, idx) => {
          const ratio = maxDailyCount > 0 ? bucket.count / maxDailyCount : 0;
          const heightPct = bucket.count === 0 ? 12 : Math.max(22, Math.round(ratio * 100));
          const isPinned = pinnedDate === bucket.date;
          const isDimmed = pinnedDate !== null && !isPinned;

          return (
            <button
              key={bucket.date}
              ref={(el) => {
                barRefs.current[idx] = el;
              }}
              type="button"
              data-testid={`cyber-day-bar-${bucket.date}`}
              aria-label={`${bucket.label}: ${bucket.count} attacks across ${bucket.countryCount} countries`}
              aria-pressed={isPinned}
              onMouseEnter={() => setHovered(bucket)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(bucket)}
              onBlur={() => setHovered(null)}
              onClick={() => onPinDate(isPinned ? null : bucket.date)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' && idx < byDate.length - 1) {
                  event.preventDefault();
                  barRefs.current[idx + 1]?.focus();
                } else if (event.key === 'ArrowLeft' && idx > 0) {
                  event.preventDefault();
                  barRefs.current[idx - 1]?.focus();
                }
              }}
              className="group flex h-full min-w-0 flex-1 items-end focus:outline-none"
            >
              <span
                style={{ height: `${heightPct}%` }}
                className={`block w-full rounded-t-[2px] transition-all duration-150 ${
                  isPinned
                    ? 'bg-rose-500 ring-1 ring-primary'
                    : bucket.count === 0
                      ? 'bg-muted-foreground/20 group-hover:bg-muted-foreground/45'
                      : ratio >= 0.7
                        ? 'bg-rose-500/85 group-hover:bg-rose-400'
                        : ratio >= 0.35
                          ? 'bg-amber-500/85 group-hover:bg-amber-400'
                          : 'bg-cyan-500/80 group-hover:bg-cyan-400'
                } ${isDimmed ? 'opacity-40' : ''}`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
