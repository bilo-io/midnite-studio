import { z } from 'zod';

import { GID_FLIP_H, GID_FLIP_V, transformGid } from './game-level-stamp';
import { WANG_GID_MASK, autotile, readWangSets, type WangCell } from './game-level-wang';

/**
 * Tile writes for agents (Phase 143 Theme J). The `tiles` level op carries resolved gids (flip bits included); the
 * three tools `game_tiles_paint`, `game_tiles_fill` and `game_tiles_autotile` compile to it here, in pure functions
 * over a level, so main (file writes) and the renderer (the open editor) agree. The autotile compiler calls the very
 * `autotile` the terrain brush calls.
 */

/** The most cells one `tiles` op may carry. */
export const LEVEL_TILE_CELLS_MAX = 100_000;
/** The most cells `game_tiles_paint` takes in one call. */
export const GAME_TILES_PAINT_MAX = 10_000;

export const LevelTileCellSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  /** The resolved gid, flip bits included; `0` clears the cell. */
  gid: z.number().int().min(0).max(0xffffffff),
});
export type LevelTileCell = z.infer<typeof LevelTileCellSchema>;

type LooseLayer = { id?: number; type?: string; name?: string; data?: unknown; [key: string]: unknown };
type LooseTileset = { firstgid?: number; name?: string; tilecount?: number; source?: string; [key: string]: unknown };
export type TileLevel = { width: number; height: number; layers: LooseLayer[]; tilesets?: LooseTileset[] };

/** Where a tile op points: a layer id or a layer name. */
export type TileLayerTarget = number | string;

/** The tile layer `target` names, or a plain-language reason it is not one. */
export function findTileLayer(level: Pick<TileLevel, 'layers'>, target: TileLayerTarget): { layer: LooseLayer & { data: number[] }; index: number } | string {
  const index = level.layers.findIndex((l, i) => (typeof target === 'number' ? (l.id ?? i + 1) === target : l.name === target));
  const layer = level.layers[index];
  if (!layer) return `No layer ${typeof target === 'number' ? `with id ${target}` : `named "${target}"`}.`;
  if (layer.type !== 'tilelayer') return `Layer "${layer.name ?? target}" is a ${layer.type ?? 'layer'}, not a tile layer.`;
  if (!Array.isArray(layer.data)) return `Layer "${layer.name ?? target}" stores its tiles in a form this tool cannot edit.`;
  return { layer: layer as LooseLayer & { data: number[] }, index };
}

/** A tileset the level carries: `name` picks one, none picks the first. */
export function findTileset(level: Pick<TileLevel, 'tilesets'>, name?: string): { firstgid: number; name: string; tilecount: number | null } | string {
  const sets = level.tilesets ?? [];
  const found = name === undefined ? sets[0] : sets.find((t) => t.name === name);
  if (!found) return name === undefined ? 'The level has no tileset.' : `No tileset named "${name}".`;
  const firstgid = Number(found.firstgid ?? 1);
  return { firstgid, name: String(found.name ?? ''), tilecount: typeof found.tilecount === 'number' ? found.tilecount : null };
}

export type TilePaintCell = { x: number; y: number; tile: number | null; flipX?: boolean | undefined; flipY?: boolean | undefined; rotate?: 0 | 90 | 180 | 270 | undefined };

/** The gid a tileset-local `tile` becomes: rotated clockwise first, then mirrored; `null` is `0`. A bad id is a message. */
export function tileGid(tileset: { firstgid: number; tilecount: number | null }, cell: Pick<TilePaintCell, 'tile' | 'flipX' | 'flipY' | 'rotate'>): number | string {
  if (cell.tile === null) return 0;
  if (!Number.isInteger(cell.tile) || cell.tile < 0 || (tileset.tilecount !== null && cell.tile >= tileset.tilecount)) {
    return `Tile ${cell.tile} is not in the tileset${tileset.tilecount === null ? '' : ` (it has ${tileset.tilecount})`}.`;
  }
  let gid = tileset.firstgid + cell.tile;
  for (let i = 0; i < (cell.rotate ?? 0) / 90; i++) gid = transformGid(gid, 'rotateCW');
  if (cell.flipX) gid = transformGid(gid, 'flipX');
  if (cell.flipY) gid = transformGid(gid, 'flipY');
  return gid >>> 0;
}

const inBounds = (level: Pick<TileLevel, 'width' | 'height'>, c: { x: number; y: number }): boolean => c.x >= 0 && c.y >= 0 && c.x < level.width && c.y < level.height;

/** `game_tiles_paint` → the `tiles` op's cells. Every cell must be in bounds; a bad cell is a message. */
export function paintTileCells(level: TileLevel, tilesetName: string | undefined, cells: readonly TilePaintCell[]): LevelTileCell[] | string {
  const tileset = findTileset(level, tilesetName);
  if (typeof tileset === 'string') return tileset;
  const out: LevelTileCell[] = [];
  for (const [i, c] of cells.entries()) {
    if (!inBounds(level, c)) return `Cell ${i} (${c.x}, ${c.y}) is outside the ${level.width} x ${level.height} level.`;
    const gid = tileGid(tileset, c);
    if (typeof gid === 'string') return `Cell ${i} (${c.x}, ${c.y}): ${gid}`;
    out.push({ x: c.x, y: c.y, gid });
  }
  return out;
}

/**
 * `game_tiles_fill` → the cells a flood fill changes. `contiguous` is 4-connected from `at`; `global` takes every cell on
 * the layer holding the same tile. Flip bits count: a flipped tile is a different tile. An empty list when nothing changes.
 */
export function fillTileCells(
  level: TileLevel,
  layerTarget: TileLayerTarget,
  tilesetName: string | undefined,
  at: { x: number; y: number },
  tile: Omit<TilePaintCell, 'x' | 'y'>,
  mode: 'contiguous' | 'global' = 'contiguous',
): LevelTileCell[] | string {
  const found = findTileLayer(level, layerTarget);
  if (typeof found === 'string') return found;
  if (!inBounds(level, at)) return `The start cell (${at.x}, ${at.y}) is outside the ${level.width} x ${level.height} level.`;
  const tileset = findTileset(level, tilesetName);
  if (typeof tileset === 'string') return tileset;
  const gid = tileGid(tileset, tile);
  if (typeof gid === 'string') return gid;
  const { data } = found.layer;
  const w = level.width;
  const target = (data[at.y * w + at.x] ?? 0) >>> 0;
  if (target === gid) return [];
  const out: LevelTileCell[] = [];
  if (mode === 'global') {
    for (let i = 0; i < w * level.height; i++) if (((data[i] ?? 0) >>> 0) === target) out.push({ x: i % w, y: Math.floor(i / w), gid });
  } else {
    const seen = new Set<number>([at.y * w + at.x]);
    const queue = [at.y * w + at.x];
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]!;
      const x = i % w, y = Math.floor(i / w);
      out.push({ x, y, gid });
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
        if (!inBounds(level, { x: nx, y: ny })) continue;
        const j = ny * w + nx;
        if (seen.has(j) || ((data[j] ?? 0) >>> 0) !== target) continue;
        seen.add(j);
        queue.push(j);
      }
    }
  }
  return out.length > LEVEL_TILE_CELLS_MAX ? `The fill would change ${out.length} cells; ${LEVEL_TILE_CELLS_MAX} is the most one call writes.` : out;
}

export type AutotileRequest = {
  tileset?: string | undefined;
  wangset: string;
  /** A colour of the wangset, by name (or its hex `color`). */
  color: string;
  cells?: readonly WangCell[] | undefined;
  rect?: { x: number; y: number; width: number; height: number } | undefined;
};

/**
 * `game_tiles_autotile` → the cells the terrain brush would change for the same cells: the shared {@link autotile}, run
 * over the layer. The painted cells are `cells` plus the `rect`'s; every one must be in bounds.
 */
export function autotileTileCells(level: TileLevel, layerTarget: TileLayerTarget, req: AutotileRequest): LevelTileCell[] | string {
  const found = findTileLayer(level, layerTarget);
  if (typeof found === 'string') return found;
  const candidates = (level.tilesets ?? []).filter((t) => req.tileset === undefined || t.name === req.tileset);
  if (candidates.length === 0) return req.tileset === undefined ? 'The level has no tileset.' : `No tileset named "${req.tileset}".`;
  let target: { firstgid: number; set: ReturnType<typeof readWangSets>[number] } | undefined;
  for (const t of candidates) {
    const set = readWangSets(t).find((s) => s.name === req.wangset);
    if (set) { target = { firstgid: Number(t.firstgid ?? 1), set }; break; }
  }
  if (!target) return `No wangset named "${req.wangset}"${req.tileset === undefined ? '' : ` in tileset "${req.tileset}"`}.`;
  const wanted = req.color.trim().toLowerCase();
  const at = target.set.colors.findIndex((c) => c.name.toLowerCase() === wanted);
  const colour = at >= 0 ? at + 1 : target.set.colors.findIndex((c) => c.color.toLowerCase() === wanted) + 1;
  if (colour === 0) return `Wangset "${req.wangset}" has no colour "${req.color}" (it has ${target.set.colors.map((c) => `"${c.name}"`).join(', ') || 'none'}).`;

  const cells: WangCell[] = [...(req.cells ?? [])];
  if (req.rect) {
    const { x, y, width, height } = req.rect;
    if (width < 1 || height < 1 || width * height > LEVEL_TILE_CELLS_MAX) return `The rectangle must hold 1 to ${LEVEL_TILE_CELLS_MAX} cells.`;
    for (let yy = y; yy < y + height; yy++) for (let xx = x; xx < x + width; xx++) cells.push({ x: xx, y: yy });
  }
  if (cells.length === 0) return 'Give `cells` or a `rect` to paint.';
  for (const c of cells) if (!inBounds(level, c)) return `Cell (${c.x}, ${c.y}) is outside the ${level.width} x ${level.height} level.`;
  return autotile({ width: level.width, height: level.height, data: found.layer.data }, target.firstgid, target.set, cells, colour);
}

/** The cells of `cells` whose gid differs from what the layer holds now, so a write changes (and counts) only real changes. */
export function changedTileCells(level: TileLevel, layerTarget: TileLayerTarget, cells: readonly LevelTileCell[]): LevelTileCell[] {
  const found = findTileLayer(level, layerTarget);
  if (typeof found === 'string') return [...cells];
  return cells.filter((c) => !inBounds(level, c) || ((found.layer.data[c.y * level.width + c.x] ?? 0) >>> 0) !== c.gid);
}

export { GID_FLIP_H, GID_FLIP_V, WANG_GID_MASK };
