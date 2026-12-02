import type { PlanBounds } from './level-plan';
import type { View } from './level-view';

/**
 * The corner minimap's geometry (Phase 145 Theme E): pure maths between map pixels and minimap pixels, no React. The
 * whole level (`bounds`) is fitted into the minimap `box`, centred; the viewport rectangle is what the canvas shows.
 */
export const MINIMAP_BOX = { width: 168, height: 112 } as const;
/** The redraw waits this long after the last change, so a wheel zoom or a drag draws once, not per event. */
export const MINIMAP_DEBOUNCE_MS = 120;
const PAD = 4;

export type MinimapLayout = { scale: number; offsetX: number; offsetY: number; bounds: PlanBounds };
export type MapRect = { x: number; y: number; width: number; height: number };

/** `mini = (map - bounds.min) × scale + offset`; the bounds fit the box with a little padding, centred. */
export function minimapLayout(bounds: PlanBounds, box: { width: number; height: number } = MINIMAP_BOX): MinimapLayout {
  const w = Math.max(1, bounds.maxX - bounds.minX), h = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min((box.width - 2 * PAD) / w, (box.height - 2 * PAD) / h);
  return { scale, offsetX: (box.width - w * scale) / 2, offsetY: (box.height - h * scale) / 2, bounds };
}

export const mapToMinimap = (l: MinimapLayout, p: { x: number; y: number }): { x: number; y: number } => ({
  x: (p.x - l.bounds.minX) * l.scale + l.offsetX,
  y: (p.y - l.bounds.minY) * l.scale + l.offsetY,
});

/** A minimap point as a map point, kept inside the level's bounds so a click in the margin lands on the nearest edge. */
export function minimapToMap(l: MinimapLayout, mx: number, my: number): { x: number; y: number } {
  const x = (mx - l.offsetX) / l.scale + l.bounds.minX, y = (my - l.offsetY) / l.scale + l.bounds.minY;
  return { x: Math.min(l.bounds.maxX, Math.max(l.bounds.minX, x)), y: Math.min(l.bounds.maxY, Math.max(l.bounds.minY, y)) };
}

/** What the canvas shows, in map pixels. */
export function viewportMapRect(view: View, size: { width: number; height: number }): MapRect {
  return { x: -view.x / view.zoom, y: -view.y / view.zoom, width: size.width / view.zoom, height: size.height / view.zoom };
}

/** The view, panned (zoom kept) so the map point `at` is the centre of the canvas. */
export const viewCentredOn = (view: View, size: { width: number; height: number }, at: { x: number; y: number }): View => ({
  zoom: view.zoom,
  x: size.width / 2 - at.x * view.zoom,
  y: size.height / 2 - at.y * view.zoom,
});
