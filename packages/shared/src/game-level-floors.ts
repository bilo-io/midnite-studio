/**
 * Phase 144 Themes G and H: floors and sections, read off a Tiled map. A floor is `midnite.floor` (an integer)
 * on a layer or group layer, with `midnite.floorHeight` metres between floors; a section is a group layer tagged
 * `midnite.section`. Nothing here is required: a map with neither tag reads as one floor, 0, and no sections,
 * which is exactly what it was before. Pure and never throws, since a level may be hand-edited.
 */
import { GAME_LEVEL_PROPS, layerFloorHeight, layerOwnFloor, levelProperties, levelPixelsToWorld, type LevelFloorRef } from './game-level';

type Props = ReadonlyArray<{ name: string; value?: unknown }> | undefined;
export type FloorLayer = { type?: string; name?: string; id?: number; properties?: Props; layers?: unknown; objects?: unknown };
type FloorLevel = { tilewidth: number; tileheight: number; properties?: Props; layers?: unknown };

const asLayers = (v: unknown): FloorLayer[] => (Array.isArray(v) ? (v.filter((l) => l && typeof l === 'object') as FloorLayer[]) : []);

/** A layer in the tree with the floor it inherits and the group layers above it, outermost first. */
export type LevelLayerEntry = { layer: FloorLayer; floor: number; floorHeight: number; ancestors: FloorLayer[] };

/** Every non-group layer, depth first, with its floor (own tag, else the nearest tagged group, else 0). */
export function levelLayerEntries(level: Pick<FloorLevel, 'properties' | 'layers'>): LevelLayerEntry[] {
  const out: LevelLayerEntry[] = [];
  const walk = (layers: FloorLayer[], floor: number, height: number | null, ancestors: FloorLayer[]): void => {
    for (const layer of layers) {
      const own = layerOwnFloor(layer);
      const f = own ?? floor;
      const ownHeight = levelProperties(layer)[GAME_LEVEL_PROPS.floorHeight];
      const h = typeof ownHeight === 'number' && Number.isFinite(ownHeight) && ownHeight > 0 ? ownHeight : height;
      if (layer.type === 'group') walk(asLayers(layer.layers), f, h, [...ancestors, layer]);
      else out.push({ layer, floor: f, floorHeight: h ?? layerFloorHeight(level), ancestors });
    }
  };
  walk(asLayers(level.layers), 0, null, []);
  return out;
}

/** The floor a layer stands on, for `levelEntityToWorld`. A layer not in the map reads its own tags. */
export function levelFloorOf(level: Pick<FloorLevel, 'properties' | 'layers'>, layer: FloorLayer): LevelFloorRef {
  const hit = levelLayerEntries(level).find((e) => e.layer === layer);
  if (hit) return { floor: hit.floor, floorHeight: hit.floorHeight };
  return { floor: layerOwnFloor(layer) ?? 0, floorHeight: layerFloorHeight(level, layer) };
}

export type LevelFloor = { floor: number; floorHeight: number; layers: FloorLayer[] };

/** `levelFloors`: the floors a map's layers stand on, lowest first. Untagged layers are floor 0. */
export function levelFloors(level: Pick<FloorLevel, 'properties' | 'layers'>): LevelFloor[] {
  const by = new Map<number, LevelFloor>();
  for (const e of levelLayerEntries(level)) {
    const f = by.get(e.floor) ?? { floor: e.floor, floorHeight: e.floorHeight, layers: [] };
    f.layers.push(e.layer);
    by.set(e.floor, f);
  }
  return [...by.values()].sort((a, b) => a.floor - b.floor);
}

/** The floor one step up (`+1`) or down (`-1`) from `current` among the floors that exist; `current` when there is none. */
export function stepFloor(floors: readonly { floor: number }[], current: number, dir: 1 | -1): number {
  const ordered = floors.map((f) => f.floor).sort((a, b) => a - b);
  const next = dir === 1 ? ordered.find((f) => f > current) : [...ordered].reverse().find((f) => f < current);
  return next ?? current;
}

export type LevelSectionBounds = { minX: number; minY: number; maxX: number; maxY: number };
export type LevelSection = {
  name: string;
  /** The group layer. */
  layer: FloorLayer;
  /** Map pixels, from the objects in the group; `null` when it holds none. */
  bounds: LevelSectionBounds | null;
  /** The same box in world metres (the level's origin and `metresPerTile` applied). */
  worldBounds: { minX: number; minZ: number; maxX: number; maxZ: number } | null;
  objectCount: number;
};

function extend(b: LevelSectionBounds | null, x0: number, y0: number, x1: number, y1: number): LevelSectionBounds {
  return b ? { minX: Math.min(b.minX, x0), minY: Math.min(b.minY, y0), maxX: Math.max(b.maxX, x1), maxY: Math.max(b.maxY, y1) } : { minX: x0, minY: y0, maxX: x1, maxY: y1 };
}

function collect(layers: FloorLayer[], acc: { bounds: LevelSectionBounds | null; count: number }): void {
  for (const l of layers) {
    if (l.type === 'group') collect(asLayers(l.layers), acc);
    else if (l.type === 'objectgroup' && Array.isArray(l.objects)) {
      for (const o of l.objects as Array<{ x?: unknown; y?: unknown; width?: unknown; height?: unknown }>) {
        if (!o || typeof o.x !== 'number' || typeof o.y !== 'number') continue;
        const w = typeof o.width === 'number' ? o.width : 0;
        const h = typeof o.height === 'number' ? o.height : 0;
        acc.bounds = extend(acc.bounds, Math.min(o.x, o.x + w), Math.min(o.y, o.y + h), Math.max(o.x, o.x + w), Math.max(o.y, o.y + h));
        acc.count += 1;
      }
    }
  }
}

/** True for a group layer tagged `midnite.section` (a `true` value, or any non-empty text naming it). */
export function isSectionLayer(layer: FloorLayer): boolean {
  if (layer.type !== 'group') return false;
  const v = levelProperties(layer)[GAME_LEVEL_PROPS.section];
  return v === true || (typeof v === 'string' && v !== '');
}

/** `levelSections`: the tagged group layers (nested ones included) with their name and the bounds of what they hold. The name is the tag's text when it has one, else the layer's. */
export function levelSections(level: FloorLevel): LevelSection[] {
  const out: LevelSection[] = [];
  const walk = (layers: FloorLayer[]): void => {
    for (const l of layers) {
      if (l.type !== 'group') continue;
      if (isSectionLayer(l)) {
        const tag = levelProperties(l)[GAME_LEVEL_PROPS.section];
        const acc: { bounds: LevelSectionBounds | null; count: number } = { bounds: null, count: 0 };
        collect(asLayers(l.layers), acc);
        const b = acc.bounds;
        let worldBounds: LevelSection['worldBounds'] = null;
        if (b) {
          const [x0, z0] = levelPixelsToWorld(level, b.minX, b.minY);
          const [x1, z1] = levelPixelsToWorld(level, b.maxX, b.maxY);
          worldBounds = { minX: Math.min(x0, x1), minZ: Math.min(z0, z1), maxX: Math.max(x0, x1), maxZ: Math.max(z0, z1) };
        }
        out.push({ name: typeof tag === 'string' && tag !== '' ? tag : (l.name ?? ''), layer: l, bounds: b, worldBounds, objectCount: acc.count });
      }
      walk(asLayers(l.layers));
    }
  };
  walk(asLayers(level.layers));
  return out;
}

