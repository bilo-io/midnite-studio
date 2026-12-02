import { overlayDrawList, OVERLAY_COLOUR, type DiffOverlayItem, type GameEntitySnapshot, type OverlayShape } from '@midnite/studio-shared';

import type { PlanPoint } from './level-edit-model';
import type { GhostLink } from './live/live-model';
import { footprintCorners } from './level-plan';
import { PLAN_COLOURS, themeColour } from './level-plan-draw';
import type { View } from './level-view';

/**
 * What the editor draws over the level besides the objects (Phase 140 Themes E, F and G): collider and trigger
 * shapes, the kit's nav-mesh, and the running game's live ghosts. Everything is in object coordinates (pixels);
 * `toMap` carries a point into the space being drawn (the identity for a plan, the diamond layout for isometric).
 */
export type CanvasExtras = {
  colliders: readonly OverlayShape[];
  triggers: readonly OverlayShape[];
  /** Spawn zones with the label each shows (`traffic ×1.5`). */
  spawners: ReadonlyArray<{ shape: OverlayShape; label: string }>;
  /** The nav-mesh's polygons in object coordinates. */
  nav: ReadonlyArray<readonly PlanPoint[]>;
  ghosts: ReadonlyArray<{ ghost: GameEntitySnapshot; at: PlanPoint }>;
  links: readonly GhostLink[];
  /** The History overlay (Phase 145 Theme C): what changed between a commit and the open level. */
  diff?: readonly DiffOverlayItem[];
  /** Comment pins (Phase 145 Theme D), already placed (a pin on an object sits on it). */
  pins?: ReadonlyArray<{ id: string; at: PlanPoint; resolved: boolean; objectId?: number | undefined }>;
};

export const NO_EXTRAS: CanvasExtras = { colliders: [], triggers: [], spawners: [], nav: [], ghosts: [], links: [] };

export const hasExtras = (x: CanvasExtras | undefined): x is CanvasExtras => !!x && (x.colliders.length > 0 || x.triggers.length > 0 || x.spawners.length > 0 || x.nav.length > 0 || x.ghosts.length > 0 || (x.diff?.length ?? 0) > 0 || (x.pins?.length ?? 0) > 0);

type Mapper = (p: PlanPoint) => PlanPoint;
const IDENTITY: Mapper = (p) => p;

/** Collider tint (the app's warning amber) and trigger tint (the note blue), nav-mesh green: tokens, never literals. */
export const overlayColours = () => ({
  collider: themeColour('health-warn', '#f59e0b'),
  trigger: themeColour('callout-note', '#3b82f6'),
  nav: themeColour('callout-tip', '#22c55e'),
  /** A spawn zone: its plan colour, a lime no other object type uses. */
  spawner: PLAN_COLOURS.spawner!,
  ghost: themeColour('primary', '#6366f1'),
  text: themeColour('foreground', '#e5e7eb'),
});

/** Shapes as a 30% fill with a 1 px stroke. `cellPath` outlines one tile cell (2D maps); a plan has none and skips cells. */
export function drawOverlayShapes(
  ctx: CanvasRenderingContext2D,
  input: { shapes: readonly OverlayShape[]; colour: string; view: View; toMap?: Mapper; cellPath?: (col: number, row: number) => void; fill?: number },
): void {
  const { shapes, colour, view } = input;
  if (shapes.length === 0) return;
  const toMap = input.toMap ?? IDENTITY;
  const px = 1 / view.zoom;
  ctx.fillStyle = colour;
  ctx.strokeStyle = colour;
  ctx.lineWidth = px;
  ctx.setLineDash([]);
  for (const s of shapes) {
    ctx.globalAlpha = input.fill ?? 0.3;
    if (s.kind === 'cell') {
      if (!input.cellPath) continue;
      input.cellPath(s.col, s.row);
      ctx.fill();
      ctx.globalAlpha = 1;
      // A one-way tile reads as dashed: the player can pass up through it.
      if (s.oneWay) ctx.setLineDash([3 * px, 2 * px]);
      ctx.stroke();
      ctx.setLineDash([]);
      continue;
    }
    if (s.kind === 'rect') {
      const corners = footprintCorners({ x: s.x, y: s.y, width: s.width, height: s.height, rotation: s.rotation })?.map(toMap);
      if (!corners) continue;
      ctx.beginPath();
      corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      continue;
    }
    const c = toMap({ x: s.x, y: s.y });
    ctx.beginPath();
    ctx.arc(c.x, c.y, 6 * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** A spawn zone's fill: zones are often kilometres wide and overlap, so they tint the ground instead of covering it. */
export const SPAWNER_FILL = 0.04;

/** Spawn zones as a light tint, each with its `spawns ×density` label inside its first corner (a zone is often far wider than the view, so its centre is rarely on screen). */
export function drawSpawners(ctx: CanvasRenderingContext2D, input: { spawners: CanvasExtras['spawners']; colour: string; view: View; text: string; toMap?: Mapper }): void {
  if (input.spawners.length === 0) return;
  const toMap = input.toMap ?? IDENTITY;
  drawOverlayShapes(ctx, { shapes: input.spawners.map((s) => s.shape), colour: input.colour, view: input.view, toMap, fill: SPAWNER_FILL });
  const px = 1 / input.view.zoom;
  ctx.font = `${11 * px}px sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = input.text;
  for (const { shape, label } of input.spawners) {
    if (shape.kind === 'cell') continue;
    const corners = shape.kind === 'rect' ? footprintCorners({ x: shape.x, y: shape.y, width: shape.width, height: shape.height, rotation: shape.rotation })?.map(toMap) : [toMap({ x: shape.x, y: shape.y })];
    if (!corners?.length) continue;
    ctx.fillText(label, corners[0]!.x + 4 * px, corners[0]!.y + 4 * px);
  }
  ctx.textBaseline = 'alphabetic';
}

/** The nav-mesh's polygons: a 1 px outline over a 15% fill. */
export function drawNav(ctx: CanvasRenderingContext2D, input: { polygons: ReadonlyArray<readonly PlanPoint[]>; colour: string; view: View; toMap?: Mapper }): void {
  const toMap = input.toMap ?? IDENTITY;
  ctx.strokeStyle = input.colour;
  ctx.fillStyle = input.colour;
  ctx.lineWidth = 1 / input.view.zoom;
  ctx.setLineDash([]);
  for (const poly of input.polygons) {
    if (poly.length < 2) continue;
    ctx.beginPath();
    poly.map(toMap).forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.closePath();
    ctx.globalAlpha = 0.15;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
  }
}

/** The ghost's label letter: the first character of its type. */
export const ghostInitial = (ghost: Pick<GameEntitySnapshot, 'type'>): string => (ghost.type.charAt(0) || '?').toUpperCase();

/**
 * Live ghosts (Theme E): a hollow circle in the primary colour at 70% alpha with the type's initial, and a thin dashed
 * connector from the authored position to the live one so drift is visible. A dead entity is drawn at 30%.
 */
export function drawGhosts(ctx: CanvasRenderingContext2D, input: { ghosts: CanvasExtras['ghosts']; links: readonly GhostLink[]; view: View; colour: string; toMap?: Mapper }): void {
  const toMap = input.toMap ?? IDENTITY;
  const px = 1 / input.view.zoom;
  ctx.strokeStyle = input.colour;
  ctx.fillStyle = input.colour;
  ctx.lineWidth = px;
  ctx.globalAlpha = 0.7;
  ctx.setLineDash([4 * px, 3 * px]);
  for (const l of input.links) {
    const a = toMap(l.from), b = toMap(l.to);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.lineWidth = 1.5 * px;
  ctx.font = `${10 * px}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { ghost, at } of input.ghosts) {
    const c = toMap(at);
    ctx.globalAlpha = ghost.alive ? 0.7 : 0.3;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 8 * px, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillText(ghostInitial(ghost), c.x, c.y);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha = 1;
}

/** Draw every enabled layer, bottom to top: nav, colliders, triggers, spawners, ghosts. */
export function drawExtras(ctx: CanvasRenderingContext2D, input: { extras: CanvasExtras; view: View; text?: string; toMap?: Mapper; cellPath?: (col: number, row: number) => void }): void {
  const { extras, view } = input;
  const colours = overlayColours();
  const base = { view, ...(input.toMap ? { toMap: input.toMap } : {}) };
  if (extras.nav.length) drawNav(ctx, { ...base, polygons: extras.nav, colour: colours.nav });
  const cell = input.cellPath ? { cellPath: input.cellPath } : {};
  drawOverlayShapes(ctx, { ...base, ...cell, shapes: extras.colliders, colour: colours.collider });
  drawOverlayShapes(ctx, { ...base, ...cell, shapes: extras.triggers, colour: colours.trigger });
  drawSpawners(ctx, { ...base, spawners: extras.spawners, colour: colours.spawner, text: input.text ?? colours.text });
  if (extras.ghosts.length) drawGhosts(ctx, { ...base, ghosts: extras.ghosts, links: extras.links, colour: colours.ghost });
  if (extras.diff?.length) drawDiffOverlay(ctx, { ...base, items: extras.diff });
  if (extras.pins?.length) drawPins(ctx, { ...base, pins: extras.pins, colour: themeColour('primary', '#6366f1') });
}

/** Half the side of a diff box, in screen pixels. */
const DIFF_HALF = 8;

/**
 * The History overlay: a box per changed object, stroked in its kind's colour and dash (`OVERLAY_DASH`, so the
 * kinds differ without colour), a 25% fill for the added and the removed ghost, and an arrow from where a moved object was.
 */
export function drawDiffOverlay(ctx: CanvasRenderingContext2D, input: { items: readonly DiffOverlayItem[]; view: View; toMap?: Mapper }): void {
  if (input.items.length === 0) return;
  const toMap = input.toMap ?? IDENTITY;
  const px = 1 / input.view.zoom;
  ctx.lineWidth = 1.5 * px;
  for (const op of overlayDrawList(input.items)) {
    const c = OVERLAY_COLOUR[op.kind];
    const colour = themeColour(c.token, c.fallback);
    ctx.strokeStyle = colour;
    ctx.fillStyle = colour;
    ctx.setLineDash(op.dash.map((d) => d * px));
    const a = toMap({ x: op.x, y: op.y });
    if (op.shape === 'arrow' && op.toX !== undefined && op.toY !== undefined) {
      const b = toMap({ x: op.toX, y: op.toY });
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - 8 * px * Math.cos(angle - 0.4), b.y - 8 * px * Math.sin(angle - 0.4));
      ctx.lineTo(b.x - 8 * px * Math.cos(angle + 0.4), b.y - 8 * px * Math.sin(angle + 0.4));
      ctx.closePath();
      ctx.fill();
      continue;
    }
    const h = DIFF_HALF * px;
    ctx.globalAlpha = op.kind === 'added' || op.kind === 'removed' ? 0.25 : 0.1;
    ctx.fillRect(a.x - h, a.y - h, 2 * h, 2 * h);
    ctx.globalAlpha = 1;
    ctx.strokeRect(a.x - h, a.y - h, 2 * h, 2 * h);
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

/** Comment pins: a filled disc with a speech tail mark; a resolved pin (shown on request) is hollow and faint. */
export function drawPins(ctx: CanvasRenderingContext2D, input: { pins: NonNullable<CanvasExtras['pins']>; view: View; colour: string; toMap?: Mapper }): void {
  const toMap = input.toMap ?? IDENTITY;
  const px = 1 / input.view.zoom;
  ctx.setLineDash([]);
  ctx.lineWidth = 1.5 * px;
  ctx.strokeStyle = input.colour;
  ctx.fillStyle = input.colour;
  for (const pin of input.pins) {
    const c = toMap(pin.at);
    ctx.globalAlpha = pin.resolved ? 0.4 : 1;
    ctx.beginPath();
    ctx.arc(c.x, c.y - 10 * px, 6 * px, 0, Math.PI * 2);
    if (pin.resolved) ctx.stroke();
    else ctx.fill();
    ctx.beginPath();
    ctx.moveTo(c.x - 3 * px, c.y - 5 * px);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(c.x + 3 * px, c.y - 5 * px);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** The Measure tool's ruler (Phase 145 Theme F): a line with end ticks and a label at its midpoint, sized in screen pixels. */
export function drawMeasure(
  ctx: CanvasRenderingContext2D,
  { from, to, label, view, colour, text, toMap }: { from: PlanPoint; to: PlanPoint; label: string; view: View; colour: string; text: string; toMap?: (p: PlanPoint) => PlanPoint },
): void {
  const a = toMap ? toMap(from) : from, b = toMap ? toMap(to) : to;
  const px = 1 / view.zoom;
  ctx.save();
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = 2 * px;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  for (const p of [a, b]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5 * px, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.font = `${12 * px}px sans-serif`;
  ctx.textAlign = 'center';
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 8 * px;
  const w = ctx.measureText(label).width;
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(mx - w / 2 - 4 * px, my - 12 * px, w + 8 * px, 16 * px);
  ctx.fillStyle = text;
  ctx.fillText(label, mx, my);
  ctx.restore();
}

/** The scatter brush's circle (Phase 139 Theme H) at `at` (object coordinates), `radius` in the same units. */
export function drawBrush(
  ctx: CanvasRenderingContext2D,
  { at, radius, view, outline, toMap }: { at: PlanPoint; radius: number; view: View; outline: string; toMap?: (p: PlanPoint) => PlanPoint },
): void {
  const c = toMap ? toMap(at) : at;
  ctx.save();
  ctx.lineWidth = 1.5 / view.zoom;
  ctx.strokeStyle = outline;
  ctx.fillStyle = 'rgba(99,102,241,0.12)';
  ctx.beginPath();
  ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
