// @ts-check
/**
 * Midnite game kit — reading level links (Phase 142 Theme E; engine-free).
 *
 * A link is a Tiled `object` property whose value is another object's id; `0` is Tiled's "no object" and is never a
 * link. The editor's link tool writes them (a switch's `door`, an enemy's `patrol`), and a game reads them here instead
 * of matching names. Nothing here changes how a level without links loads: no links, no results.
 */
import { levelEntities } from './level.js';

/**
 * @typedef {{ from: number, field: string, to: number }} LevelLink
 */

/**
 * Every `object` property in the map's object layer that points at something.
 * @param {any} map a parsed `.tmj`
 * @param {string} [layerName]
 * @returns {LevelLink[]}
 */
export function levelLinks(map, layerName = 'objects') {
  const layer = Array.isArray(map?.layers) ? map.layers.find((/** @type {any} */ l) => l?.type === 'objectgroup' && l?.name === layerName) : null;
  if (!layer || !Array.isArray(layer.objects)) return [];
  /** @type {LevelLink[]} */
  const out = [];
  for (const raw of layer.objects) {
    if (!raw || !Array.isArray(raw.properties)) continue;
    for (const prop of raw.properties) {
      if (prop?.type === 'object' && typeof prop.name === 'string' && typeof prop.value === 'number' && prop.value !== 0) out.push({ from: Number(raw.id) || 0, field: prop.name, to: prop.value });
    }
  }
  return out;
}

/**
 * The entity `obj`'s `field` points at, or `null` for no link (`0`, unset) or a target that no longer exists.
 * @template {{ id: number, properties: Record<string, unknown> }} E
 * @param {readonly E[]} entities from `levelEntities`
 * @param {{ properties?: Record<string, unknown> } | null | undefined} obj
 * @param {string} field
 * @returns {E | null}
 */
export function resolveLink(entities, obj, field) {
  const id = obj?.properties?.[field];
  if (typeof id !== 'number' || id === 0) return null;
  return entities.find((e) => e.id === id) ?? null;
}

/**
 * The entities that link to `target` through `field` (a door's switches).
 * @template {{ id: number, properties: Record<string, unknown> }} E
 * @param {readonly E[]} entities
 * @param {{ id: number }} target
 * @param {string} field
 * @returns {E[]}
 */
export function linkedFrom(entities, target, field) {
  return entities.filter((e) => e.properties?.[field] === target.id && target.id !== 0);
}

/**
 * Whether a link-driven door is open: it has at least one switch (an entity whose `field` points at it) and every one
 * of them is in `active`. A door nothing links to is never opened by a switch, so an unlinked level plays as before.
 * @param {readonly { id: number, properties: Record<string, unknown> }[]} entities
 * @param {{ id: number }} door
 * @param {ReadonlySet<number> | readonly number[]} active the ids of the switches that are on
 * @param {string} [field] the switches' link field
 */
export function linkedOpen(entities, door, active, field = 'door') {
  const on = active instanceof Set ? active : new Set(active);
  const switches = linkedFrom(entities, door, field);
  return switches.length > 0 && switches.every((s) => on.has(s.id));
}

/**
 * Convenience: a map's entities and its links in one read.
 * @param {any} map
 * @param {string} [layerName]
 */
export function levelGraph(map, layerName = 'objects') {
  return { entities: levelEntities(map, layerName), links: levelLinks(map, layerName) };
}
