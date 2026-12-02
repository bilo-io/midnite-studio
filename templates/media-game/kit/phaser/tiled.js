// @ts-check
/**
 * Midnite game kit — Phase 106 Tiled maps in Phaser.
 *
 * A map export (`<asset>.map/`) is a `.tmj` with its tilesets embedded, beside
 * their images. `buildTiledMap` creates every tile layer, makes the `collision`
 * layer solid (and hides it), and returns the `objects` layer as spawns, exits
 * and named points.
 */

import { createTileAnimator, tileAnimations } from '../core/tile-anim.js';
import { tiledObjects } from '../core/tiled-objects.js';

/**
 * Queue the map JSON in `preload()`.
 * @param {Phaser.Scene} scene
 * @param {string} key
 * @param {string} url the `.tmj`
 */
export function preloadMap(scene, key, url) {
  scene.load.tilemapTiledJSON(key, url);
}

/**
 * In `create()`: load the tileset images the map names (relative to `base`),
 * then build the map. Resolves once it exists.
 * @param {Phaser.Scene} scene
 * @param {string} key
 * @param {string} base folder URL the `.tmj` sits in
 */
export async function buildTiledMap(scene, key, base) {
  const cached = /** @type {{ data?: { tilesets?: { name: string, image?: string }[] } } | undefined} */ (
    scene.cache.tilemap.get(key)
  );
  const json = cached?.data ?? {};
  const tilesets = (json.tilesets ?? []).filter((ts) => typeof ts.image === 'string');
  const pending = tilesets.filter((ts) => !scene.textures.exists(`${key}:${ts.name}`));
  if (pending.length > 0) {
    await new Promise((resolve) => {
      for (const ts of pending) scene.load.image(`${key}:${ts.name}`, `${base}/${ts.image}`);
      scene.load.once('complete', resolve);
      scene.load.start();
    });
  }

  const map = scene.make.tilemap({ key });
  const sets = tilesets.flatMap((ts) => {
    const set = map.addTilesetImage(ts.name, `${key}:${ts.name}`);
    return set ? [set] : [];
  });
  /** @type {Record<string, Phaser.Tilemaps.TilemapLayer>} */
  const layers = {};
  for (const name of map.getTileLayerNames()) {
    const layer = map.createLayer(name, sets);
    if (layer) layers[name] = layer;
  }
  const collision = layers['collision'] ?? null;
  if (collision) {
    collision.setCollisionByExclusion([-1]);
    collision.setVisible(false);
  }
  playTileAnimations(scene, json, layers);
  return { map, layers, collision, objects: tiledObjects(json) };
}

/**
 * Phase 143 G: play the tileset's tile animations. Phaser does not, so each animated tile is found once and its index swapped
 * as the shared animator (`core/tile-anim.js`) changes frame. A map with none adds no listener at all. Tiles placed later
 * (`putTileAt`) do not animate, and `tile.index` reads as the frame on show, not the authored id.
 * @param {Phaser.Scene} scene
 * @param {any} json
 * @param {Record<string, Phaser.Tilemaps.TilemapLayer>} layers
 */
function playTileAnimations(scene, json, layers) {
  const animator = createTileAnimator(tileAnimations(json));
  if (animator.size === 0) return;
  /** @type {Map<number, Phaser.Tilemaps.Tile[]>} */
  const tiles = new Map();
  for (const layer of Object.values(layers)) {
    layer.forEachTile((tile) => {
      if (!animator.has(tile.index)) return;
      const list = tiles.get(tile.index);
      if (list) list.push(tile);
      else tiles.set(tile.index, [tile]);
    });
  }
  if (tiles.size === 0) return;
  // Frame 0 is often a different tile from the animated tile's own id, so show it from the first frame.
  for (const [gid, list] of tiles) for (const tile of list) tile.index = animator.current(gid);
  /** @param {number} _time @param {number} delta */
  const onUpdate = (_time, delta) => {
    for (const [gid, frame] of animator.advance(delta)) {
      for (const tile of tiles.get(gid) ?? []) tile.index = frame;
    }
  };
  const stop = () => scene.events.off('update', onUpdate);
  scene.events.on('update', onUpdate);
  scene.events.once('shutdown', stop);
  // A rebuild in place destroys the old layers; stop animating them.
  for (const layer of Object.values(layers)) layer.once('destroy', stop);
}
