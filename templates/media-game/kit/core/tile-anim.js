// @ts-check
/**
 * Midnite game kit — animated tiles (Phase 143 Theme G; engine-free).
 *
 * Tiled stores a tile animation on the tileset: `tiles[].animation = [{ tileid, duration }]`, the frames in order, each held for
 * `duration` ms, looping. This reads them out of a parsed `.tmj` and advances every animation on one shared clock, so the Phaser
 * glue only swaps a tile's index when a frame actually changed. A map with no animations yields an animator with `size === 0`
 * whose `advance` returns nothing: no per-frame cost.
 */

/**
 * @typedef {{ gid: number, duration: number }} TileFrame
 * @typedef {{ frames: TileFrame[], total: number }} TileAnimation
 */

/** A frame never lasts less than this, so a 0 ms authoring slip cannot spin the loop. */
export const MIN_FRAME_MS = 1;

/**
 * Every animation in the map's embedded tilesets, keyed by the animated tile's global id.
 * @param {any} map a parsed `.tmj`
 * @returns {Map<number, TileAnimation>}
 */
export function tileAnimations(map) {
  /** @type {Map<number, TileAnimation>} */
  const out = new Map();
  const tilesets = Array.isArray(map?.tilesets) ? map.tilesets : [];
  for (const ts of tilesets) {
    const firstgid = Number(ts?.firstgid);
    if (!Number.isFinite(firstgid) || !Array.isArray(ts.tiles)) continue;
    for (const tile of ts.tiles) {
      const anim = tile?.animation;
      if (!Array.isArray(anim) || anim.length === 0 || !Number.isInteger(tile.id)) continue;
      const frames = anim
        .filter((/** @type {any} */ f) => Number.isInteger(f?.tileid))
        .map((/** @type {any} */ f) => ({ gid: firstgid + f.tileid, duration: Math.max(MIN_FRAME_MS, Number(f.duration) || 0) }));
      if (frames.length === 0) continue;
      out.set(firstgid + tile.id, { frames, total: frames.reduce((/** @type {number} */ sum, f) => sum + f.duration, 0) });
    }
  }
  return out;
}

/**
 * Index of the frame showing `elapsed` ms into a looping animation.
 * @param {TileAnimation} anim
 * @param {number} elapsed
 */
export function frameIndexAt(anim, elapsed) {
  let t = anim.total > 0 ? ((elapsed % anim.total) + anim.total) % anim.total : 0;
  for (let i = 0; i < anim.frames.length; i++) {
    t -= anim.frames[i].duration;
    if (t < 0) return i;
  }
  return anim.frames.length - 1;
}

/**
 * One clock for every animation in the map. `advance(dtMs)` returns `[tileGid, frameGid]` for each tile whose frame changed.
 * @param {Map<number, TileAnimation>} animations
 */
export function createTileAnimator(animations) {
  let elapsed = 0;
  /** @type {Map<number, number>} */
  const shown = new Map();
  for (const gid of animations.keys()) shown.set(gid, 0);
  return {
    /** How many tiles animate. */
    size: animations.size,
    /** Whether `gid` animates. @param {number} gid */
    has: (gid) => animations.has(gid),
    /** The gid `gid` shows right now (itself when it does not animate). @param {number} gid */
    current(gid) {
      const anim = animations.get(gid);
      return anim ? anim.frames[shown.get(gid) ?? 0].gid : gid;
    },
    /**
     * @param {number} dtMs
     * @returns {Array<[number, number]>}
     */
    advance(dtMs) {
      if (animations.size === 0 || !(dtMs > 0)) return [];
      elapsed += dtMs;
      /** @type {Array<[number, number]>} */
      const changed = [];
      for (const [gid, anim] of animations) {
        const index = frameIndexAt(anim, elapsed);
        if (index !== shown.get(gid)) {
          shown.set(gid, index);
          changed.push([gid, anim.frames[index].gid]);
        }
      }
      return changed;
    },
  };
}
