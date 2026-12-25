/**
 * Portaled, viewport-clamped hover tooltip for countries on the Hologram Globe.
 * Uses `z-tooltip` (never `z-50`) so it clears TitleBar and DragRegion cleanly.
 */

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LuPin } from 'react-icons/lu';
import type { GlobeAnnotation } from '@midnite/studio-shared';

import {
  BLOC_LABELS,
  CONTINENT_LABELS,
  HEMISPHERE_LABELS,
  type CountryMeta,
} from '../core/country-catalog';

export type GlobeTooltipProps = {
  country: CountryMeta;
  clientX: number;
  clientY: number;
  annotations?: readonly GlobeAnnotation[];
  extra?: ReactNode;
};

const TOOLTIP_WIDTH = 248;
const TOOLTIP_EST_HEIGHT = 180;
const EDGE_GUTTER = 8;
const CURSOR_OFFSET = 14;

export function GlobeTooltip({
  country,
  clientX,
  clientY,
  annotations,
  extra,
}: GlobeTooltipProps) {
  if (typeof document === 'undefined') return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  let left = clientX + CURSOR_OFFSET;
  if (left + TOOLTIP_WIDTH + EDGE_GUTTER > vw) {
    left = Math.max(EDGE_GUTTER, clientX - TOOLTIP_WIDTH - CURSOR_OFFSET);
  }
  let top = clientY + CURSOR_OFFSET;
  if (top + TOOLTIP_EST_HEIGHT + EDGE_GUTTER > vh) {
    top = Math.max(EDGE_GUTTER, clientY - TOOLTIP_EST_HEIGHT - CURSOR_OFFSET);
  }

  const countryAnnotations = (annotations ?? [])
    .filter((a) => a.countryIso2 === country.iso2)
    .slice(0, 2);

  const visibleBlocs = country.blocs.slice(0, 5);
  const extraBlocCount = country.blocs.length - visibleBlocs.length;
  const hemiLabel = country.hemispheres.map((h) => HEMISPHERE_LABELS[h][0]).join(' · ');

  return createPortal(
    <div
      role="tooltip"
      data-testid="globe-tooltip"
      style={{ left, top, width: TOOLTIP_WIDTH }}
      className="pointer-events-none fixed z-tooltip rounded-lg border border-border bg-popover/95 p-2.5 text-popover-foreground shadow-xl backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold leading-tight text-foreground">
            {country.name}
          </div>
          <div className="mt-0.5 text-[10px] text-muted-foreground">
            {CONTINENT_LABELS[country.continent]} · {hemiLabel}
            {country.isDisputed ? ' · Disputed' : ''}
          </div>
        </div>
        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
          {country.iso2}
        </span>
      </div>

      {visibleBlocs.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {visibleBlocs.map((bloc) => (
            <span
              key={bloc}
              className="rounded border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[9px] font-medium text-foreground/90"
            >
              {BLOC_LABELS[bloc]}
            </span>
          ))}
          {extraBlocCount > 0 ? (
            <span className="rounded bg-muted/40 px-1 py-0.5 text-[9px] text-muted-foreground">
              +{extraBlocCount}
            </span>
          ) : null}
        </div>
      ) : null}

      {extra ? <div className="mt-2 border-t border-border/60 pt-1.5">{extra}</div> : null}

      {countryAnnotations.length > 0 ? (
        <div className="mt-1.5 space-y-1 border-t border-border/60 pt-1.5">
          {countryAnnotations.map((note) => (
            <div key={note.id} className="flex items-start gap-1 text-[10px] text-muted-foreground">
              <LuPin aria-hidden className="mt-0.5 h-2.5 w-2.5 shrink-0 text-primary" />
              <span className="line-clamp-2 leading-snug">
                <strong className="font-medium text-foreground">{note.label}</strong>
                {note.detail ? ` — ${note.detail}` : ''}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
