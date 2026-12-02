// vitest: the canvas overlay draw list (Phase 140 Themes E and F): E2 dashed connector, collider and trigger shapes.
import { describe, expect, it } from 'vitest';

import { drawExtras, drawGhosts, drawOverlayShapes, ghostInitial, hasExtras, NO_EXTRAS } from './level-overlay-draw';

function recorder() {
  const calls: Array<[string, ...unknown[]]> = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get: (t, key: string) => (key in t ? t[key] : (...args: unknown[]) => void calls.push([key, ...args])),
    set: (t, key: string, value) => {
      t[key] = value;
      calls.push([`set ${key}`, value]);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}
const view = { x: 0, y: 0, zoom: 1 };

describe('drawGhosts', () => {
  it('E2 draws a dashed connector from the authored position to the live one, then the ghost', () => {
    const { ctx, calls } = recorder();
    drawGhosts(ctx, {
      view,
      colour: '#123456',
      links: [{ id: 3, ref: { layerId: 1, objectId: 3 }, from: { x: 10, y: 10 }, to: { x: 50, y: 40 } }],
      ghosts: [{ ghost: { id: 3, type: 'enemy', x: 50, y: 40, alive: true }, at: { x: 50, y: 40 } }],
    });
    const dashOn = calls.findIndex((c) => c[0] === 'setLineDash' && Array.isArray(c[1]) && (c[1] as number[]).length > 0);
    const line = calls.findIndex((c) => c[0] === 'lineTo' && c[1] === 50 && c[2] === 40);
    expect(dashOn).toBeGreaterThanOrEqual(0);
    expect(line).toBeGreaterThan(dashOn);
    expect(calls.some((c) => c[0] === 'moveTo' && c[1] === 10 && c[2] === 10)).toBe(true);
    expect(calls.find((c) => c[0] === 'fillText')![1]).toBe('E');
  });
  it('takes the type initial', () => {
    expect(ghostInitial({ type: 'goblin' })).toBe('G');
    expect(ghostInitial({ type: '' })).toBe('?');
  });
});

describe('drawOverlayShapes', () => {
  it('fills at 30% with a 1 px stroke and dashes a one-way cell', () => {
    const { ctx, calls } = recorder();
    let cells = 0;
    drawOverlayShapes(ctx, {
      view,
      colour: '#f59e0b',
      cellPath: () => void (cells += 1),
      shapes: [
        { kind: 'cell', col: 0, row: 0, oneWay: false },
        { kind: 'cell', col: 1, row: 0, oneWay: true },
        { kind: 'rect', objectId: 1, type: 'prop', x: 0, y: 0, width: 10, height: 10, rotation: 0 },
      ],
    });
    expect(cells).toBe(2);
    expect(calls.filter((c) => c[0] === 'set globalAlpha').map((c) => c[1])).toContain(0.3);
    expect(calls.some((c) => c[0] === 'setLineDash' && (c[1] as number[]).length === 2)).toBe(true);
    expect(calls.filter((c) => c[0] === 'fill').length).toBe(3);
  });
  it('skips cells when nothing outlines them (a plan has no tile grid)', () => {
    const { ctx, calls } = recorder();
    drawOverlayShapes(ctx, { view, colour: '#fff', shapes: [{ kind: 'cell', col: 0, row: 0, oneWay: false }] });
    expect(calls.some((c) => c[0] === 'fill')).toBe(false);
  });
});

describe('extras', () => {
  it('hasExtras is false for nothing and drawExtras draws nothing then', () => {
    expect(hasExtras(NO_EXTRAS)).toBe(false);
    expect(hasExtras(undefined)).toBe(false);
    const { ctx, calls } = recorder();
    drawExtras(ctx, { extras: NO_EXTRAS, view });
    expect(calls.filter((c) => c[0] === 'fill' || c[0] === 'stroke')).toEqual([]);
  });
});

describe('History overlay and pins (Phase 145 Themes C and D)', () => {
  it('C4 sets a different dash per kind and draws the moved arrow', () => {
    const { ctx, calls } = recorder();
    drawExtras(ctx, {
      view,
      extras: {
        ...NO_EXTRAS,
        diff: [
          { kind: 'added', id: 1, label: 'a', x: 10, y: 10 },
          { kind: 'removed', id: 2, label: 'b', x: 20, y: 20 },
          { kind: 'moved', id: 3, label: 'c', x: 40, y: 40, from: { x: 30, y: 30 } },
          { kind: 'changed', id: 4, label: 'd', x: 50, y: 50 },
        ],
      },
    });
    const dashes = calls.filter((c) => c[0] === 'setLineDash').map((c) => (c[1] as number[]).join(','));
    expect(dashes).toContain('4,3');
    expect(dashes).toContain('6,2,1,2');
    expect(dashes).toContain('8,3');
    expect(dashes).toContain('');
    expect(calls.some((c) => c[0] === 'lineTo' && c[1] === 40 && c[2] === 40)).toBe(true);
  });
  it('counts diff items and pins as extras, and a plain level as none', () => {
    expect(hasExtras(NO_EXTRAS)).toBe(false);
    expect(hasExtras({ ...NO_EXTRAS, diff: [{ kind: 'added', id: 1, label: 'a', x: 0, y: 0 }] })).toBe(true);
    expect(hasExtras({ ...NO_EXTRAS, pins: [{ id: 'p', at: { x: 0, y: 0 }, resolved: false }] })).toBe(true);
  });
  it('draws a resolved pin hollow and faint', () => {
    const { ctx, calls } = recorder();
    drawExtras(ctx, { view, extras: { ...NO_EXTRAS, pins: [{ id: 'p', at: { x: 5, y: 5 }, resolved: true }] } });
    expect(calls.some((c) => c[0] === 'set globalAlpha' && c[1] === 0.4)).toBe(true);
    expect(calls.some((c) => c[0] === 'fill')).toBe(false);
  });
});
