import type { ReactNode } from 'react';

export type PresetGalleryItem<Id extends string = string> = {
  id: Id;
  title: string;
  blurb: string;
  badge: string;
  icon: ReactNode;
};

export type PresetGalleryProps<Id extends string = string> = {
  items: readonly PresetGalleryItem<Id>[];
  selectedId?: Id;
  onSelect(id: Id): void;
  ariaLabel?: string;
};

/**
 * Compact visual preset cards (mini SVG schematic, title, 1-line blurb, count badge) for
 * N-body systems, Life patterns, and Boids / Predator–Prey archetypes (Phase 158 Theme H).
 */
export function PresetGallery<Id extends string = string>({
  items,
  selectedId,
  onSelect,
  ariaLabel = 'Presets',
}: PresetGalleryProps<Id>) {
  return (
    <div role="list" aria-label={ariaLabel} className="grid grid-cols-1 gap-1.5">
      {items.map((item) => {
        const active = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            role="listitem"
            aria-pressed={active}
            onClick={() => onSelect(item.id)}
            className={`group flex items-start gap-2 rounded-md border p-2 text-left transition-colors ${
              active
                ? 'border-primary bg-primary/10 text-foreground'
                : 'border-border/70 bg-background/50 hover:border-border hover:bg-muted/50'
            }`}
          >
            <div className="flex size-9 shrink-0 items-center justify-center rounded border border-border/60 bg-slate-950/70 text-sky-300">
              {item.icon}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-xs font-medium text-foreground">{item.title}</span>
                <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[9px] tabular-nums text-muted-foreground">
                  {item.badge}
                </span>
              </div>
              <p className="mt-0.5 line-clamp-1 text-[10px] text-muted-foreground">{item.blurb}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

/** Mini SVG schematics for N-body presets. */
export function NBodyIcon({ variant }: { variant: 'sun-earth-moon' | 'inner-solar' | 'figure-eight' | 'binary-star' }) {
  if (variant === 'inner-solar') {
    return (
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
        <circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeOpacity={0.25} strokeWidth={0.8} />
        <circle cx="16" cy="16" r="9.5" fill="none" stroke="currentColor" strokeOpacity={0.3} strokeWidth={0.8} />
        <circle cx="16" cy="16" r="6" fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.8} />
        <circle cx="16" cy="16" r="2.6" fill="#fbbf24" />
        <circle cx="22" cy="16" r="1.1" fill="#fcd34d" />
        <circle cx="16" cy="6.5" r="1.3" fill="#38bdf8" />
        <circle cx="5" cy="23" r="1.1" fill="#f87171" />
      </svg>
    );
  }
  if (variant === 'figure-eight') {
    return (
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
        <path
          d="M5 16 C5 9, 13 9, 16 16 C19 23, 27 23, 27 16 C27 9, 19 9, 16 16 C13 23, 5 23, 5 16 Z"
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.4}
          strokeWidth={1}
        />
        <circle cx="8" cy="11.5" r="2" fill="#f87171" />
        <circle cx="24" cy="20.5" r="2" fill="#60a5fa" />
        <circle cx="16" cy="16" r="2" fill="#4ade80" />
      </svg>
    );
  }
  if (variant === 'binary-star') {
    return (
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
        <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeOpacity={0.25} strokeWidth={0.8} />
        <circle cx="16" cy="16" r="5" fill="none" stroke="currentColor" strokeOpacity={0.4} strokeWidth={0.8} />
        <circle cx="11.5" cy="16" r="2.6" fill="#fbbf24" />
        <circle cx="20.5" cy="16" r="2.4" fill="#fb923c" />
        <circle cx="16" cy="4" r="1.4" fill="#38bdf8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
      <circle cx="16" cy="16" r="10.5" fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.8} />
      <circle cx="16" cy="16" r="3.4" fill="#fbbf24" />
      <circle cx="26.5" cy="16" r="1.7" fill="#38bdf8" />
      <circle cx="29" cy="12" r="0.9" fill="#d4d4d8" />
    </svg>
  );
}

/** Mini SVG schematic for an agent archetype card. */
export function AgentIcon({ kind }: { kind: 'flock' | 'swarm' | 'murmur' | 'ecosystem' | 'boom' | 'surge' }) {
  if (kind === 'ecosystem' || kind === 'boom' || kind === 'surge') {
    const prey = kind === 'surge' ? 5 : kind === 'boom' ? 2 : 4;
    const preds = kind === 'boom' ? 4 : kind === 'surge' ? 1 : 2;
    return (
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
        {Array.from({ length: prey }).map((_, i) => (
          <circle key={`p${i}`} cx={7 + (i % 3) * 6} cy={10 + Math.floor(i / 3) * 10} r="2" fill="#22c55e" />
        ))}
        {Array.from({ length: preds }).map((_, i) => (
          <polygon
            key={`r${i}`}
            points={`${22 + (i % 2) * 5},${8 + Math.floor(i / 2) * 10} ${25 + (i % 2) * 5},${13 + Math.floor(i / 2) * 10} ${19 + (i % 2) * 5},${13 + Math.floor(i / 2) * 10}`}
            fill="#ef4444"
          />
        ))}
      </svg>
    );
  }
  const stroke = kind === 'murmur' ? '#a78bfa' : kind === 'swarm' ? '#38bdf8' : '#818cf8';
  return (
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
      <polygon points="9,8 15,12 9,14" fill={stroke} />
      <polygon points="18,11 25,14 18,16" fill={stroke} opacity={0.9} />
      <polygon points="11,19 18,22 11,24" fill={stroke} opacity={0.85} />
      <polygon points="21,20 27,22 21,25" fill={stroke} opacity={0.7} />
    </svg>
  );
}

/** Mini SVG schematic for a Life RLE pattern rendered from its parsed cells. */
export function PatternIcon({ cells, width, height }: { cells: readonly [number, number][]; width: number; height: number }) {
  const maxDim = Math.max(1, width, height);
  const scale = 24 / maxDim;
  const ox = (32 - width * scale) / 2;
  const oy = (32 - height * scale) / 2;
  const s = Math.max(0.8, scale * 0.9);
  return (
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
      {cells.slice(0, 80).map(([x, y], i) => (
        <rect key={i} x={ox + x * scale} y={oy + y * scale} width={s} height={s} rx={0.2} fill="#38bdf8" />
      ))}
    </svg>
  );
}
