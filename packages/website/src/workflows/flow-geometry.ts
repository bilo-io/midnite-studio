import type { FlowEdge, FlowLayout, FlowNode, FlowSide, NodeBox } from './data/agentic-workflows';

export type Pt = [number, number];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  round: boolean;
}

export interface EdgeGeometry {
  /** Path drawn (ends short of the target so the arrowhead sits on the border). */
  d: string;
  /** Arrowhead triangle. */
  arrow: string;
  /** Rough length, for packet speed. */
  length: number;
}

const ARROW = 10;
const NORMAL: Record<FlowSide, Pt> = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };

export function boxOf(node: FlowNode, b: NodeBox): Box {
  const round = node.shape === 'circle' || node.shape === 'ring';
  const r = b.r ?? 50;
  return { x: b.x, y: b.y, w: b.w ?? (round ? r * 2 : 180), h: b.h ?? (round ? r * 2 : 56), r, round };
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const len = (v: Pt) => Math.hypot(v[0], v[1]) || 1;
const unit = (v: Pt): Pt => [v[0] / len(v), v[1] / len(v)];
const fmt = (p: Pt) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

/** Which side of `a` faces `p`, weighted by the box's proportions. */
function facing(a: Box, p: Pt): FlowSide {
  const dx = p[0] - a.x;
  const dy = p[1] - a.y;
  if (Math.abs(dy) / (a.h / 2) >= Math.abs(dx) / (a.w / 2)) return dy > 0 ? 'bottom' : 'top';
  return dx > 0 ? 'right' : 'left';
}

function sidePoint(a: Box, side: FlowSide, offset = 0): Pt {
  if (a.round) {
    // Slide along the rim: rotate off the side's normal by offset × 90°, toward +x or +y as a box would.
    const n = NORMAL[side];
    const t: Pt = side === 'left' || side === 'right' ? [0, 1] : [1, 0];
    const c = Math.cos((offset * Math.PI) / 2);
    const s = Math.sin((offset * Math.PI) / 2);
    return [a.x + (n[0] * c + t[0] * s) * a.r, a.y + (n[1] * c + t[1] * s) * a.r];
  }
  switch (side) {
    case 'top':
      return [a.x + offset * a.w, a.y - a.h / 2];
    case 'bottom':
      return [a.x + offset * a.w, a.y + a.h / 2];
    case 'left':
      return [a.x - a.w / 2, a.y + offset * a.h];
    case 'right':
      return [a.x + a.w / 2, a.y + offset * a.h];
  }
}

/** Anchor on `a` facing `toward`: a fixed side if given, else the circle rim or the facing side. */
function anchor(a: Box, toward: Pt, side?: FlowSide, offset?: number): { p: Pt; n: Pt } {
  if (side) return { p: sidePoint(a, side, offset), n: NORMAL[side] };
  if (a.round) {
    const u = unit(sub(toward, [a.x, a.y]));
    return { p: [a.x + u[0] * a.r, a.y + u[1] * a.r], n: u };
  }
  const s = facing(a, toward);
  return { p: sidePoint(a, s, offset), n: NORMAL[s] };
}

function arrowHead(tip: Pt, from: Pt): { tip: Pt; base: Pt; poly: string } {
  const u = unit(sub(tip, from));
  const base: Pt = [tip[0] - u[0] * ARROW, tip[1] - u[1] * ARROW];
  const w = ARROW * 0.5;
  const l: Pt = [base[0] - u[1] * w, base[1] + u[0] * w];
  const r: Pt = [base[0] + u[1] * w, base[1] - u[0] * w];
  return { tip, base, poly: `${fmt(tip)} ${fmt(l)} ${fmt(r)}` };
}

export function edgeGeometry(edge: FlowEdge, a: Box, b: Box): EdgeGeometry {
  const ca: Pt = [a.x, a.y];
  const cb: Pt = [b.x, b.y];

  // Explicit cubic route.
  if (edge.c1 && edge.c2) {
    const s = anchor(a, edge.c1, edge.fromSide, edge.fromOffset).p;
    const e = anchor(b, edge.c2, edge.toSide, edge.toOffset).p;
    const head = arrowHead(e, edge.c2);
    return {
      d: `M${fmt(s)} C${fmt(edge.c1)} ${fmt(edge.c2)} ${fmt(head.base)}`,
      arrow: head.poly,
      length: len(sub(edge.c1, s)) + len(sub(edge.c2, edge.c1)) + len(sub(e, edge.c2)),
    };
  }

  // Bowed edge: a quadratic through a control point pushed sideways.
  if (edge.bend) {
    const dir = unit(sub(cb, ca));
    const mid: Pt = [(ca[0] + cb[0]) / 2 - dir[1] * edge.bend * 2, (ca[1] + cb[1]) / 2 + dir[0] * edge.bend * 2];
    const s = anchor(a, mid, edge.fromSide, edge.fromOffset).p;
    const e = anchor(b, mid, edge.toSide, edge.toOffset).p;
    const head = arrowHead(e, mid);
    return { d: `M${fmt(s)} Q${fmt(mid)} ${fmt(head.base)}`, arrow: head.poly, length: len(sub(mid, s)) + len(sub(e, mid)) };
  }

  const sa = anchor(a, cb, edge.fromSide, edge.fromOffset);
  const sb = anchor(b, ca, edge.toSide, edge.toOffset);

  // Circles without fixed sides: straight rim to rim.
  if ((a.round || b.round) && !edge.fromSide && !edge.toSide) {
    const head = arrowHead(sb.p, sa.p);
    return { d: `M${fmt(sa.p)} L${fmt(head.base)}`, arrow: head.poly, length: len(sub(sb.p, sa.p)) };
  }

  // Side to side: a cubic leaving and entering along each side's normal.
  const dist = len(sub(sb.p, sa.p));
  // At least 28 units of lead, but never past halfway, or a short gap doubles back on itself.
  const k = Math.min(Math.max(28, dist * 0.42), dist * 0.5);
  const c1: Pt = [sa.p[0] + sa.n[0] * k, sa.p[1] + sa.n[1] * k];
  const c2: Pt = [sb.p[0] + sb.n[0] * k, sb.p[1] + sb.n[1] * k];
  const head = arrowHead(sb.p, c2);
  return { d: `M${fmt(sa.p)} C${fmt(c1)} ${fmt(c2)} ${fmt(head.base)}`, arrow: head.poly, length: dist * 1.15 };
}

/** The layout's edge with its per-layout overrides applied. */
export function routedEdge(edge: FlowEdge, layout: FlowLayout): FlowEdge {
  const o = layout.edges?.[`${edge.from}>${edge.to}`];
  return o ? { ...edge, ...o } : edge;
}
