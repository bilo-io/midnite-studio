import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { SciencePlotFit, SciencePlotMode } from '@midnite/studio-shared';

import { fitLinear, fitPolynomial, seriesPoints } from './regression';
import type { PlotSamples } from './sample';
import { autoRange } from './sample';
import { niceTicks } from './ticks';

export { niceTicks };

export const PLOT_COLORS = ['#06b6d4', '#f59e0b', '#a855f7', '#22c55e'] as const;

const W = 640;
const H = 360;
const RIGHT = 12;
const FIT_SAMPLES = 128;
const MIN_DRAG_PX = 8;

type ZoomBounds = { xMin: number; xMax: number; yMin: number; yMax: number };
type DragBox = { x0: number; y0: number; x1: number; y1: number };
type HoverPoint = { seriesIndex: number; label: string; x: number; y: number; px: number; py: number; color: string };

export type PlotSvgProps = {
  samples: PlotSamples;
  /** `'auto'` takes the percentile range of the samples. */
  y: 'auto' | { min: number; max: number };
  mode?: SciencePlotMode;
  fit?: SciencePlotFit;
  title?: string;
  xLabel?: string;
  yLabel?: string;
  svgRef?: RefObject<SVGSVGElement | null>;
};

/** The SVG path for one series: a new `M` at a `NaN` and at a jump of more than 10 times the visible y-range. */
export function seriesPath(
  xs: readonly number[],
  ys: readonly number[],
  sx: (x: number) => number,
  sy: (y: number) => number,
  yRange: number,
): string {
  let d = '';
  let pen = false;
  let prev = 0;
  for (let i = 0; i < xs.length; i += 1) {
    const y = ys[i]!;
    if (!Number.isFinite(y)) {
      pen = false;
      continue;
    }
    if (pen && Math.abs(y - prev) > 10 * yRange) pen = false;
    d += `${pen ? 'L' : 'M'}${sx(xs[i]!).toFixed(1)} ${sy(y).toFixed(1)}`;
    pen = true;
    prev = y;
  }
  return d;
}

function formatCoord(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  if (abs >= 1e5 || (abs > 0 && abs < 1e-3)) return value.toExponential(2);
  return Number(value.toPrecision(4)).toString();
}

function baseXBounds(xs: readonly number[]): { min: number; max: number } {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const x of xs) {
    if (!Number.isFinite(x)) continue;
    if (x < min) min = x;
    if (x > max) max = x;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 };
  if (max === min) return { min: min - 1, max: max + 1 };
  return { min, max };
}

function computeBarWidth(xs: readonly number[], sx: (x: number) => number, seriesCount: number, plotW: number): number {
  const finite = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  let minGap = Number.POSITIVE_INFINITY;
  for (let i = 1; i < finite.length; i += 1) {
    const gap = Math.abs(sx(finite[i]!) - sx(finite[i - 1]!));
    if (gap > 0.5 && gap < minGap) minGap = gap;
  }
  const groupW = Number.isFinite(minGap) ? Math.min(40, minGap * 0.72) : Math.min(32, plotW / Math.max(1, finite.length) * 0.6);
  return Math.max(1.5, groupW / Math.max(1, seriesCount));
}

function svgPoint(svg: SVGSVGElement | null, clientX: number, clientY: number): { x: number; y: number } {
  if (!svg) return { x: 0, y: 0 };
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return {
    x: ((clientX - rect.left) / rect.width) * W,
    y: ((clientY - rect.top) / rect.height) * H,
  };
}

/**
 * Interactive 2D SVG plot (Phase 126 Theme E.2, Phase 158 Theme D):
 * supports line/scatter/bar modes, hover crosshair + tooltip, drag and pinch (or Cmd/Ctrl+wheel) zoom with
 * transient state; a plain wheel scrolls the notebook past the plot. Also an
 * optional regression overlay with equation + R² badge, and optional title/axis labels.
 */
export function PlotSvg({ samples, y, mode = 'line', fit, title, xLabel, yLabel, svgRef }: PlotSvgProps) {
  const clipId = useId();
  const localRef = useRef<SVGSVGElement | null>(null);
  const ownRef = svgRef ?? localRef;
  const [zoom, setZoom] = useState<ZoomBounds | null>(null);
  const [drag, setDrag] = useState<DragBox | null>(null);
  const [hover, setHover] = useState<HoverPoint | null>(null);

  const left = yLabel ? 56 : 48;
  const top = title ? 28 : 8;
  const bottom = xLabel ? 44 : 32;
  const plotW = W - left - RIGHT;
  const plotH = H - top - bottom;

  const baseX = useMemo(() => baseXBounds(samples.xs), [samples.xs]);
  const baseY = useMemo(() => {
    const allYs = samples.series.flatMap((s) => s.ys);
    if (y !== 'auto') return y;
    const range = autoRange(allYs);
    if (mode === 'bar') {
      return { min: Math.min(0, range.min), max: Math.max(0, range.max) };
    }
    return range;
  }, [samples.series, y, mode]);

  const domain: ZoomBounds = zoom ?? {
    xMin: baseX.min,
    xMax: baseX.max,
    yMin: baseY.min,
    yMax: baseY.max,
  };

  const xSpan = domain.xMax - domain.xMin || 1;
  const ySpan = domain.yMax - domain.yMin || 1;
  const sx = useCallback((x: number) => left + ((x - domain.xMin) / xSpan) * plotW, [left, domain.xMin, xSpan, plotW]);
  const sy = useCallback((v: number) => top + (1 - (v - domain.yMin) / ySpan) * plotH, [top, domain.yMin, ySpan, plotH]);
  const invX = (px: number) => domain.xMin + ((px - left) / plotW) * xSpan;
  const invY = (py: number) => domain.yMin + (1 - (py - top) / plotH) * ySpan;

  const xTicks = niceTicks(domain.xMin, domain.xMax, 6);
  const yTicks = niceTicks(domain.yMin, domain.yMax, 6);

  const fitResult = useMemo(() => {
    if (!fit) return null;
    const target = samples.series[fit.seriesIndex];
    if (!target) return { ok: false as const, message: 'Selected series for fit is unavailable' };
    const pts = seriesPoints(samples.xs, target.ys);
    return fit.kind === 'linear' ? fitLinear(pts) : fitPolynomial(pts, fit.degree ?? 2);
  }, [fit, samples.xs, samples.series]);

  const fitPath = useMemo(() => {
    if (!fitResult?.ok) return '';
    const fxs = Array.from({ length: FIT_SAMPLES }, (_, i) => domain.xMin + (xSpan * i) / (FIT_SAMPLES - 1));
    const fys = fxs.map((x) => fitResult.predict(x));
    return seriesPath(fxs, fys, sx, sy, ySpan);
  }, [fitResult, domain.xMin, xSpan, ySpan, sx, sy]);

  const barW = useMemo(
    () => (mode === 'bar' ? computeBarWidth(samples.xs, sx, samples.series.length, plotW) : 0),
    [mode, samples.xs, sx, samples.series.length, plotW],
  );
  const barBaseline = sy(Math.max(domain.yMin, Math.min(domain.yMax, 0)));
  const scatterRadius = samples.xs.length > 200 ? 2 : 3;

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const pt = svgPoint(e.currentTarget, e.clientX, e.clientY);
    if (drag) {
      setDrag({ ...drag, x1: pt.x, y1: pt.y });
      return;
    }
    if (pt.x < left || pt.x > W - RIGHT || pt.y < top || pt.y > H - bottom) {
      setHover(null);
      return;
    }
    let best: HoverPoint | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let si = 0; si < samples.series.length; si += 1) {
      const s = samples.series[si]!;
      const color = PLOT_COLORS[si % PLOT_COLORS.length]!;
      for (let i = 0; i < samples.xs.length; i += 1) {
        const xv = samples.xs[i]!;
        const yv = s.ys[i]!;
        if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
        if (xv < domain.xMin || xv > domain.xMax) continue;
        const px = sx(xv);
        const py = sy(yv);
        const d = Math.hypot(px - pt.x, py - pt.y);
        if (d < bestDist) {
          bestDist = d;
          best = { seriesIndex: si, label: s.label, x: xv, y: yv, px, py, color };
        }
      }
    }
    setHover(best);
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const pt = svgPoint(e.currentTarget, e.clientX, e.clientY);
    if (pt.x < left || pt.x > W - RIGHT || pt.y < top || pt.y > H - bottom) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setHover(null);
    setDrag({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
  };

  const handlePointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const xMinPx = Math.max(left, Math.min(drag.x0, drag.x1));
    const xMaxPx = Math.min(W - RIGHT, Math.max(drag.x0, drag.x1));
    const yMinPx = Math.max(top, Math.min(drag.y0, drag.y1));
    const yMaxPx = Math.min(H - bottom, Math.max(drag.y0, drag.y1));
    setDrag(null);
    if (xMaxPx - xMinPx >= MIN_DRAG_PX && yMaxPx - yMinPx >= MIN_DRAG_PX) {
      const nextXMin = invX(xMinPx);
      const nextXMax = invX(xMaxPx);
      const nextYMax = invY(yMinPx);
      const nextYMin = invY(yMaxPx);
      if (nextXMax > nextXMin && nextYMax > nextYMin) {
        setZoom({ xMin: nextXMin, xMax: nextXMax, yMin: nextYMin, yMax: nextYMax });
      }
    }
  };

  const handleWheel = (e: WheelEvent) => {
    // A trackpad pinch arrives as a wheel event with `ctrlKey` set.
    if (!e.ctrlKey && !e.metaKey) return;
    const pt = svgPoint(ownRef.current, e.clientX, e.clientY);
    if (pt.x < left || pt.x > W - RIGHT || pt.y < top || pt.y > H - bottom) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 0.85 : 1 / 0.85;
    const anchorX = invX(pt.x);
    const anchorY = invY(pt.y);
    const nextXMin = anchorX - (anchorX - domain.xMin) * factor;
    const nextXMax = anchorX + (domain.xMax - anchorX) * factor;
    const nextYMin = anchorY - (anchorY - domain.yMin) * factor;
    const nextYMax = anchorY + (domain.yMax - anchorY) * factor;
    if (
      Number.isFinite(nextXMin) &&
      Number.isFinite(nextXMax) &&
      Number.isFinite(nextYMin) &&
      Number.isFinite(nextYMax) &&
      nextXMax > nextXMin &&
      nextYMax > nextYMin
    ) {
      setZoom({ xMin: nextXMin, xMax: nextXMax, yMin: nextYMin, yMax: nextYMax });
    }
  };

  // React attaches `onWheel` as a passive listener, where `preventDefault` does nothing and the page zooms too.
  const wheelRef = useRef(handleWheel);
  wheelRef.current = handleWheel;
  useEffect(() => {
    const svg = ownRef.current;
    if (svg === null) return;
    const onWheel = (e: WheelEvent) => wheelRef.current(e);
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [ownRef]);

  const tooltipLeftPct = hover ? Math.min(82, Math.max(2, (hover.px / W) * 100 + 2)) : 0;
  const tooltipTopPct = hover ? Math.max(2, Math.min(72, (hover.py / H) * 100 - 10)) : 0;

  return (
    <figure className="m-0 space-y-1">
      <div className="relative select-none">
        {zoom !== null ? (
          <button
            type="button"
            className="absolute right-2 top-1 z-10 rounded border border-border bg-background/90 px-1.5 py-0.5 text-[11px] hover:bg-muted"
            onClick={() => setZoom(null)}
          >
            Reset zoom
          </button>
        ) : null}
        <svg
          ref={ownRef}
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          role="img"
          aria-label={title ? `Plot: ${title}` : 'Plot'}
          className="max-w-full cursor-crosshair touch-none"
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            setHover(null);
            if (drag) setDrag(null);
          }}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={left} y={top} width={plotW} height={plotH} />
            </clipPath>
          </defs>

          {title ? (
            <text x={left + plotW / 2} y={16} textAnchor="middle" fontSize={12} fontWeight={600} fill="currentColor">
              {title}
            </text>
          ) : null}

          <g stroke="currentColor" strokeOpacity={0.08}>
            {xTicks.map((t) => (
              <line key={`gx${t}`} x1={sx(t)} x2={sx(t)} y1={top} y2={H - bottom} />
            ))}
            {yTicks.map((t) => (
              <line key={`gy${t}`} y1={sy(t)} y2={sy(t)} x1={left} x2={W - RIGHT} />
            ))}
          </g>

          <g stroke="currentColor" strokeOpacity={0.5}>
            {domain.xMin <= 0 && domain.xMax >= 0 ? <line x1={sx(0)} x2={sx(0)} y1={top} y2={H - bottom} /> : null}
            {domain.yMin <= 0 && domain.yMax >= 0 ? <line y1={sy(0)} y2={sy(0)} x1={left} x2={W - RIGHT} /> : null}
          </g>

          <g fontSize={10} fill="currentColor" fillOpacity={0.7}>
            {xTicks.map((t) => (
              <text key={`tx${t}`} x={sx(t)} y={H - bottom + 14} textAnchor="middle">
                {t}
              </text>
            ))}
            {yTicks.map((t) => (
              <text key={`ty${t}`} x={left - 6} y={sy(t) + 3} textAnchor="end">
                {t}
              </text>
            ))}
            {xLabel ? (
              <text x={left + plotW / 2} y={H - 6} textAnchor="middle" fontSize={11} fillOpacity={0.85}>
                {xLabel}
              </text>
            ) : null}
            {yLabel ? (
              <text
                x={14}
                y={top + plotH / 2}
                textAnchor="middle"
                fontSize={11}
                fillOpacity={0.85}
                transform={`rotate(-90 14 ${top + plotH / 2})`}
              >
                {yLabel}
              </text>
            ) : null}
          </g>

          <g clipPath={`url(#${clipId})`}>
            {mode === 'line'
              ? samples.series.map((s, i) => (
                  <path
                    key={s.label + i}
                    d={seriesPath(samples.xs, s.ys, sx, sy, ySpan)}
                    fill="none"
                    stroke={PLOT_COLORS[i % PLOT_COLORS.length]}
                    strokeWidth={1.5}
                  />
                ))
              : mode === 'scatter'
                ? samples.series.map((s, i) => (
                    <g key={s.label + i} data-series-mode="scatter" fill={PLOT_COLORS[i % PLOT_COLORS.length]}>
                      {samples.xs.map((xv, j) => {
                        const yv = s.ys[j]!;
                        if (!Number.isFinite(xv) || !Number.isFinite(yv)) return null;
                        return <circle key={j} cx={sx(xv)} cy={sy(yv)} r={scatterRadius} fillOpacity={0.85} />;
                      })}
                    </g>
                  ))
                : samples.series.map((s, i) => {
                    const groupOffset = (i - (samples.series.length - 1) / 2) * barW;
                    return (
                      <g key={s.label + i} data-series-mode="bar" fill={PLOT_COLORS[i % PLOT_COLORS.length]}>
                        {samples.xs.map((xv, j) => {
                          const yv = s.ys[j]!;
                          if (!Number.isFinite(xv) || !Number.isFinite(yv)) return null;
                          const py = sy(yv);
                          const rectY = Math.min(py, barBaseline);
                          const rectH = Math.max(1, Math.abs(barBaseline - py));
                          return <rect key={j} x={sx(xv) + groupOffset - barW / 2} y={rectY} width={barW} height={rectH} fillOpacity={0.85} />;
                        })}
                      </g>
                    );
                  })}

            {fitResult?.ok && fit ? (
              <path
                data-testid="plot-fit-curve"
                d={fitPath}
                fill="none"
                stroke={PLOT_COLORS[fit.seriesIndex % PLOT_COLORS.length]}
                strokeWidth={1.5}
                strokeDasharray="6 4"
                strokeOpacity={0.95}
              />
            ) : null}

            {hover ? (
              <g pointerEvents="none" data-testid="plot-crosshair">
                <line x1={hover.px} x2={hover.px} y1={top} y2={H - bottom} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="3 3" />
                <line x1={left} x2={W - RIGHT} y1={hover.py} y2={hover.py} stroke="currentColor" strokeOpacity={0.2} strokeDasharray="3 3" />
                <circle cx={hover.px} cy={hover.py} r={4} fill={hover.color} stroke="white" strokeWidth={1.25} />
              </g>
            ) : null}

            {drag ? (
              <rect
                data-testid="plot-zoom-box"
                x={Math.min(drag.x0, drag.x1)}
                y={Math.min(drag.y0, drag.y1)}
                width={Math.abs(drag.x1 - drag.x0)}
                height={Math.abs(drag.y1 - drag.y0)}
                fill="#06b6d4"
                fillOpacity={0.14}
                stroke="#06b6d4"
                strokeOpacity={0.7}
                strokeWidth={1}
              />
            ) : null}
          </g>
        </svg>

        {hover ? (
          <div
            role="tooltip"
            data-testid="plot-tooltip"
            className="pointer-events-none absolute z-10 rounded border border-border bg-background/95 px-2 py-1 font-mono text-[11px] shadow-sm"
            style={{ left: `${tooltipLeftPct}%`, top: `${tooltipTopPct}%` }}
          >
            <div className="flex items-center gap-1.5 font-sans font-medium">
              <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: hover.color }} />
              <span>{hover.label}</span>
            </div>
            <div>
              x = {formatCoord(hover.x)}, y = {formatCoord(hover.y)}
            </div>
          </div>
        ) : null}
      </div>

      <figcaption className="flex flex-wrap items-center justify-between gap-2 px-2 text-xs">
        <span className="flex flex-wrap gap-3">
          {samples.series.map((s, i) => (
            <span key={s.label + i} className="inline-flex items-center gap-1">
              <span aria-hidden className="inline-block h-2 w-3 rounded-sm" style={{ background: PLOT_COLORS[i % PLOT_COLORS.length] }} />
              {s.label}
            </span>
          ))}
        </span>
        {fitResult ? (
          fitResult.ok ? (
            <span
              data-testid="plot-fit-badge"
              className="rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px]"
            >
              {fitResult.equation} · R² = {fitResult.rSquared.toFixed(4)}
            </span>
          ) : (
            <span role="status" data-testid="plot-fit-error" className="text-[11px] text-amber-500">
              {fitResult.message}
            </span>
          )
        ) : null}
      </figcaption>
    </figure>
  );
}
