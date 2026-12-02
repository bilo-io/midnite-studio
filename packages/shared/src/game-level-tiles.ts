import { z } from 'zod';

import { transformGid } from './game-level-stamp';
import { autotile, readWangSets, type WangCell } from './game-level-wang';

/**
 * Tile writes for agents (Phase 143 Theme J). Four level ops carry them: `tiles` (resolved gids, flip bits included)
 * and the intents `tile-paint`, `tile-fill` and `tile-autotile`. An intent is compiled here, in pure functions, against
 * the level the batch is being applied to — the file inside the write queue, or the open editor's live state — so a
 * fill or an autotile never carries cells computed from an older read. The autotile compiler calls the very
 * `autotile` the terrain brush calls.
 */

/** The most cells one batch of tile ops may write. */
export const LEVEL_TILE_CELLS_MAX = 100_000;
/** The most cells `game_tiles_paint` and `game_tiles_autotile`'s `cells` take in one call. */
export const GAME_TILES_PAINT_MAX = 10_000;

export const LevelTileCellSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  /** The resolved gid, flip bits included; `0` clears the cell. */
  gid: z.number().int().min(0).max(0xffffffff),
});
export type LevelTileCell = z.infer<typeof LevelTileCellSchema>;

const LayerRef = z.union([z.number().int(), z.string().min(1)]);
const Flips = { flipX: z.boolean().optional(), flipY: z.boolean().optional(), rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional() };

export const TilePaintCellSchema = z.object({ x: z.number().int(), y: z.number().int(), tile: z.number().int().nonnegative().nullable(), ...Flips });
export const TilePaintOpSchema = z.object({ op: z.literal('tile-paint'), layer: LayerRef, tileset: z.string().min(1).optional(), cells: z.array(TilePaintCellSchema).min(1).max(GAME_TILES_PAINT_MAX) });
export const TileFillOpSchema = z.object({
  op: z.literal('tile-fill'),
  layer: LayerRef,
  tileset: z.string().min(1).optional(),
  at: z.object({ x: z.number().int(), y: z.number().int() }),
  tile: z.number().int().nonnegative().nullable(),
  ...Flips,
  mode: z.enum(['contiguous', 'global']).default('contiguous'),
});
export const TileAutotileOpSchema = z.object({
  op: z.literal('tile-autotile'),
  layer: LayerRef,
  tileset: z.string().min(1).optional(),
  wangset: z.string().min(1),
  color: z.string().min(1),
  cells: z.array(z.object({ x: z.number().int(), y: z.number().int() })).min(1).max(GAME_TILES_PAINT_MAX).optional(),
  rect: z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().min(1), height: z.number().int().min(1) }).optional(),
});
export const TileRawOpSchema = z.object({ op: z.literal('tiles'), layer: LayerRef, cells: z.array(LevelTileCellSchema).min(1).max(LEVEL_TILE_CELLS_MAX) });

export type TileOp = z.infer<typeof TileRawOpSchema> | z.infer<typeof TilePaintOpSchema> | z.infer<typeof TileFillOpSchema> | z.infer<typeof TileAutotileOpSchema>;
export const isTileOp = (op: { op: string }): op is TileOp => op.op === 'tiles' || op.op === 'tile-paint' || op.op === 'tile-fill' || op.op === 'tile-autotile';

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

type TilesetSpan = { firstgid: number; name: string; /** Local ids run 0 to `limit - 1`; `null` when nothing bounds them. */ limit: number | null; tileset: LooseTileset };

const baseName = (source: string): string => (source.split(/[\\/]/).pop() ?? source).replace(/\.[^.]+$/, '');

/** Each tileset with the gids it owns: up to its `tilecount`, and never into the next tileset's `firstgid`. */
function tilesetSpans(level: Pick<TileLevel, 'tilesets'>): TilesetSpan[] {
  const sets = (level.tilesets ?? []).map((t) => ({ tileset: t, firstgid: Number(t.firstgid ?? 1) }));
  const firsts = sets.map((s) => s.firstgid).sort((a, b) => a - b);
  return sets.map(({ tileset, firstgid }) => {
    const next = firsts.find((f) => f > firstgid);
    const bounds = [typeof tileset.tilecount === 'number' ? tileset.tilecount : null, next === undefined ? null : next - firstgid].filter((v): v is number => v !== null);
    return { tileset, firstgid, limit: bounds.length ? Math.min(...bounds) : null, name: String(tileset.name ?? (typeof tileset.source === 'string' ? baseName(tileset.source) : '')) };
  });
}

/**
 * A tileset the level carries: `name` picks one (an external `source` tileset answers to its file's name), none picks
 * the first.
 */
export function findTileset(level: Pick<TileLevel, 'tilesets'>, name?: string): { firstgid: number; name: string; limit: number | null } | string {
  const spans = tilesetSpans(level);
  const found = name === undefined ? spans[0] : spans.find((s) => s.name === name || (typeof s.tileset.source === 'string' && (s.tileset.source === name || baseName(s.tileset.source) === name)));
  if (!found) return name === undefined ? 'The level has no tileset.' : `No tileset named "${name}".`;
  return { firstgid: found.firstgid, name: found.name, limit: found.limit };
}

/** Whether a gid (flip bits ignored) is empty or falls in a tileset the level carries. */
export function gidInTilesets(level: Pick<TileLevel, 'tilesets'>, gid: number): boolean {
  const id = (gid & 0x1fffffff) >>> 0;
  if (id === 0) return true;
  return tilesetSpans(level).some((s) => id >= s.firstgid && (s.limit === null || id < s.firstgid + s.limit));
}

export type TilePaintCell = { x: number; y: number; tile: number | null; flipX?: boolean | undefined; flipY?: boolean | undefined; rotate?: 0 | 90 | 180 | 270 | undefined };

/** The gid a tileset-local `tile` becomes: rotated clockwise first, then mirrored; `null` is `0`. A bad id is a message. */
export function tileGid(tileset: { firstgid: number; limit: number | null }, cell: Pick<TilePaintCell, 'tile' | 'flipX' | 'flipY' | 'rotate'>): number | string {
  if (cell.tile === null) return 0;
  if (!Number.isInteger(cell.tile) || cell.tile < 0 || (tileset.limit !== null && cell.tile >= tileset.limit)) {
    return `Tile ${cell.tile} is not in the tileset${tileset.limit === null ? '' : ` (it has ${tileset.limit})`}.`;
  }
  let gid = tileset.firstgid + cell.tile;
  for (let i = 0; i < (cell.rotate ?? 0) / 90; i++) gid = transformGid(gid, 'rotateCW');
  if (cell.flipX) gid = transformGid(gid, 'flipX');
  if (cell.flipY) gid = transformGid(gid, 'flipY');
  return gid >>> 0;
}

const inBounds = (level: Pick<TileLevel, 'width' | 'height'>, c: { x: number; y: number }): boolean => c.x >= 0 && c.y >= 0 && c.x < level.width && c.y < level.height;

/** Cells keyed by position, the last one for a position winning, in first-seen order. */
function dedupe<T extends { x: number; y: number }>(level: Pick<TileLevel, 'width'>, cells: readonly T[]): T[] {
  const byCell = new Map<number, T>();
  for (const c of cells) byCell.set(c.y * level.width + c.x, c);
  return [...byCell.values()];
}

/** `game_tiles_paint` → resolved cells. Every cell must be in bounds; a bad cell is a message. A paint that only erases needs no tileset. */
export function paintTileCells(level: TileLevel, tilesetName: string | undefined, cells: readonly TilePaintCell[]): LevelTileCell[] | string {
  const needsTileset = cells.some((c) => c.tile !== null);
  const tileset = needsTileset ? findTileset(level, tilesetName) : { firstgid: 1, name: '', limit: null };
  if (typeof tileset === 'string') return tileset;
  const out: LevelTileCell[] = [];
  for (const [i, c] of cells.entries()) {
    if (!inBounds(level, c)) return `Cell ${i} (${c.x}, ${c.y}) is outside the ${level.width} x ${level.height} level.`;
    const gid = tileGid(tileset, c);
    if (typeof gid === 'string') return `Cell ${i} (${c.x}, ${c.y}): ${gid}`;
    out.push({ x: c.x, y: c.y, gid });
  }
  return dedupe(level, out);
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
  const tileset = tile.tile === null ? { firstgid: 1, name: '', limit: null } : findTileset(level, tilesetName);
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
 * over the layer. The painted cells are `cells` plus the `rect`'s; every one must be in bounds, and the union is capped.
 */
export function autotileTileCells(level: TileLevel, layerTarget: TileLayerTarget, req: AutotileRequest): LevelTileCell[] | string {
  const found = findTileLayer(level, layerTarget);
  if (typeof found === 'string') return found;
  const candidates = tilesetSpans(level).filter((s) => req.tileset === undefined || s.name === req.tileset);
  if (candidates.length === 0) return req.tileset === undefined ? 'The level has no tileset.' : `No tileset named "${req.tileset}".`;
  let target: { firstgid: number; set: ReturnType<typeof readWangSets>[number] } | undefined;
  for (const s of candidates) {
    const set = readWangSets(s.tileset).find((w) => w.name === req.wangset);
    if (set) { target = { firstgid: s.firstgid, set }; break; }
  }
  if (!target) return `No wangset named "${req.wangset}"${req.tileset === undefined ? '' : ` in tileset "${req.tileset}"`}.`;
  const wanted = req.color.trim().toLowerCase();
  const at = target.set.colors.findIndex((c) => c.name.toLowerCase() === wanted);
  const colour = at >= 0 ? at + 1 : target.set.colors.findIndex((c) => c.color.toLowerCase() === wanted) + 1;
  if (colour === 0) return `Wangset "${req.wangset}" has no colour "${req.color}" (it has ${target.set.colors.map((c) => `"${c.name}"`).join(', ') || 'none'}).`;

  if (req.rect && (req.rect.width * req.rect.height > LEVEL_TILE_CELLS_MAX)) return `The rectangle holds more than ${LEVEL_TILE_CELLS_MAX} cells.`;
  const cells: WangCell[] = [...(req.cells ?? [])];
  if (req.rect) {
    const { x, y, width, height } = req.rect;
    for (let yy = y; yy < y + height; yy++) for (let xx = x; xx < x + width; xx++) cells.push({ x: xx, y: yy });
  }
  if (cells.length === 0) return 'Give `cells` or a `rect` to paint.';
  if (cells.length > LEVEL_TILE_CELLS_MAX) return `That paints ${cells.length} cells; ${LEVEL_TILE_CELLS_MAX} is the most one call writes.`;
  for (const c of cells) if (!inBounds(level, c)) return `Cell (${c.x}, ${c.y}) is outside the ${level.width} x ${level.height} level.`;
  const changes = autotile({ width: level.width, height: level.height, data: found.layer.data }, target.firstgid, target.set, cells, colour);
  return changes.length > LEVEL_TILE_CELLS_MAX ? `The autotile would change ${changes.length} cells; ${LEVEL_TILE_CELLS_MAX} is the most one call writes.` : changes;
}

/** The resolved cells a tile op writes against `level` as it stands, or a plain-language reason it cannot. */
export function compileTileOp(level: TileLevel, op: TileOp): LevelTileCell[] | string {
  switch (op.op) {
    case 'tiles':
      return op.cells;
    case 'tile-paint':
      return paintTileCells(level, op.tileset, op.cells);
    case 'tile-fill':
      return fillTileCells(level, op.layer, op.tileset, op.at, op, op.mode);
    case 'tile-autotile':
      return autotileTileCells(level, op.layer, op);
  }
}

/**
 * Write `cells` into the layer, mutating `level` (callers pass a clone). Cells are checked first: in bounds, and a gid
 * that names a tile must fall in a tileset. A position named twice takes its last gid. Returns the number of cells whose
 * gid actually changed, or the reason it wrote nothing.
 */
export function writeTileCells(level: TileLevel, layerTarget: TileLayerTarget, cells: readonly LevelTileCell[]): number | string {
  const found = findTileLayer(level, layerTarget);
  if (typeof found === 'string') return found;
  for (const c of cells) {
    if (!inBounds(level, c)) return `Cell (${c.x}, ${c.y}) is outside the ${level.width} x ${level.height} level.`;
    if (!gidInTilesets(level, c.gid)) return `Cell (${c.x}, ${c.y}): gid ${c.gid} is in no tileset of this level.`;
  }
  let changed = 0;
  for (const c of dedupe(level, cells)) {
    const at = c.y * level.width + c.x;
    if (((found.layer.data[at] ?? 0) >>> 0) !== c.gid) changed += 1;
    found.layer.data[at] = c.gid;
  }
  return changed;
}
