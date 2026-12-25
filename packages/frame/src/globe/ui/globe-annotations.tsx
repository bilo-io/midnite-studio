/**
 * Projected front-hemisphere annotation callout pills overlaid cleanly over
 * the Hologram Globe canvas.
 */

import { LuPin } from 'react-icons/lu';
import type { GlobeAnnotationTone, Iso2Code } from '@midnite/studio-shared';

import type { ProjectedAnnotation } from '../core/annotation-layout';

export type GlobeAnnotationsProps = {
  items: readonly ProjectedAnnotation[];
  onSelectCountry: (iso2: Iso2Code) => void;
};

const TONE_CLASS: Record<GlobeAnnotationTone, string> = {
  info: 'border-sky-400/50 bg-background/80 text-foreground',
  warn: 'border-amber-400/60 bg-amber-500/15 text-amber-200 dark:text-amber-200 text-amber-900',
  danger: 'border-rose-500/70 bg-rose-500/15 text-rose-950 dark:text-rose-100',
  accent: 'border-cyan-400/60 bg-cyan-500/15 text-cyan-950 dark:text-cyan-100',
  user: 'border-primary/70 bg-primary/15 text-foreground',
};

const DOT_CLASS: Record<GlobeAnnotationTone, string> = {
  info: 'bg-sky-400',
  warn: 'bg-amber-400',
  danger: 'bg-rose-500',
  accent: 'bg-cyan-400',
  user: 'bg-primary',
};

export function GlobeAnnotations({ items, onSelectCountry }: GlobeAnnotationsProps) {
  if (items.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-label="Globe annotations"
    >
      {items.map(({ annotation, x, y, opacity, isFocus }) => {
        const tone: GlobeAnnotationTone = annotation.tone ?? 'info';
        return (
          <div
            key={annotation.id}
            style={{
              transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)`,
              opacity,
            }}
            className="absolute left-0 top-0 -translate-x-1/2 -translate-y-full will-change-transform"
          >
            <button
              type="button"
              data-globe-interactive
              data-testid={`globe-annotation-${annotation.countryIso2}`}
              onClick={(event) => {
                event.stopPropagation();
                onSelectCountry(annotation.countryIso2);
              }}
              title={annotation.detail ? `${annotation.label}: ${annotation.detail}` : annotation.label}
              className={`pointer-events-auto flex items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none shadow-sm backdrop-blur-sm transition-colors duration-150 hover:brightness-110 ${TONE_CLASS[tone]} ${isFocus ? 'ring-1 ring-primary' : ''}`}
            >
              {tone === 'user' ? (
                <LuPin aria-hidden className="h-2.5 w-2.5 shrink-0 text-primary" />
              ) : (
                <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASS[tone]}`} />
              )}
              <span className="max-w-[110px] truncate">{annotation.label}</span>
              {annotation.badge ? (
                <span className="rounded bg-background/60 px-1 py-px font-mono text-[9px] text-muted-foreground">
                  {annotation.badge}
                </span>
              ) : null}
            </button>
            <div className="mx-auto h-2 w-px bg-border/80" aria-hidden />
            <div
              aria-hidden
              className={`mx-auto h-1.5 w-1.5 -translate-y-0.5 rounded-full ${DOT_CLASS[tone]} shadow-sm`}
            />
          </div>
        );
      })}
    </div>
  );
}
