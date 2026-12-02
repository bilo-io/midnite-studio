import type { LevelDiff } from './game-level-diff';

/**
 * The History overlay (Phase 145 Theme C): a level diff as draw items. Green added, red removed (a dashed ghost),
 * amber moved (dash-dot, with an arrow from the old place), blue changed (long dashes). The kind decides the stroke
 * so the overlay still reads without colour. Pure: the editor's canvas turns the list into strokes.
 */
export type OverlayKind = 'added' | 'removed' | 'moved' | 'changed';

export type DiffOverlayItem = { kind: OverlayKind; id: number; label: string; x: number; y: number; from?: { x: number; y: number } };

/** Stroke dash in screen pixels (divided by zoom when drawn). Solid is `[]`. */
export const OVERLAY_DASH: Record<OverlayKind, readonly number[]> = { added: [], removed: [4, 3], moved: [6, 2, 1, 2], changed: [8, 3] };
/** Theme tokens with a fallback each; the draw layer resolves them. */
export const OVERLAY_COLOUR: Record<OverlayKind, { token: string; fallback: string }> = {
  added: { token: 'callout-tip', fallback: '#22c55e' },
  removed: { token: 'destructive', fallback: '#ef4444' },
  moved: { token: 'health-warn', fallback: '#f59e0b' },
  changed: { token: 'callout-note', fallback: '#3b82f6' },
};

/** The diff `diffLevels(commit, current)` as items placed in the current level's space (removed ones at their old place). */
export function diffOverlayItems(diff: LevelDiff): DiffOverlayItem[] {
  const label = (o: { name: string; type: string; id: number }): string => o.name || o.type || `#${o.id}`;
  return [
    ...diff.objects.added.map((o): DiffOverlayItem => ({ kind: 'added', id: o.id, label: label(o), x: o.x, y: o.y })),
    ...diff.objects.removed.map((o): DiffOverlayItem => ({ kind: 'removed', id: o.id, label: label(o), x: o.x, y: o.y })),
    ...diff.objects.moved.map((o): DiffOverlayItem => ({ kind: 'moved', id: o.id, label: label(o), x: o.to.x, y: o.to.y, from: o.from })),
    ...diff.objects.changed.map((o): DiffOverlayItem => ({ kind: 'changed', id: o.id, label: label(o), x: o.x, y: o.y })),
  ];
}

export type OverlayOp = { kind: OverlayKind; shape: 'box' | 'arrow'; dash: readonly number[]; x: number; y: number; toX?: number; toY?: number };

/** The strokes for the items: a box each, and an arrow from the old place of a moved one. */
export function overlayDrawList(items: readonly DiffOverlayItem[]): OverlayOp[] {
  const ops: OverlayOp[] = [];
  for (const i of items) {
    ops.push({ kind: i.kind, shape: 'box', dash: OVERLAY_DASH[i.kind], x: i.x, y: i.y });
    if (i.kind === 'moved' && i.from) ops.push({ kind: 'moved', shape: 'arrow', dash: OVERLAY_DASH.moved, x: i.from.x, y: i.from.y, toX: i.x, toY: i.y });
  }
  return ops;
}
