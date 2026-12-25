import { useState, type ReactNode } from 'react';
import { LuActivity, LuChevronDown, LuChevronUp } from 'react-icons/lu';

import type { SimKind } from '../engine/types';

export type TelemetryHudProps = {
  kind: SimKind;
  stats: Record<string, number>;
  fps?: number;
  tickRate?: number;
  /** Optional storage key to remember HUD open/collapsed state. */
  storageKey?: string;
  defaultOpen?: boolean;
  /** Optional embedded chart (e.g. multi-series Sparkline). */
  chart?: ReactNode;
  className?: string;
};

const STORAGE_PREFIX = 'midnite:simulator:hud:';

function readStoredOpen(key: string | undefined, fallback: boolean): boolean {
  if (!key) return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage errors.
  }
  return fallback;
}

function writeStoredOpen(key: string | undefined, open: boolean): void {
  if (!key) return;
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, String(open));
  } catch {
    // Ignore storage errors.
  }
}

/** Four significant figures, or an em-dash while missing / non-finite. */
export const formatSig4 = (v: number | undefined): string =>
  v === undefined || !Number.isFinite(v) ? '—' : v === 0 ? '0' : v.toPrecision(4);

/** Formats fractional energy drift (`|E - E0| / |E0|`) as a percentage string. */
export function formatDriftPercent(drift: number | undefined): string {
  if (drift === undefined || !Number.isFinite(drift)) return '—';
  const pct = drift * 100;
  if (pct === 0) return '0.00%';
  if (pct < 0.001) return '<0.001%';
  if (pct < 1) return `${pct.toFixed(3)}%`;
  return `${pct.toFixed(2)}%`;
}

function driftBadgeClass(drift: number | undefined): string {
  if (drift === undefined || !Number.isFinite(drift)) return 'bg-muted/70 text-muted-foreground';
  const pct = drift * 100;
  if (pct < 0.05) return 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
  if (pct < 1) return 'bg-amber-500/20 text-amber-300 border border-amber-500/40';
  return 'bg-rose-500/20 text-rose-300 border border-rose-500/40';
}

function MetricRow({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span data-testid={testId} className="font-mono tabular-nums text-foreground">
        {value}
      </span>
    </div>
  );
}

/**
 * Translucent corner telemetry HUD (Phase 158 Theme H): shows FPS, tick rate, and mode-specific
 * live conservation / population / alignment metrics with a collapsible toggle.
 */
export function TelemetryHud({
  kind,
  stats,
  fps,
  tickRate,
  storageKey,
  defaultOpen = true,
  chart,
  className,
}: TelemetryHudProps) {
  const [open, setOpen] = useState<boolean>(() => readStoredOpen(storageKey, defaultOpen));

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      writeStoredOpen(storageKey, next);
      return next;
    });
  };

  return (
    <div
      data-testid="telemetry-hud"
      className={`pointer-events-auto rounded-lg border border-white/15 bg-slate-950/70 text-[11px] text-slate-100 shadow-lg backdrop-blur-md ${
        open ? 'w-60' : 'w-auto'
      } ${className ?? ''}`}
    >
      <button
        type="button"
        aria-label={open ? 'Hide telemetry HUD' : 'Show telemetry HUD'}
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-300 transition-colors hover:text-white"
      >
        <LuActivity className="size-3.5 text-sky-400" />
        <span>Telemetry</span>
        <span className="ml-auto flex items-center gap-1.5 font-mono font-normal tabular-nums text-slate-400">
          {fps !== undefined && Number.isFinite(fps) && <span>{Math.round(fps)} FPS</span>}
          {open ? <LuChevronUp className="size-3.5" /> : <LuChevronDown className="size-3.5" />}
        </span>
      </button>

      {open && (
        <div className="flex flex-col gap-1.5 border-t border-white/10 px-2.5 py-2">
          {(fps !== undefined || tickRate !== undefined) && (
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-1 font-mono text-[10px] tabular-nums text-slate-400">
              <span>{fps !== undefined && Number.isFinite(fps) ? `${Math.round(fps)} fps` : '— fps'}</span>
              <span>{tickRate !== undefined && Number.isFinite(tickRate) ? `${Math.round(tickRate)} tick/s` : '— tick/s'}</span>
            </div>
          )}

          {kind === 'nbody' && (
            <>
              <MetricRow label="Kinetic" value={formatSig4(stats.kinetic)} testId="hud-kinetic" />
              <MetricRow label="Potential" value={formatSig4(stats.potential)} testId="hud-potential" />
              <MetricRow label="Total E" value={formatSig4(stats.energy)} testId="hud-energy" />
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-muted-foreground">Drift</span>
                <span
                  data-testid="hud-energy-drift"
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${driftBadgeClass(stats.energyDrift)}`}
                >
                  {formatDriftPercent(stats.energyDrift)}
                </span>
              </div>
            </>
          )}

          {kind === 'predprey' && (
            <>
              <MetricRow label="Prey" value={String(Math.round(stats.prey ?? 0))} testId="hud-prey" />
              <MetricRow label="Predators" value={String(Math.round(stats.predators ?? 0))} testId="hud-predators" />
              <MetricRow
                label="Ratio"
                value={
                  (stats.predators ?? 0) > 0
                    ? `${((stats.prey ?? 0) / stats.predators!).toFixed(1)} : 1`
                    : '—'
                }
                testId="hud-ratio"
              />
            </>
          )}

          {kind === 'boids' && (
            <>
              <MetricRow label="Count" value={String(Math.round(stats.count ?? 0))} testId="hud-count" />
              <MetricRow
                label="Avg speed"
                value={stats.meanSpeed !== undefined ? stats.meanSpeed.toFixed(2) : '—'}
                testId="hud-mean-speed"
              />
              <MetricRow
                label="Alignment"
                value={stats.polarisation !== undefined ? `${(stats.polarisation * 100).toFixed(1)}%` : '—'}
                testId="hud-alignment"
              />
            </>
          )}

          {(kind === 'life' || kind === 'elementary') && (
            <>
              <MetricRow label="Alive" value={String(Math.round(stats.population ?? 0))} testId="hud-alive" />
              <MetricRow
                label="Density"
                value={stats.density !== undefined ? `${stats.density.toFixed(1)}%` : '—'}
                testId="hud-density"
              />
              <MetricRow
                label="Δ/tick"
                value={`+${Math.round(stats.births ?? 0)} / -${Math.round(stats.deaths ?? 0)}`}
                testId="hud-delta"
              />
            </>
          )}

          {chart && <div className="mt-1 border-t border-white/10 pt-1.5">{chart}</div>}
        </div>
      )}
    </div>
  );
}
