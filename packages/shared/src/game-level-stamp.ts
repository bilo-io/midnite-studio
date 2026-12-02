/**
 * Stamps (Phase 143 Theme D): a small block of gids taken from a tile layer or the palette, painted whole, and
 * transformed with Tiled's flip bits. A gid's top three bits are Tiled's flags: horizontal, vertical and the
 * anti-diagonal (a transpose applied first). `0` is transparent.
 */

export const GID_FLIP_H = 0x80000000;
export const GID_FLIP_V = 0x40000000;
export const GID_FLIP_D = 0x20000000;
const FLAGS = GID_FLIP_H | GID_FLIP_V | GID_FLIP_D;

export type Stamp = { width: number; height: number; cells: number[] };
export type StampOp = 'flipX' | 'flipY' | 'rotateCW';

// A flag set as the 2x2 matrix `diag(sx, sy) * T^d` (D transposes first, then H / V mirror the result), so an operation
// is a matrix product and each of the 8 combinations has exactly one matrix. y points down, as on screen.
type Mat = readonly [number, number, number, number];
const toMat = (gid: number): Mat => {
  const sx = gid & GID_FLIP_H ? -1 : 1, sy = gid & GID_FLIP_V ? -1 : 1;
  return gid & GID_FLIP_D ? [0, sx, sy, 0] : [sx, 0, 0, sy];
};
const mul = (a: Mat, b: Mat): Mat => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3]];
const OPS: Record<StampOp, Mat> = { flipX: [-1, 0, 0, 1], flipY: [1, 0, 0, -1], rotateCW: [0, -1, 1, 0] };
const FLAG_COMBOS = [0, GID_FLIP_H, GID_FLIP_V, GID_FLIP_H | GID_FLIP_V, GID_FLIP_D, GID_FLIP_D | GID_FLIP_H, GID_FLIP_D | GID_FLIP_V, FLAGS];

/** A gid with `op` applied to its flip bits, as seen on screen (Tiled: rotating an unflipped tile right gives H+D). `0` stays `0`. */
export function transformGid(gid: number, op: StampOp): number {
  const g = gid >>> 0;
  if ((g & ~FLAGS) === 0) return g;
  const m = mul(OPS[op], toMat(g));
  const flags = FLAG_COMBOS.find((f) => toMat(f).every((v, i) => v === m[i]))!;
  return ((g & ~FLAGS) | flags) >>> 0;
}

/** A stamp with `op` applied: cells move as well as flip, and a rotation swaps the width and height. Pure. */
export function transformStamp(stamp: Stamp, op: StampOp): Stamp {
  const { width: w, height: h, cells } = stamp;
  if (op === 'rotateCW') {
    const out = new Array<number>(w * h).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + (h - 1 - y)] = transformGid(cells[y * w + x] ?? 0, op);
    return { width: h, height: w, cells: out };
  }
  const out = new Array<number>(w * h).fill(0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = op === 'flipX' ? w - 1 - x : x, dy = op === 'flipY' ? h - 1 - y : y;
      out[dy * w + dx] = transformGid(cells[y * w + x] ?? 0, op);
    }
  }
  return { width: w, height: h, cells: out };
}

/** The canvas transform a flagged gid draws with: scale (-1 mirrors) and whether to transpose first. */
export function gidDrawFlags(gid: number): { flipH: boolean; flipV: boolean; flipD: boolean } {
  const g = gid >>> 0;
  return { flipH: (g & GID_FLIP_H) !== 0, flipV: (g & GID_FLIP_V) !== 0, flipD: (g & GID_FLIP_D) !== 0 };
}

/** A stamp of the cells in the rectangle `x0..x1`, `y0..y1` (inclusive, clipped) of a layer; `null` when it is empty or off the map. */
export function stampFromLayer(data: ArrayLike<number>, mapWidth: number, mapHeight: number, from: { x: number; y: number }, to: { x: number; y: number }): Stamp | null {
  const x0 = Math.max(0, Math.min(from.x, to.x)), x1 = Math.min(mapWidth - 1, Math.max(from.x, to.x));
  const y0 = Math.max(0, Math.min(from.y, to.y)), y1 = Math.min(mapHeight - 1, Math.max(from.y, to.y));
  if (x1 < x0 || y1 < y0) return null;
  const width = x1 - x0 + 1, height = y1 - y0 + 1;
  const cells: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push(data[y * mapWidth + x] ?? 0);
  return cells.some((c) => c !== 0) ? { width, height, cells } : null;
}
