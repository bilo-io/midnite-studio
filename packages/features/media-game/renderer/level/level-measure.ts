import type { EditLevel, PlanPoint } from './level-edit-model';
import { levelMetresPerTile } from './level-plan';

/**
 * The Measure tool's maths (Phase 145 Theme F), pure. Points are in object coordinates, which for a plan or an
 * orthogonal map are map pixels. An isometric map measures objects in tile-height units, so a tile is `tileheight`.
 */
export type Measurement = { dx: number; dy: number; pixels: number; tiles: number; metres: number; /** Degrees clockwise from east (screen y points down), in [0, 360). */ angle: number };

type LevelScale = Pick<EditLevel, 'properties' | 'tilewidth' | 'tileheight' | 'orientation'>;

export function measure(level: LevelScale, a: PlanPoint, b: PlanPoint): Measurement {
  const dx = b.x - a.x, dy = b.y - a.y;
  const mpt = levelMetresPerTile(level);
  const iso = level.orientation === 'isometric';
  const tw = iso ? level.tileheight : level.tilewidth, th = level.tileheight;
  const tiles = Math.hypot(dx / tw, dy / th);
  const metres = Math.hypot((dx / tw) * mpt, (dy / th) * mpt);
  const degrees = (Math.atan2(dy, dx) * 180) / Math.PI;
  return { dx, dy, pixels: Math.hypot(dx, dy), tiles, metres, angle: ((degrees % 360) + 360) % 360 };
}

/** `to`, swung about `from` to the nearest multiple of `stepDeg` (Shift), keeping the length. */
export function snapAngle(from: PlanPoint, to: PlanPoint, stepDeg = 45): PlanPoint {
  const dx = to.x - from.x, dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return to;
  const rad = (Math.round(Math.atan2(dy, dx) / ((stepDeg * Math.PI) / 180)) * stepDeg * Math.PI) / 180;
  return { x: from.x + Math.cos(rad) * length, y: from.y + Math.sin(rad) * length };
}

const trim = (n: number, digits: number): string => String(Number(n.toFixed(digits)));

/** `4.5 m · 2.25 tiles · 72 px · 45°`. */
export function measureLabel(m: Measurement): string {
  return `${trim(m.metres, 2)} m · ${trim(m.tiles, 2)} tiles · ${Math.round(m.pixels)} px · ${Math.round(m.angle)}°`;
}

/** In 3D the distance is the straight one with the rise included, the horizontal one in brackets: `5 m (4 m flat) · 2 tiles · 45°`. */
export function measureLabel3d(m: Measurement, rise: number): string {
  const straight = Math.hypot(m.metres, rise);
  return `${trim(straight, 2)} m (${trim(m.metres, 2)} m flat) · ${trim(m.tiles, 2)} tiles · ${Math.round(m.angle)}°`;
}
