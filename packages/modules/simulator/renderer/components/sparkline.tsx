import { LuTrash2 } from 'react-icons/lu';

export type SparkSeries = { label: string; color: string; values: number[] };

export type SparklineProps = {
  series: SparkSeries[];
  width?: number;
  height?: number;
  /** Optional callback to clear chart history. When provided, a clear button renders in the legend. */
  onClear?(): void;
  /** Optional accessible chart label override. */
  ariaLabel?: string;
  /** Optional compact mode for embedded HUD overlays. */
  compact?: boolean;
};

const fmtNum = (v: number) => {
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1000) return Math.round(v).toString();
  if (Number.isInteger(v)) return String(v);
  return v.toFixed(Math.abs(v) < 1 ? 3 : 1);
};

/**
 * A multi-series SVG sparkline sharing one y-scale (Phase 127 Theme E.4, upgraded Phase 158 Theme H).
 * Written here rather than imported from Science's plot component because a module may not import another module.
 * Displays a color legend, min/max readout, and optional clear-history button.
 */
export function Sparkline({
  series,
  width = 480,
  height = 96,
  onClear,
  ariaLabel,
  compact = false,
}: SparklineProps) {
  const allValues = series.flatMap((s) => s.values).filter(Number.isFinite);
  const rawMin = allValues.length > 0 ? Math.min(...allValues) : 0;
  const rawMax = allValues.length > 0 ? Math.max(...allValues) : 1;
  const useZeroFloor = rawMin >= 0;
  const min = useZeroFloor ? 0 : rawMin;
  const max = Math.max(useZeroFloor ? 1 : rawMin + 1e-6, rawMax);
  const span = Math.max(1e-9, max - min);
  const pad = 2;

  const points = (values: number[]) =>
    values
      .map((v, i) => {
        const x = pad + (i / Math.max(1, values.length - 1)) * (width - 2 * pad);
        const y = height - pad - ((v - min) / span) * (height - 2 * pad);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const hasData = allValues.length > 0;
  const displayMin = hasData ? rawMin : 0;
  const displayMax = hasData ? rawMax : 0;

  return (
    <figure className={`m-0 flex flex-col ${compact ? 'gap-1' : 'gap-1.5'}`}>
      <svg
        role="img"
        aria-label={ariaLabel ?? (series.map((s) => s.label).join(' and ') || 'Telemetry chart')}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible rounded border border-border/50 bg-background/40"
        preserveAspectRatio="none"
      >
        {/* Subtle horizontal reference lines */}
        <line x1={pad} y1={pad} x2={width - pad} y2={pad} stroke="currentColor" strokeOpacity={0.08} strokeDasharray="2 3" />
        <line
          x1={pad}
          y1={height / 2}
          x2={width - pad}
          y2={height / 2}
          stroke="currentColor"
          strokeOpacity={0.06}
          strokeDasharray="2 3"
        />
        <line
          x1={pad}
          y1={height - pad}
          x2={width - pad}
          y2={height - pad}
          stroke="currentColor"
          strokeOpacity={0.1}
        />
        {series.map((s) =>
          s.values.length < 2 ? null : (
            <polyline
              key={s.label}
              data-series={s.label}
              fill="none"
              stroke={s.color}
              strokeWidth={1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={points(s.values)}
            />
          ),
        )}
      </svg>
      <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
        {series.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1">
            <span className="inline-block size-2 rounded-full" style={{ background: s.color }} />
            <span className="text-foreground/80">{s.label}</span>
            <span>{s.values.length > 0 ? fmtNum(s.values[s.values.length - 1]!) : '0'}</span>
          </span>
        ))}
        <span className="ml-auto inline-flex items-center gap-2">
          <span data-testid="sparkline-minmax">
            min {fmtNum(displayMin)} · max {fmtNum(displayMax)}
          </span>
          {onClear && (
            <button
              type="button"
              aria-label="Clear chart history"
              onClick={onClear}
              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <LuTrash2 className="size-3" />
              Clear
            </button>
          )}
        </span>
      </figcaption>
    </figure>
  );
}
