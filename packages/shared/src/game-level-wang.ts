import { z } from 'zod';

/**
 * Tiled wangsets (terrain sets) on a level's tilesets (Phase 143 Theme A), and the pure `autotile` that resolves
 * tile ids from them. `GameLevelSchema` keeps a tileset's `wangsets` as untouched passthrough JSON so a load/save
 * round trip is byte-identical; {@link readWangSets} is the lenient typed read, and a malformed set is skipped,
 * never thrown on.
 */

export const WangColorSchema = z.object({
  name: z.string().default(''),
  color: z.string().default('#000000'),
  tile: z.number().int().default(-1),
  probability: z.number().default(1),
});
export const WangTileSchema = z.object({
  tileid: z.number().int().nonnegative(),
  wangid: z.array(z.number().int().min(0).max(255)).length(8),
});
export const WangSetSchema = z.object({
  name: z.string().default(''),
  type: z.enum(['corner', 'edge', 'mixed']),
  tile: z.number().int().default(-1),
  colors: z.array(WangColorSchema).max(254),
  wangtiles: z.array(WangTileSchema),
});
export type WangSet = z.infer<typeof WangSetSchema>;
export type WangColor = z.infer<typeof WangColorSchema>;

/** Gids carry Tiled's flip bits in the top three; the tile id is the rest. */
export const WANG_GID_MASK = 0x1fffffff;

export type TileGrid = { width: number; height: number; data: ArrayLike<number> };
export type WangCell = { x: number; y: number };
export type WangChange = { x: number; y: number; gid: number };

/** The typed wangsets of a loosely-parsed tileset; entries that do not parse are skipped. */
export function readWangSets(tileset: object | undefined): WangSet[] {
  const raw = (tileset as { wangsets?: unknown } | undefined)?.wangsets;
  if (!Array.isArray(raw)) return [];
  const out: WangSet[] = [];
  for (const entry of raw) {
    const parsed = WangSetSchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

// Tiled's wangid slots: 0 top, 1 top-right, 2 right, 3 bottom-right, 4 bottom, 5 bottom-left, 6 left, 7 top-left.
const EDGE_SLOTS = [0, 2, 4, 6] as const;
const CORNER_SLOTS = [1, 3, 5, 7] as const;

function slotsOf(type: WangSet['type']): readonly number[] {
  return type === 'corner' ? CORNER_SLOTS : type === 'edge' ? EDGE_SLOTS : [0, 1, 2, 3, 4, 5, 6, 7];
}

/** Lattice keys: a corner is the grid vertex (cx, cy); an edge is the top (`h`) or left (`v`) side of cell (x, y). */
const cornerKey = (cx: number, cy: number) => `c${cx},${cy}`;
const hKey = (x: number, y: number) => `h${x},${y}`;
const vKey = (x: number, y: number) => `v${x},${y}`;

/** The lattice key a cell's wangid slot sits on. */
function slotKey(x: number, y: number, slot: number): string {
  switch (slot) {
    case 0: return hKey(x, y);
    case 1: return cornerKey(x + 1, y);
    case 2: return vKey(x + 1, y);
    case 3: return cornerKey(x + 1, y + 1);
    case 4: return hKey(x, y + 1);
    case 5: return cornerKey(x, y + 1);
    case 6: return vKey(x, y);
    default: return cornerKey(x, y);
  }
}

/** A stable 0..1 value from a cell and a seed, so a repeated stroke picks the same tile. */
function jitter(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 0x100000000;
}

/**
 * Re-resolve the tiles around painted cells. `colour` (1-based, as in Tiled; 0 erases to "empty") is written on the
 * painted cells' corners (corner sets), edges (edge sets) or both (mixed); each painted cell and its 8 neighbours is
 * then given the best wang tile: fewest mismatching slots, then the highest probability, then a `seed`-driven stable
 * pick. A neighbour holding a tile outside the set is left alone. Returns only the cells whose gid changes; never throws.
 */
export function autotile(
  grid: TileGrid,
  firstgid: number,
  set: WangSet,
  cells: readonly WangCell[],
  colour: number,
  seed = 0,
): WangChange[] {
  const { width, height } = grid;
  if (!Array.isArray(set.wangtiles) || set.wangtiles.length === 0 || width <= 0 || height <= 0) return [];
  const slots = slotsOf(set.type);
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  const tileAt = (x: number, y: number): number => {
    const raw = inside(x, y) ? (grid.data[y * width + x] ?? 0) : 0;
    const gid = raw & WANG_GID_MASK;
    return gid >= firstgid ? gid - firstgid : -1;
  };

  const byTile = new Map<number, number[]>();
  for (const wt of set.wangtiles) if (!byTile.has(wt.tileid)) byTile.set(wt.tileid, wt.wangid);

  // Lattice colours implied by the tiles already on the grid, then overridden by the stroke.
  const lattice = new Map<string, number>();
  const read = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = x + dx, cy = y + dy;
        const id = tileAt(cx, cy);
        const wid = id >= 0 ? byTile.get(id) : undefined;
        if (!wid) continue;
        for (const slot of slots) {
          const c = wid[slot] ?? 0;
          if (c === 0) continue;
          const key = slotKey(cx, cy, slot);
          if (!lattice.has(key)) lattice.set(key, c);
        }
      }
    }
  };
  const painted = new Set<string>();
  for (const cell of cells) {
    if (!inside(cell.x, cell.y)) continue;
    painted.add(`${cell.x},${cell.y}`);
    read(cell.x, cell.y);
  }
  const strokeKeys = new Set<string>();
  for (const key of painted) {
    const [x, y] = key.split(',').map(Number) as [number, number];
    for (const slot of slots) strokeKeys.add(slotKey(x, y, slot));
  }
  for (const key of strokeKeys) lattice.set(key, colour);

  const targets = new Map<string, WangCell>();
  for (const key of painted) {
    const [x, y] = key.split(',').map(Number) as [number, number];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (inside(x + dx, y + dy)) targets.set(`${x + dx},${y + dy}`, { x: x + dx, y: y + dy });
      }
    }
  }

  const probOf = (wid: readonly number[]): number => {
    let p = 1;
    for (const slot of slots) {
      const c = wid[slot] ?? 0;
      if (c > 0) p *= set.colors[c - 1]?.probability ?? 1;
    }
    return p;
  };

  const changes: WangChange[] = [];
  for (const [key, { x, y }] of targets) {
    // A neighbour holding a tile that is not in this set (another tileset's, or a decoration) is left alone; an empty one is filled.
    const raw = (inside(x, y) ? grid.data[y * width + x] : 0) ?? 0;
    if (!painted.has(key) && (raw & WANG_GID_MASK) !== 0 && !byTile.has(tileAt(x, y))) continue;
    const want = slots.map((slot) => lattice.get(slotKey(x, y, slot)) ?? 0);
    let best: { tileid: number; score: number; prob: number }[] = [];
    let bestScore = Infinity;
    for (const [tileid, wid] of byTile) {
      let score = 0;
      slots.forEach((slot, i) => {
        if ((wid[slot] ?? 0) !== want[i]) score++;
      });
      if (score > bestScore) continue;
      if (score < bestScore) {
        bestScore = score;
        best = [];
      }
      best.push({ tileid, score, prob: probOf(wid) });
    }
    if (best.length === 0) continue;
    const top = Math.max(...best.map((b) => b.prob));
    const pool = best.filter((b) => b.prob === top).sort((a, b) => a.tileid - b.tileid);
    const pick = pool[Math.min(pool.length - 1, Math.floor(jitter(x, y, seed) * pool.length))]!;
    const gid = firstgid + pick.tileid;
    const old = (inside(x, y) ? grid.data[y * width + x] : 0) ?? 0;
    if (old !== gid) changes.push({ x, y, gid });
  }
  return changes;
}

// --- editing (Phase 143 Theme C): pure helpers the wangset editor builds a draft with ------------------------------

/** The wangid slots a set of this type uses (Tiled: 0 top, 1 top-right, 2 right, 3 bottom-right, 4 bottom, 5 bottom-left, 6 left, 7 top-left). */
export function wangSlotsOf(type: WangSet['type']): readonly number[] {
  return slotsOf(type);
}

export function newWangSet(name: string, type: WangSet['type']): WangSet {
  return { name, type, tile: -1, colors: [{ name: 'Colour 1', color: '#4caf50', tile: -1, probability: 1 }], wangtiles: [] };
}

/** `set` with another colour appended (colours are 1-based in a wangid; Tiled allows up to 254). */
export function addWangColor(set: WangSet, color: Partial<WangColor> = {}): WangSet {
  if (set.colors.length >= 254) return set;
  const n = set.colors.length + 1;
  return { ...set, colors: [...set.colors, { name: color.name ?? `Colour ${n}`, color: color.color ?? '#808080', tile: color.tile ?? -1, probability: color.probability ?? 1 }] };
}

/** `set` with colour `index` (1-based) removed: its slots clear, higher colours shift down, tiles left with no colour drop. */
export function removeWangColor(set: WangSet, index: number): WangSet {
  if (!Number.isInteger(index) || index < 1 || index > set.colors.length) return set;
  const wangtiles = set.wangtiles
    .map((wt) => ({ ...wt, wangid: wt.wangid.map((c) => (c === index ? 0 : c > index ? c - 1 : c)) }))
    .filter((wt) => wt.wangid.some((c) => c > 0));
  return { ...set, colors: set.colors.filter((_, i) => i !== index - 1), wangtiles };
}

/**
 * `set` with `slot` of tile `tileid` painted `colour` (`0` clears it). Only the slots the set's type uses are accepted;
 * a tile whose slots all clear leaves the set. An out-of-range slot or colour returns `set` unchanged.
 */
export function assignWangSlot(set: WangSet, tileid: number, slot: number, colour: number): WangSet {
  if (!Number.isInteger(tileid) || tileid < 0 || !slotsOf(set.type).includes(slot)) return set;
  if (!Number.isInteger(colour) || colour < 0 || colour > set.colors.length) return set;
  const existing = set.wangtiles.find((w) => w.tileid === tileid);
  const wangid = (existing?.wangid ?? [0, 0, 0, 0, 0, 0, 0, 0]).slice();
  if (wangid[slot] === colour) return set;
  wangid[slot] = colour;
  const rest = set.wangtiles.filter((w) => w.tileid !== tileid);
  if (!wangid.some((c) => c > 0)) return { ...set, wangtiles: rest };
  const next = { tileid, wangid };
  return { ...set, wangtiles: existing ? set.wangtiles.map((w) => (w.tileid === tileid ? next : w)) : [...rest, next].sort((a, b) => a.tileid - b.tileid) };
}
