// @ts-check
/**
 * Midnite game kit — building a three.js scene from `levels/<scene>.tmj` (Phase 132).
 *
 * A 3D level is a plan-view map of object layers (see `core/level.js`). `buildLevel3d` turns each
 * entity into scene content: a `prop` or `trigger` rectangle becomes a box (footprint × `sizeY`,
 * 3 m by default) with a static collider unless `collider: 'none'`; with a `model` property the
 * glTF loads by asset name and gets a box collider of its bounds; a `light` becomes a point light;
 * a `path` returns its world XZ points. `spawn`, `exit` and the rest come back as `entities`.
 */

import * as THREE from 'three';

import { registerEntities } from '../core/hook.js';
import { installDebugDraw3d } from './debug-draw.js';
import { createSectionStreamer } from '../core/stream.js';
import { applySpawn3d, levelEntities, levelEnvironment, levelOrigin, levelProps, levelSectionEntities, levelStreamRadius, metresPerTile, snapshotLevelEntities, spawnOverride, toWorld3d } from '../core/level.js';

/**
 * @typedef {{
 *   scene: import('three').Scene,
 *   physics?: { addBox: (position: readonly number[], half: readonly number[], rotationY?: number) => unknown, remove?: (collider: any) => void },
 *   materials?: { get: (key: string, options?: Record<string, unknown>) => import('three').Material },
 *   loadModel?: (name: string) => Promise<{ scene: import('three').Object3D } | import('three').Object3D>,
 *   heightAt?: (x: number, z: number) => number,
 *   environment?: { applyLevel: (env: ReturnType<typeof levelEnvironment>) => void },
 *   postfx?: { applyLevel: (env: ReturnType<typeof levelEnvironment>) => void },
 * }} Level3dContext
 * `environment` (a `createEnvironment` result) and `postfx` (a `createPostFx` result), when passed, take the level's
 * `midnite.sky`, sun, fog and `post` properties; the returned `environment` is the parsed values either way.
 */

/** @param {unknown} v */
const finitePositive = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/**
 * @param {Level3dContext} context
 * @param {any} map a parsed `.tmj`
 * @param {{ layer?: string, player?: { x: number, z: number }, live?: (entity: import('../core/level.js').LevelEntity) => import('../core/level.js').LiveEntityState | null | undefined }} [options]
 *   `live` maps a level entity to its running object (`{ x, y, z, alive?, state? }` in metres, `y` up);
 *   without it the hook's `entities()` reports each object at its authored position. `player` is where the player
 *   starts (default: the first spawn), for a level with `midnite.streamRadius`.
 *   The result's `stream` is `null` without `streamRadius`; with it, `stream.update(x, z)` loads and unloads sections.
 */
export async function buildLevel3d(context, map, options = {}) {
  const { scene, physics, materials, loadModel, heightAt } = context;
  const environment = levelEnvironment(map);
  context.environment?.applyLevel(environment);
  context.postfx?.applyLevel(environment);
  const groundY = Number(levelProps(map)['midnite.groundY']) || 0;
  const ground = (/** @type {number} */ x, /** @type {number} */ z) => (heightAt ? heightAt(x, z) : groundY);
  const primary = levelEntities(map, options.layer ?? 'objects');
  const radius = levelStreamRadius(map);
  const sections = radius === null ? [] : levelSectionEntities(map);
  // Streaming (Phase 144 I): an entity in a section is built when the player is near it. Without `streamRadius`
  // the level is exactly what it was: the one layer, every entity built at load.
  const inSection = new Set(sections.flatMap((s) => s.entities.map((e) => e.id)));
  const entities = radius === null ? primary : [...primary.filter((e) => !inSection.has(e.id)), ...sections.flatMap((s) => s.entities)];
  /** @type {{ entity: import('../core/level.js').LevelEntity, world: ReturnType<typeof toWorld3d>, object: import('three').Object3D | null }[]} */
  const placed = [];
  /** @type {{ entity: import('../core/level.js').LevelEntity, points: [number, number][] }[]} */
  const paths = [];
  /** @type {Map<(typeof placed)[number], () => void>} */
  const releases = new Map();

  /** Builds one entity's scene content, filling `item.object`; `releases` holds how to take it back out. */
  const build = async (/** @type {(typeof placed)[number]} */ item) => {
    const { entity, world } = item;
    const [x, elevation, z] = world.position;
    const base = elevation ?? ground(x, z) + (world.floorOffset ?? 0);
    const none = entity.properties.collider === 'none';

    if (entity.type === 'light') {
      const light = new THREE.PointLight(
        typeof entity.properties.color === 'string' ? entity.properties.color : 0xffffff,
        Number(entity.properties.intensity) || 10,
        Number(entity.properties.range) || 0,
      );
      light.position.set(x, base + 1, z);
      scene.add(light);
      item.object = light;
      releases.set(item, () => scene.remove(light));
      return;
    }

    const model = typeof entity.properties.model === 'string' ? entity.properties.model : '';
    const isVolume = (entity.type === 'prop' || entity.type === 'trigger') && entity.width > 0 && entity.height > 0;
    if (model && loadModel && entity.type === 'prop') {
      const loaded = await loadModel(model);
      const object = /** @type {import('three').Object3D} */ ('scene' in loaded ? loaded.scene : loaded);
      object.position.set(x, base, z);
      object.rotation.set(world.pitch, world.yaw, world.roll);
      object.scale.setScalar(world.scale);
      scene.add(object);
      let collider;
      if (!none && physics) {
        const box = new THREE.Box3().setFromObject(object);
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        collider = physics.addBox([centre.x, centre.y, centre.z], [size.x / 2, size.y / 2, size.z / 2], world.yaw);
      }
      item.object = object;
      releases.set(item, () => {
        scene.remove(object);
        if (collider) physics?.remove?.(collider);
      });
      return;
    }
    if (isVolume) {
      const [w, h, d] = world.size;
      const geometry = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(
        geometry,
        materials?.get(String(entity.properties.material || entity.name || 'stone')) ?? new THREE.MeshStandardMaterial({ color: 0x9aa0a6 }),
      );
      mesh.position.set(x, base + h / 2, z);
      mesh.rotation.set(world.pitch, world.yaw, world.roll);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = entity.type !== 'trigger';
      scene.add(mesh);
      const collider = !none && physics && entity.type === 'prop' ? physics.addBox([x, base + h / 2, z], [w / 2, h / 2, d / 2], world.yaw) : undefined;
      item.object = mesh;
      releases.set(item, () => {
        scene.remove(mesh);
        geometry.dispose();
        if (collider) physics?.remove?.(collider);
      });
    }
  };
  /** Takes one entity's scene content back out (a no-op when none is built). */
  const release = (/** @type {(typeof placed)[number]} */ item) => {
    releases.get(item)?.();
    releases.delete(item);
    item.object = null;
  };

  /** @type {Map<string, (typeof placed)[number][]>} */
  const bySection = new Map();
  for (const entity of entities) {
    const world = toWorld3d(entity, map);
    const item = { entity, world, object: null };
    placed.push(item);
    if (entity.type === 'path' && entity.polyline) {
      // A path's points are relative to its origin, in pixels: x → metres along X, y → metres along Z.
      const tw = Number(map?.tilewidth) || 1;
      const th = Number(map?.tileheight) || 1;
      const mpt = metresPerTile(map);
      const origin = levelOrigin(map);
      paths.push({ entity, points: entity.polyline.map((p) => [origin.x + ((entity.x + p.x) / tw) * mpt, origin.z + ((entity.y + p.y) / th) * mpt]) });
      continue;
    }
    const section = radius === null ? undefined : sections.find((s) => s.entities.includes(entity));
    if (section) {
      const list = bySection.get(section.name) ?? [];
      list.push(item);
      bySection.set(section.name, list);
    } else {
      await build(item);
    }
  }

  // The streamer owns the section entities; `stream.update(x, z)` takes the player's XZ (call it each frame, or on a timer).
  const stream =
    radius === null
      ? null
      : createSectionStreamer({
          sections: sections.map((s) => ({ name: s.name, bounds: s.bounds, data: bySection.get(s.name) ?? [] })),
          radius,
          hysteresis: finitePositive(levelProps(map)['midnite.streamHysteresis']) ?? undefined,
          load: async ({ data }) => {
            for (const item of data) await build(item);
          },
          unload: ({ data }) => {
            for (const item of data) release(item);
          },
        });

  registerEntities(
    () =>
      snapshotLevelEntities(entities, {
        scene: options.layer ?? 'objects',
        live: options.live,
        to: (e) => {
          const w = toWorld3d(e, map);
          const [wx, wy, wz] = w.position;
          return { x: wx, y: wy ?? ground(wx, wz) + (w.floorOffset ?? 0), z: wz };
        },
      }),
    'level',
  );

  // `__midnite.debug({ colliders, triggers, nav })` outlines the volumes and the navmesh (Phase 140 G).
  installDebugDraw3d(scene, map, { ground, groundY });

  // Play from here: `?midnite-spawn=x,z` or `x,height,z` (metres) replaces the scene's own `spawn`.
  const override = spawnOverride();
  const spawns = placed.filter((p) => p.entity.type === 'spawn').map((p) => ({ ...p, position: /** @type {[number, number, number]} */ ([p.world.position[0], p.world.position[1] ?? ground(p.world.position[0], p.world.position[2]) + (p.world.floorOffset ?? 0), p.world.position[2]]) }));
  if (override && spawns[0]) {
    const position = applySpawn3d(spawns[0].position, override, ground);
    if (position) spawns[0] = { ...spawns[0], position };
  } else if (override) {
    const position = applySpawn3d(null, override, ground);
    if (position) {
      const entity = /** @type {import('../core/level.js').LevelEntity} */ ({ id: 0, name: 'play-from-here', type: 'spawn', x: 0, y: 0, width: 0, height: 0, rotation: 0, polyline: null, properties: {} });
      spawns.push({ entity, world: toWorld3d(entity, map), object: null, position });
    }
  }

  // First build: sections near where the player starts (`options.player`, else the first spawn).
  if (stream) {
    const at = options.player ?? (spawns[0] ? { x: spawns[0].position[0], z: spawns[0].position[2] } : { x: 0, z: 0 });
    await stream.update(at.x, at.z);
  }

  return {
    spawns,
    entities: placed,
    paths,
    environment,
    stream,
  };
}
