/**
 * Tiled tile animations (Phase 143 Theme F). A tileset's `tiles` entry may carry `animation`: an ordered list of
 * `{ tileid, duration }` frames (`duration` in milliseconds). The level schema keeps `tiles` as passthrough JSON, so a
 * round trip is byte-identical; this is the lenient typed read, the pure frame pick the editor's plan plays, and the
 * write that keeps Tiled's own array shape. Playing an animation never changes the saved level: it only chooses which tile
 * of the sheet a cell is drawn from.
 */
export type TileFrame = { tileid: number; duration: number };

type RawTile = { id?: unknown; animation?: unknown; [k: string]: unknown };
type TilesetLike = { firstgid?: unknown; tiles?: unknown };

/** The frames of one tile entry; entries that are not `{tileid >= 0, duration > 0}` are skipped, never thrown on. */
export function readFrames(raw: unknown): TileFrame[] {
  if (!Array.isArray(raw)) return [];
  const out: TileFrame[] = [];
  for (const f of raw) {
    const { tileid, duration } = (f ?? {}) as { tileid?: unknown; duration?: unknown };
    if (typeof tileid === 'number' && Number.isInteger(tileid) && tileid >= 0 && typeof duration === 'number' && Number.isFinite(duration) && duration > 0) out.push({ tileid, duration });
  }
  return out;
}

/** The animation of tile `local` (its id inside the tileset); empty when it has none. */
export function tileFrames(tileset: TilesetLike | undefined, local: number): TileFrame[] {
  const tiles = tileset?.tiles;
  if (!Array.isArray(tiles)) return [];
  const entry = (tiles as RawTile[]).find((t) => t?.id === local);
  return entry ? readFrames(entry.animation) : [];
}

export type TileAnimations = Map<number, { firstgid: number; frames: TileFrame[]; total: number }>;

/** Every animated tile across the tilesets, keyed by global gid (flip bits off). Empty when nothing animates. */
export function collectAnimations(tilesets: readonly TilesetLike[]): TileAnimations {
  const out: TileAnimations = new Map();
  for (const ts of tilesets) {
    if (!Array.isArray(ts.tiles)) continue;
    const firstgid = Number(ts.firstgid ?? 1);
    for (const t of ts.tiles as RawTile[]) {
      if (typeof t?.id !== 'number') continue;
      const frames = readFrames(t.animation);
      if (frames.length > 0) out.set(firstgid + t.id, { firstgid, frames, total: frames.reduce((n, f) => n + f.duration, 0) });
    }
  }
  return out;
}

/** The index of the frame showing at `ms` (the cycle wraps; a negative or non-finite time is frame 0). */
export function frameIndexAt(frames: readonly TileFrame[], ms: number): number {
  const total = frames.reduce((n, f) => n + f.duration, 0);
  if (frames.length === 0 || total <= 0 || !Number.isFinite(ms) || ms < 0) return 0;
  let t = ms % total;
  for (let i = 0; i < frames.length; i += 1) {
    t -= frames[i]!.duration;
    if (t < 0) return i;
  }
  return 0;
}

/** The gid to draw for `rawGid` at `ms`: an animated tile becomes its current frame's tile, flip bits kept; anything else is itself. */
export function animatedGid(rawGid: number, anims: TileAnimations, ms: number): number {
  if (anims.size === 0) return rawGid;
  const bits = (rawGid & 0xe0000000) >>> 0;
  const a = anims.get(rawGid & 0x1fffffff);
  if (!a) return rawGid;
  return (bits | (a.firstgid + a.frames[frameIndexAt(a.frames, ms)]!.tileid)) >>> 0;
}

/** A signature of which frame every animated tile is on at `ms`; it changes exactly when the picture would. */
export function animationSignature(anims: TileAnimations, ms: number): string {
  let s = '';
  for (const a of anims.values()) s += `${frameIndexAt(a.frames, ms)},`;
  return s;
}

/**
 * The tileset's `tiles` list with tile `id`'s animation set to `frames` (Tiled's `animation` array shape). No frames removes
 * the key, and an entry left holding only its `id` is dropped; every other field of every entry is kept.
 */
export function withTileAnimation(tiles: unknown, id: number, frames: readonly TileFrame[]): unknown[] {
  const list = Array.isArray(tiles) ? (tiles as RawTile[]) : [];
  const clean = frames.map((f) => ({ tileid: Math.max(0, Math.trunc(f.tileid)), duration: Math.max(1, Math.round(f.duration)) }));
  const has = list.some((t) => t?.id === id);
  const next = has ? list.map((t) => (t?.id === id ? setFrames(t, clean) : t)) : clean.length > 0 ? [...list, { id, animation: clean }] : list;
  return next.filter((t) => !(typeof t === 'object' && t !== null && Object.keys(t).length === 1 && 'id' in t));
}

function setFrames(tile: RawTile, frames: TileFrame[]): RawTile {
  const { animation: _old, ...rest } = tile;
  return frames.length > 0 ? { ...rest, animation: frames } : rest;
}
