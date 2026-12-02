/**
 * Link visualisation (Phase 142 Theme D): the draw list for the arrows between linked objects. Pure over the level,
 * so the Floorplan, the 2D tile view and the 3D view share one set of rules (which links, which are selected, which
 * dangle) and only the geometry differs.
 */
import { objectCentre, type EditLevel, type LevelObject, type ObjectRef, type PlanPoint } from './level-edit-model';
import { levelLinks } from './level-links';

/** `'all'` draws every link (the selection's bold and labelled, the rest faint); `'selected'` only the selection's. */
export type LinkMode = 'all' | 'selected';

/** One link, resolved: `to` is `null` when the target no longer exists (a dangling link). */
export type LinkEdge = { from: ObjectRef; field: string; targetId: number; to: ObjectRef | null; selected: boolean };

const key = (r: ObjectRef): string => `${r.layerId}:${r.objectId}`;

/** The links to draw, in level order. An end hidden in the outliner drops the link; a dangling link keeps its source. */
export function linkEdges(level: EditLevel, input: { mode: LinkMode; selected: readonly ObjectRef[]; hidden?: ReadonlySet<string> }): LinkEdge[] {
  const chosen = new Set(input.selected.map(key));
  const owner = new Map<number, ObjectRef>();
  for (const layer of level.layers) for (const o of layer.objects ?? []) if (!owner.has(o.id)) owner.set(o.id, { layerId: layer.id ?? 0, objectId: o.id });
  const out: LinkEdge[] = [];
  for (const l of levelLinks(level)) {
    const to = owner.get(l.to) ?? null;
    if (input.hidden?.has(key(l.from)) || (to && input.hidden?.has(key(to)))) continue;
    const selected = chosen.has(key(l.from)) || (to !== null && chosen.has(key(to)));
    if (input.mode === 'selected' && !selected) continue;
    out.push({ from: l.from, field: l.field, targetId: l.to, to, selected });
  }
  return out;
}

/** A link in plan space: a quadratic curve `start` to `end` bowed through `control`, or a stub for a dangling link. */
export type LinkCurve = { edge: LinkEdge; start: PlanPoint; end: PlanPoint; control: PlanPoint; dangling: boolean };

/** How far a link bows away from the straight line, as a fraction of its length. */
export const LINK_BOW = 0.22;
/** A dangling link's stub, in screen pixels. */
export const STUB_PX = 28;

/** Every object's centre by `layerId:objectId`, built once per draw rather than searched per link. */
function centres(level: EditLevel): Map<string, PlanPoint> {
  const out = new Map<string, PlanPoint>();
  for (const layer of level.layers) for (const o of layer.objects ?? []) out.set(`${layer.id ?? 0}:${o.id}`, objectCentre(o as LevelObject));
  return out;
}

/** The plan's draw list: one curve per link, a stub (`px` metres per screen pixel long) for a dangling one. */
export function planLinkCurves(level: EditLevel, input: { mode: LinkMode; selected: readonly ObjectRef[]; hidden?: ReadonlySet<string>; px?: number }): LinkCurve[] {
  const px = input.px ?? 1;
  const out: LinkCurve[] = [];
  const at = centres(level);
  for (const edge of linkEdges(level, input)) {
    const start = at.get(key(edge.from));
    if (!start) continue;
    const target = edge.to ? (at.get(key(edge.to)) ?? null) : null;
    if (!target) {
      const reach = (STUB_PX * px) / Math.SQRT2;
      const end = { x: start.x + reach, y: start.y - reach };
      out.push({ edge, start, end, control: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }, dangling: true });
      continue;
    }
    const dx = target.x - start.x, dy = target.y - start.y;
    out.push({ edge, start, end: target, control: { x: start.x + dx / 2 - dy * LINK_BOW, y: start.y + dy / 2 + dx * LINK_BOW }, dangling: false });
  }
  return out;
}

/** The point at `t` on a quadratic curve. */
export function curveAt(c: Pick<LinkCurve, 'start' | 'end' | 'control'>, t: number): PlanPoint {
  const u = 1 - t;
  return { x: u * u * c.start.x + 2 * u * t * c.control.x + t * t * c.end.x, y: u * u * c.start.y + 2 * u * t * c.control.y + t * t * c.end.y };
}

/** The direction the curve is heading at its end, radians (for the arrowhead). */
export function endAngle(c: Pick<LinkCurve, 'end' | 'control'>): number {
  return Math.atan2(c.end.y - c.control.y, c.end.x - c.control.x);
}

/** A 3D link: points along an arc in world metres (`[x, y, z]`), lifted in the middle. */
export type LinkArc3d = { edge: LinkEdge; points: Array<[number, number, number]>; mid: [number, number, number]; dangling: boolean };

/** The 3D view's arcs, from the world items' positions (metres). */
export function linkArcs3d(
  level: EditLevel,
  items: ReadonlyArray<{ sel: ObjectRef; position: readonly [number, number, number]; size: readonly [number, number, number] }>,
  input: { mode: LinkMode; selected: readonly ObjectRef[]; hidden?: ReadonlySet<string>; segments?: number },
): LinkArc3d[] {
  const at = new Map<string, [number, number, number]>();
  for (const it of items) at.set(key(it.sel), [it.position[0], it.position[1] + Math.max(0.5, it.size[1]), it.position[2]]);
  const n = Math.max(2, input.segments ?? 16);
  const out: LinkArc3d[] = [];
  for (const edge of linkEdges(level, input)) {
    const a = at.get(key(edge.from));
    if (!a) continue;
    const b = edge.to ? (at.get(key(edge.to)) ?? null) : null;
    if (!b) {
      const end: [number, number, number] = [a[0], a[1] + 2, a[2]];
      out.push({ edge, points: [a, end], mid: end, dangling: true });
      continue;
    }
    const lift = Math.max(0.5, Math.hypot(b[0] - a[0], b[2] - a[2]) * LINK_BOW * 2);
    const points: Array<[number, number, number]> = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      points.push([a[0] * u + b[0] * t, a[1] * u + b[1] * t + 4 * t * u * lift, a[2] * u + b[2] * t]);
    }
    out.push({ edge, points, mid: points[Math.floor(n / 2)]!, dangling: false });
  }
  return out;
}
