import type { GameLevel } from './game-level';

/**
 * 2D reachability for the level validator (Phase 142 Theme F): can a player get from `spawn` to an `exit`?
 * The grid is read the way the kit's `collisionGrid` reads it (`kit/core/tiled-objects.js`): the tile layer named
 * `collision`, any non-zero gid is solid. Pure and zod-free; 3D reachability needs the nav-mesh and is out of scope.
 */

/** Largest grid (cells) the fill will walk; a bigger level reports "too large" instead. */
export const REACH_MAX_CELLS = 1_000_000;
/** Cells a platformer can jump up when the map does not say (`midnite.jumpTiles`). */
export const REACH_DEFAULT_JUMP_TILES = 3;

export type ReachMovement = 'platformer' | 'top-down';
export type ReachGrid = { width: number; height: number; solid: Uint8Array };
export type ReachPoint = { x: number; y: number };
export type ReachResult = 'reachable' | 'unreachable' | 'too-large' | 'skipped';

/** The `collision` tile layer as a solid-cell grid, or `null` when the level has none (nothing to check). */
export function collisionGridOf(level: GameLevel): ReachGrid | null {
  const layer = level.layers.find((l) => l.type === 'tilelayer' && l.name === 'collision') as { data?: unknown; width?: number } | undefined;
  if (!layer || !Array.isArray(layer.data)) return null;
  const width = Math.floor(Number(layer.width ?? level.width)) || 0;
  if (width <= 0) return null;
  const height = Math.max(Math.ceil(layer.data.length / width), Math.floor(level.height) || 0);
  const solid = new Uint8Array(width * height);
  layer.data.forEach((gid, i) => {
    solid[i] = gid ? 1 : 0;
  });
  return { width, height, solid };
}

/**
 * Whether any of `exits` (map pixels) can be reached from `spawn`. Top-down: a plain 4-connected fill over empty
 * cells. Platformer: a player stands on a solid cell, can walk, can jump up to `jumpTiles` cells (and drift sideways
 * in the air), and can fall any distance. An exit on a solid cell counts when a neighbouring empty cell is reached.
 */
export function exitReachable(
  grid: ReachGrid,
  tile: { w: number; h: number },
  spawn: ReachPoint,
  exits: readonly ReachPoint[],
  opts: { movement: ReachMovement; jumpTiles?: number },
): ReachResult {
  const { width: W, height: H, solid } = grid;
  if (W * H > REACH_MAX_CELLS) return 'too-large';
  if (exits.length === 0 || !(tile.w > 0) || !(tile.h > 0)) return 'skipped';
  const cell = (p: ReachPoint): [number, number] => [Math.floor(p.x / tile.w), Math.floor(p.y / tile.h)];
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H;
  const empty = (x: number, y: number): boolean => inside(x, y) && solid[y * W + x] === 0;
  const [sx, sy] = cell(spawn);
  if (!empty(sx, sy)) return 'skipped';

  const jump = Math.max(0, Math.floor(opts.jumpTiles ?? REACH_DEFAULT_JUMP_TILES));
  const seen = new Uint8Array(W * H);
  const stack: number[] = [sy * W + sx];
  seen[sy * W + sx] = 1;
  const push = (x: number, y: number): void => {
    if (empty(x, y) && !seen[y * W + x]) {
      seen[y * W + x] = 1;
      stack.push(y * W + x);
    }
  };
  while (stack.length > 0) {
    const at = stack.pop()!;
    const x = at % W;
    const y = (at - x) / W;
    push(x - 1, y);
    push(x + 1, y);
    if (opts.movement === 'top-down') {
      push(x, y - 1);
      push(x, y + 1);
      continue;
    }
    push(x, y + 1); // fall
    if (!inside(x, y + 1) || !empty(x, y + 1)) {
      // standing: a jump rises through clear cells only
      for (let h = 1; h <= jump && empty(x, y - h); h++) push(x, y - h);
    }
  }

  return exits.some((e) => {
    const [ex, ey] = cell(e);
    if (!inside(ex, ey)) return false;
    if (empty(ex, ey)) return seen[ey * W + ex] === 1;
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => inside(ex + dx!, ey + dy!) && seen[(ey + dy!) * W + ex + dx!] === 1);
  })
    ? 'reachable'
    : 'unreachable';
}
