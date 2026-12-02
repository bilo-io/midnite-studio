/**
 * The review layers drawn in the 3D view (Phase 145 Themes C, D, F): the History diff, comment pins and the Measure
 * ruler, as world-metre data. Pure, no three: the 2D models (`diffOverlayItems`, `pinPosition`, `measure`) decide
 * what is drawn and this only places it. `level-review-view.tsx` turns it into meshes and lines.
 */
import { levelPixelsToWorld, OVERLAY_DASH, type DiffOverlayItem, type OverlayKind } from '@midnite/studio-shared';

import type { EditLevel, PlanPoint } from '../level-edit-model';
import type { WorldItem } from './level-world';

type V3 = [number, number, number];
type HeightAt = (x: number, z: number) => number;
type PlanScale = Pick<EditLevel, 'tilewidth' | 'tileheight' | 'properties'>;

/** A removed object has no box in the open level: its ghost is this big, metres. */
export const GHOST_SIZE = 1.2;
/** One dash unit of {@link OVERLAY_DASH} (screen px in 2D) in metres, so the kinds keep their rhythm in 3D. */
export const DASH_METRES = 0.12;

export type DiffBox3d = {
  key: string;
  kind: OverlayKind;
  /** Centre of the box, metres. */
  position: V3;
  size: V3;
  yaw: number;
  /** `[dash, gap]` metres; `null` is a solid stroke. */
  dash: readonly [number, number] | null;
  /** Filled at 25% for the added and the removed ghost (as in 2D); the others stay outlined. */
  filled: boolean;
};
export type DiffArrow3d = { key: string; from: V3; to: V3 };

/** The overlay stroke as three's dashed-line sizes: solid `[]` is `null`, the rest keep their dash:gap ratio. */
export function dashMetres(kind: OverlayKind): readonly [number, number] | null {
  const d = OVERLAY_DASH[kind];
  return d.length < 2 ? null : [d[0]! * DASH_METRES, d[1]! * DASH_METRES];
}

/**
 * The diff as boxes in the 3D scene. An object still in the open level takes its drawn box; a removed one is a
 * {@link GHOST_SIZE} cube at its old place on the ground. A moved object also gets an arrow from where it was.
 */
export function diffBoxes3d(items: readonly DiffOverlayItem[], world: readonly WorldItem[], level: PlanScale, heightAt: HeightAt): { boxes: DiffBox3d[]; arrows: DiffArrow3d[] } {
  const byId = new Map<number, WorldItem>();
  for (const w of world) byId.set(w.sel.objectId, w);
  const boxes: DiffBox3d[] = [];
  const arrows: DiffArrow3d[] = [];
  const ground = (p: PlanPoint): V3 => {
    const [x, z] = levelPixelsToWorld(level, p.x, p.y);
    return [x, heightAt(x, z), z];
  };
  for (const i of items) {
    const key = `${i.kind}:${i.id}`;
    const it = i.kind === 'removed' ? undefined : byId.get(i.id);
    let box: DiffBox3d;
    if (it && it.kind !== 'path') {
      const size: V3 = [Math.max(it.size[0], 0.05), Math.max(it.size[1], 0.05), Math.max(it.size[2], 0.05)];
      box = { key, kind: i.kind, position: [it.position[0], it.position[1] + size[1] / 2, it.position[2]], size, yaw: it.yaw, dash: dashMetres(i.kind), filled: false };
    } else {
      const g = ground(i);
      box = { key, kind: i.kind, position: [g[0], g[1] + GHOST_SIZE / 2, g[2]], size: [GHOST_SIZE, GHOST_SIZE, GHOST_SIZE], yaw: 0, dash: dashMetres(i.kind), filled: false };
    }
    box.filled = i.kind === 'added' || i.kind === 'removed';
    boxes.push(box);
    if (i.kind === 'moved' && i.from) {
      const a = ground(i.from);
      arrows.push({ key, from: [a[0], a[1] + box.size[1] / 2, a[2]], to: box.position });
    }
  }
  return { boxes, arrows };
}

export type Pin3d = { id: string; position: V3; resolved: boolean };

/** A pin's marker tip, metres: on its object's top when it follows one still drawn, else on the ground. */
export function pinMarkers3d(pins: ReadonlyArray<{ id: string; at: PlanPoint; resolved: boolean; objectId?: number | undefined }>, world: readonly WorldItem[], level: PlanScale, heightAt: HeightAt): Pin3d[] {
  const byId = new Map<number, WorldItem>();
  for (const w of world) byId.set(w.sel.objectId, w);
  return pins.map((p) => {
    const [x, z] = levelPixelsToWorld(level, p.at.x, p.at.y);
    const it = p.objectId === undefined ? undefined : byId.get(p.objectId);
    const y = it ? it.position[1] + it.size[1] : heightAt(x, z);
    return { id: p.id, position: [x, y, z], resolved: p.resolved };
  });
}

/** Pin markers keep a steady apparent size: this many metres per metre of distance to the camera, clamped. */
export const PIN_SCALE_PER_METRE = 0.035;
export const pinScale = (distance: number): number => Math.min(40, Math.max(0.4, distance * PIN_SCALE_PER_METRE));

export type Ruler3d = { from: PlanPoint; to: PlanPoint; fromH?: number | undefined; toH?: number | undefined };

/** The ruler's two ends in the scene, metres: each at the ground height the pointer hit (flat ground when none). */
export function rulerEnds(r: Ruler3d, level: PlanScale, heightAt: HeightAt): { a: V3; b: V3 } {
  const end = (p: PlanPoint, h: number | undefined): V3 => {
    const [x, z] = levelPixelsToWorld(level, p.x, p.y);
    return [x, h ?? heightAt(x, z), z];
  };
  return { a: end(r.from, r.fromH), b: end(r.to, r.toH) };
}

/** The ruler as a polyline laid on the ground (a straight chord would dive under a hill), a little above it. */
export function rulerPath(a: V3, b: V3, heightAt: HeightAt, lift = 0.08, stepMetres = 2): V3[] {
  const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const n = Math.min(96, Math.max(1, Math.ceil(length / stepMetres)));
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t;
    out.push(i === 0 ? [a[0], a[1] + lift, a[2]] : i === n ? [b[0], b[1] + lift, b[2]] : [x, heightAt(x, z) + lift, z]);
  }
  return out;
}

/** A world distance, metres, between the ruler's ends: the straight 3D one and the horizontal one it projects to. */
export function rulerDistances(a: V3, b: V3): { straight: number; horizontal: number; rise: number } {
  const horizontal = Math.hypot(b[0] - a[0], b[2] - a[2]);
  return { straight: Math.hypot(horizontal, b[1] - a[1]), horizontal, rise: b[1] - a[1] };
}
