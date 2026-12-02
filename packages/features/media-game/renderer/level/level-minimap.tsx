import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

import { mapPixelSize, terrainExtent } from '@midnite/studio-shared';

import { objectToMapPoint, type EditLevel } from './level-edit-model';
import { MINIMAP_BOX, MINIMAP_DEBOUNCE_MS, mapToMinimap, minimapLayout, minimapToMap, viewportMapRect } from './level-minimap-model';
import { planBounds, terrainRect, type TerrainArea } from './level-plan';
import type { View } from './level-view';

/** A value that follows `value` only once it has stopped changing for `ms` (Theme E: the minimap redraws debounced). */
export function useDebounced<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setShown(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return shown;
}

/**
 * A corner minimap of the plan (Phase 145 Theme E), for 2D and 3D levels alike: the level's bounds, its terrain and
 * objects, and the rectangle the canvas shows. Click or drag to centre the canvas on that point. It draws after the
 * level and view settle ({@link MINIMAP_DEBOUNCE_MS}), so a wheel zoom redraws it once.
 */
export function LevelMinimap({
  level,
  terrain,
  isPlan,
  view,
  size,
  footprint,
  onCentre,
}: {
  level: EditLevel;
  terrain: TerrainArea | null;
  /** A 3D level's plan: map pixels are object coordinates, and the bounds take every object and the terrain. */
  isPlan: boolean;
  view?: View | undefined;
  size?: { width: number; height: number } | undefined;
  /** The 3D camera's view on the ground (plan points, in order round it): drawn instead of the viewport rectangle. */
  footprint?: ReadonlyArray<{ x: number; y: number }> | undefined;
  onCentre: (at: { x: number; y: number }) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dragging = useRef(false);
  // Memoised: a fresh object each render would never settle, and the debounce would loop.
  const live = useMemo(() => ({ level, terrain, view, size, footprint }), [level, terrain, view, size, footprint]);
  const settled = useDebounced(live, MINIMAP_DEBOUNCE_MS);
  const layout = useMemo(() => {
    const b = isPlan ? planBounds(level, terrain) : { minX: 0, minY: 0, maxX: mapPixelSize(level).width, maxY: mapPixelSize(level).height };
    return minimapLayout(b);
  }, [level, terrain, isPlan]);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const s = settled;
    const toMini = (p: { x: number; y: number }) => mapToMinimap(layout, p);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, MINIMAP_BOX.width, MINIMAP_BOX.height);
    const a = toMini({ x: 0, y: 0 });
    const full = isPlan ? { x: 0, y: 0, width: s.level.width * s.level.tilewidth, height: s.level.height * s.level.tileheight } : { x: 0, y: 0, ...mapPixelSize(s.level) };
    const b = toMini({ x: full.x + full.width, y: full.y + full.height });
    ctx.fillStyle = 'rgba(128,128,128,0.18)';
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    if (isPlan && s.terrain) {
      const r = terrainRect(s.level, terrainExtent(s.terrain));
      const t0 = toMini({ x: r.x, y: r.y }), t1 = toMini({ x: r.x + r.width, y: r.y + r.height });
      ctx.fillStyle = 'rgba(34,197,94,0.2)';
      ctx.fillRect(t0.x, t0.y, t1.x - t0.x, t1.y - t0.y);
    }
    ctx.fillStyle = '#e5e7eb';
    for (const layer of s.level.layers) {
      if (layer.type !== 'objectgroup' || layer.visible === false) continue;
      for (const o of layer.objects ?? []) {
        const p = toMini(isPlan ? { x: o.x, y: o.y } : objectToMapPoint(s.level, o.x, o.y));
        ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
      }
    }
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 1.5;
    if (s.footprint && s.footprint.length >= 3) {
      // The 3D camera's view on the ground: a quadrilateral, outlined and tinted.
      ctx.beginPath();
      s.footprint.forEach((p, i) => {
        const m = toMini(p);
        if (i === 0) ctx.moveTo(m.x, m.y);
        else ctx.lineTo(m.x, m.y);
      });
      ctx.closePath();
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = '#6366f1';
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
    } else if (s.view && s.size) {
      const v = viewportMapRect(s.view, s.size);
      const v0 = toMini({ x: v.x, y: v.y }), v1 = toMini({ x: v.x + v.width, y: v.y + v.height });
      ctx.strokeRect(v0.x, v0.y, v1.x - v0.x, v1.y - v0.y);
    }
  }, [settled, layout, isPlan]);

  const centre = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onCentre(minimapToMap(layout, e.clientX - rect.left, e.clientY - rect.top));
  };
  return (
    <canvas
      ref={canvas}
      width={MINIMAP_BOX.width}
      height={MINIMAP_BOX.height}
      data-testid="level-minimap"
      aria-label="Minimap. Click or drag to move the view."
      className="absolute right-2 top-2 cursor-pointer touch-none rounded border border-border bg-background/80"
      style={{ width: MINIMAP_BOX.width, height: MINIMAP_BOX.height }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        dragging.current = true;
        centre(e);
      }}
      onPointerMove={(e) => {
        if (dragging.current) centre(e);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
    />
  );
}
