// Phase 144 Theme D: the maths of the light range handle. Pure; the scene turns a pointer ray into a new `range`.

/** Range handles snap to half a metre, and a light never reaches less than that. */
export const RANGE_STEP = 0.5;

/** Where a light sits: its footprint centre, lifted by the marker's height (as the scene's pooled light is). */
export const lightCentre = (position: readonly [number, number, number], sizeY: number): [number, number, number] => [position[0], position[1] + sizeY, position[2]];

/**
 * The range a pointer ray asks for: the horizontal distance from the light to where the ray meets the plane through
 * the light, snapped. `null` when the ray runs parallel to that plane or points away from it.
 */
export function rangeFromRay(origin: readonly [number, number, number], dir: readonly [number, number, number], centre: readonly [number, number, number]): number | null {
  if (Math.abs(dir[1]) < 1e-6) return null;
  const t = (centre[1] - origin[1]) / dir[1];
  if (t <= 0) return null;
  const dx = origin[0] + dir[0] * t - centre[0], dz = origin[2] + dir[2] * t - centre[2];
  return Math.max(RANGE_STEP, Math.round(Math.hypot(dx, dz) / RANGE_STEP) * RANGE_STEP);
}

/** The lights drawn: every `light` item, at most `cap`, the selected ones first. */
export function lightIndices(items: ReadonlyArray<{ type: string }>, selected: readonly number[], cap = 48): number[] {
  const out = selected.filter((i) => items[i]?.type === 'light');
  for (let i = 0; i < items.length && out.length < cap; i++) if (items[i]!.type === 'light' && !out.includes(i)) out.push(i);
  return out.slice(0, cap);
}
