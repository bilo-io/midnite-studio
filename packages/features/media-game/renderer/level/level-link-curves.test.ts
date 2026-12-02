// vitest/node: Phase 142 Theme D — the link draw list (which curves, which selected, dangling stubs) and its drawing.
import { describe, expect, it } from 'vitest';

import { addLayer, addObject, createEditState, setPropertyOn, type EditLevel, type EditState, type ObjectRef } from './level-edit-model';
import { curveAt, linkArcs3d, linkEdges, planLinkCurves, STUB_PX } from './level-link-curves';
import { drawLinks } from './level-plan-draw';
import { buildBlankLevel } from './new-scene-model';

function fixture(): { level: EditLevel; refs: ObjectRef[]; s: EditState } {
  let s = createEditState(buildBlankLevel({ width: 20, height: 20, tilewidth: 32, tileheight: 32, orientation: 'orthogonal', baseLayer: null }));
  s = addLayer(s, 'object', 'o');
  const layerId = s.activeLayerId!;
  [0, 100, 200].forEach((x) => (s = addObject(s, layerId, { type: 'prop', x, y: 0 })));
  const ids = s.level.layers.find((l) => l.id === layerId)!.objects!.map((o) => o.id);
  const refs = ids.map((objectId) => ({ layerId, objectId }));
  // 0 -> 1 (door), 1 -> 2 (target)
  s = setPropertyOn(s, [refs[0]!], 'door', { name: 'door', type: 'object', value: ids[1]! });
  s = setPropertyOn(s, [refs[1]!], 'target', { name: 'target', type: 'object', value: ids[2]! });
  return { level: s.level as EditLevel, refs, s };
}

describe('link draw list', () => {
  it('D1: all draws one curve per link, selected only the selection\'s', () => {
    const { level, refs } = fixture();
    expect(planLinkCurves(level, { mode: 'all', selected: [] })).toHaveLength(2);
    const sel = planLinkCurves(level, { mode: 'selected', selected: [refs[0]!] });
    expect(sel).toHaveLength(1);
    expect(sel[0]!.edge.field).toBe('door');
    // The target end counts as selected too.
    expect(planLinkCurves(level, { mode: 'selected', selected: [refs[2]!] }).map((c) => c.edge.field)).toEqual(['target']);
    const all = planLinkCurves(level, { mode: 'all', selected: [refs[0]!] });
    expect(all.map((c) => c.edge.selected)).toEqual([true, false]);
  });
  it('a curve bows off the straight line and runs centre to centre', () => {
    const { level, refs } = fixture();
    const c = planLinkCurves(level, { mode: 'all', selected: [] })[0]!;
    expect(c.dangling).toBe(false);
    expect(curveAt(c, 0)).toEqual(c.start);
    expect(curveAt(c, 1)).toEqual(c.end);
    expect(c.control.y).not.toBe((c.start.y + c.end.y) / 2);
    expect(c.edge.to).toEqual(refs[1]);
  });
  it('D2: a dangling link draws a stub of fixed screen length', () => {
    const { s, refs } = fixture();
    const broken = setPropertyOn(s, [refs[0]!], 'door', { name: 'door', type: 'object', value: 9999 }).level as EditLevel;
    const stub = planLinkCurves(broken, { mode: 'all', selected: [], px: 0.5 }).find((c) => c.edge.field === 'door')!;
    expect(stub.dangling).toBe(true);
    expect(stub.edge.to).toBeNull();
    expect(Math.hypot(stub.end.x - stub.start.x, stub.end.y - stub.start.y)).toBeCloseTo(STUB_PX * 0.5, 5);
  });
  it('an object hidden in the outliner drops its links', () => {
    const { level, refs } = fixture();
    const hidden = new Set([`${refs[1]!.layerId}:${refs[1]!.objectId}`]);
    expect(linkEdges(level, { mode: 'all', selected: [], hidden })).toHaveLength(0);
  });
  it('a level with no links draws nothing', () => {
    const level = buildBlankLevel({ width: 4, height: 4, tilewidth: 32, tileheight: 32, orientation: 'orthogonal', baseLayer: null }) as EditLevel;
    expect(planLinkCurves(level, { mode: 'all', selected: [] })).toEqual([]);
  });
  it('3D arcs follow the world items, lifted in the middle', () => {
    const { level, refs } = fixture();
    const items = refs.map((sel, i) => ({ sel, position: [i * 3, 0, 0] as [number, number, number], size: [1, 1, 1] as [number, number, number] }));
    const arcs = linkArcs3d(level, items, { mode: 'all', selected: [refs[0]!] });
    expect(arcs).toHaveLength(2);
    const a = arcs[0]!;
    expect(a.points[0]![0]).toBe(0);
    expect(a.points[a.points.length - 1]![0]).toBe(3);
    expect(a.mid[1]).toBeGreaterThan(a.points[0]![1]);
  });
});

describe('drawLinks', () => {
  it('strokes each curve, bold for the selection, and labels only the selected ones', () => {
    const { level, refs } = fixture();
    const widths: number[] = [];
    const labels: string[] = [];
    let lineWidth = 0;
    const ctx = new Proxy({}, {
      get: (_t, prop: string) => {
        if (prop === 'stroke') return () => widths.push(lineWidth);
        if (prop === 'fillText') return (t: string) => labels.push(t);
        return () => undefined;
      },
      set: (_t, prop: string, v: unknown) => { if (prop === 'lineWidth') lineWidth = Number(v); return true; },
    }) as unknown as CanvasRenderingContext2D;
    drawLinks(ctx, { level, view: { x: 0, y: 0, zoom: 1 }, mode: 'all', selected: [refs[0]!], text: '#fff' });
    expect(widths).toEqual([1.25, 2.5]);
    expect(labels).toEqual(['door']);
  });
});
