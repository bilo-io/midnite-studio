import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  LuCamera,
  LuCheck,
  LuCopy,
  LuDices,
  LuPause,
  LuPlay,
  LuRotateCcw,
  LuStepForward,
} from 'react-icons/lu';

import { useFrameChrome } from '@midnite/studio-frame';

import { SPEEDS, type TicksPerFrame } from '../engine/types';

export type TransportProps = {
  playing: boolean;
  onPlay(): void;
  onPause(): void;
  onStep(): void;
  onReset(): void;
  speed: TicksPerFrame;
  onSpeed(speed: TicksPerFrame): void;
  seed: number;
  /** Called with the new seed on Enter in the field, or from the dice button. */
  onSeed(seed: number): void;
  tick: number;
  stats: Record<string, number>;
  /** Optional custom snapshot handler; falls back to capturing the nearest active canvas as PNG. */
  onSnapshot?(): void;
  /** Optional filename prefix for the exported PNG snapshot. */
  snapshotName?: string;
};

const speedLabel = (s: TicksPerFrame) => `${s}×`;

/** A fresh 32-bit seed for the dice button. Not a sim draw, so `Math.random` is fine here. */
export const freshSeed = () => Math.floor(Math.random() * 0x100000000);

/** Captures a canvas element as a PNG download using `toDataURL`. Returns true on success. */
export function exportCanvasPng(canvas: HTMLCanvasElement | null, filename = 'simulator-snapshot.png'): boolean {
  if (!canvas || typeof canvas.toDataURL !== 'function') return false;
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  link.click();
  return true;
}

/**
 * Cohesive Studio-aligned transport bar (Phase 158 Theme H): grouped Play/Pause/Step/Reset cluster,
 * segmented speed selector (`0.25×`–`8×`), compact seed chip with randomizer & copy button,
 * `tabular-nums` tick counter, and Snapshot PNG export.
 */
export function Transport(p: TransportProps) {
  const { IconButton } = useFrameChrome();
  const [draft, setDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
    },
    [],
  );

  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.trim());
    setDraft(null);
    if (draft.trim() !== '' && Number.isInteger(n) && n >= 0 && n < 0x100000000) p.onSeed(n);
  };

  const copySeed = () => {
    const text = String(p.seed);
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(true);
    if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1200);
  };

  const handleSnapshot = () => {
    if (p.onSnapshot) {
      p.onSnapshot();
      return;
    }
    const scope = barRef.current?.closest('section') ?? document;
    const canvas = scope.querySelector('canvas');
    const name = `${p.snapshotName ?? 'simulator'}-tick-${p.tick}.png`;
    exportCanvasPng(canvas, name);
  };

  const readout = Object.entries(p.stats)
    .filter(([k]) => k !== 'tick' && k !== 'droppedTicks')
    .map(([k, v]) => `${k} ${Math.round(v * 1000) / 1000}`);

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Simulation transport"
      className="flex flex-wrap items-center gap-2 border-b border-border bg-card/70 px-3 py-1.5 text-xs backdrop-blur-sm"
    >
      {/* Playback cluster */}
      <div
        role="group"
        aria-label="Playback controls"
        className="inline-flex items-center gap-0.5 rounded-md border border-border bg-background/80 p-0.5"
      >
        <IconButton
          icon={p.playing ? LuPause : LuPlay}
          label={p.playing ? 'Pause' : 'Play'}
          onClick={p.playing ? p.onPause : p.onPlay}
        />
        <IconButton icon={LuStepForward} label="Step" onClick={p.onStep} disabled={p.playing} />
        <IconButton icon={LuRotateCcw} label="Reset" onClick={p.onReset} />
      </div>

      {/* Segmented speed selector */}
      <div
        role="radiogroup"
        aria-label="Speed"
        className="inline-flex items-center rounded-md border border-border bg-background/80 p-0.5"
      >
        {SPEEDS.map((s) => {
          const active = p.speed === s;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => p.onSpeed(s)}
              className={`rounded px-1.5 py-0.5 font-medium tabular-nums transition-colors ${
                active
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
              }`}
            >
              {speedLabel(s)}
            </button>
          );
        })}
      </div>

      {/* Compact seed chip */}
      <div
        role="group"
        aria-label="Seed controls"
        className="inline-flex items-center gap-0.5 rounded-md border border-border bg-background/80 px-1.5 py-0.5"
      >
        <span className="select-none text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          Seed
        </span>
        <input
          aria-label="Seed"
          inputMode="numeric"
          className="w-24 bg-transparent px-1 py-0.5 text-xs tabular-nums text-foreground outline-none focus:ring-1 focus:ring-ring"
          value={draft ?? String(p.seed)}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            else if (e.key === 'Escape') setDraft(null);
          }}
          onBlur={() => setDraft(null)}
        />
        <IconButton icon={LuDices} label="New seed" onClick={() => p.onSeed(freshSeed())} />
        <IconButton
          icon={copied ? LuCheck : LuCopy}
          label={copied ? 'Seed copied' : 'Copy seed'}
          onClick={copySeed}
        />
      </div>

      {/* Snapshot PNG */}
      <IconButton icon={LuCamera} label="Snapshot PNG" onClick={handleSnapshot} />

      {/* Tick counter + inline stats */}
      <span className="ml-auto rounded border border-border/70 bg-background/60 px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
        {['tick ' + p.tick, ...readout].join(' · ')}
      </span>
    </div>
  );
}

/**
 * The sandbox canvas's focusable wrapper: **Space** toggles play and **.** steps once while paused. A
 * canvas-local handler rather than a `CommandId`, so it never competes with the app's chords.
 */
export function SimCanvasFrame(p: {
  playing: boolean;
  onPlay(): void;
  onPause(): void;
  onStep(): void;
  className?: string;
  children: ReactNode;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ') {
      e.preventDefault();
      if (p.playing) p.onPause();
      else p.onPlay();
    } else if (e.key === '.' && !p.playing) p.onStep();
  };
  return (
    <div
      tabIndex={0}
      role="application"
      aria-label="Simulation canvas"
      onKeyDown={onKeyDown}
      className={`relative outline-none focus-visible:ring-1 focus-visible:ring-ring ${p.className ?? ''}`}
    >
      {p.children}
    </div>
  );
}
