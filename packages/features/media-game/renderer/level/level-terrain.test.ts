// vitest: pure edit-model transitions for the terrain brush (Phase 143 Theme B); no browser capability needed.
import { describe, expect, it } from 'vitest';

import { applyAgentOps } from './level-edit-model';
import { autotileTileCells, type TileLevel } from '@midnite/studio-shared';

import { beginStroke, createEditState, endStroke, paintTerrain, terrainColourAt, terrainSets, undo, type EditLevel } from './level-edit-model';
import { buildBlankLevel } from './new-scene-model';

const wangtiles = Array.from({ length: 16 }, (_, m) => {
  const c = (bit: number) => (m & bit ? 2 : 1);
  return { tileid: m, wangid: [0, c(2), 0, c(4), 0, c(8), 0, c(1)] };
});
const wangset = { name: 'ground', type: 'corner', tile: -1, colors: [{ name: 'dirt', color: '#a1887f', tile: 0, probability: 1 }, { name: 'grass', color: '#4caf50', tile: 15, probability: 1 }], wangtiles };

const level = (sets: unknown[]): EditLevel => {
  const base = buildBlankLevel({ width: 6, height: 5, tilewidth: 16, tileheight: 16, orientation: 'orthogonal', baseLayer: 'ground' });
  const layers = base.layers.map((l) => (l.type === 'tilelayer' ? { ...l, data: new Array(30).fill(1) } : l));
  return { ...base, layers, tilesets: [{ firstgid: 1, name: 'ground', image: 'g.png', columns: 4, tilecount: 16, tilewidth: 16, tileheight: 16, margin: 0, spacing: 0, imagewidth: 64, imageheight: 64, wangsets: sets }] } as EditLevel;
};

describe('terrain brush', () => {
  it('lists the wangsets of every tileset, none for a plain tileset', () => {
    expect(terrainSets(level([wangset]))).toHaveLength(1);
    expect(terrainSets(level([]))).toEqual([]);
  });

  it('B1: a three-cell stroke is one undo step and changes neighbours', () => {
    const s0 = createEditState(level([wangset]));
    const id = s0.level.layers.find((l) => l.type === 'tilelayer')!.id!;
    let s = beginStroke(s0);
    for (const x of [1, 2, 3]) s = paintTerrain(s, id, [{ x, y: 2 }], 0, 2);
    s = endStroke(s);
    const data = s.level.layers.find((l) => l.id === id)!.data!;
    expect(data[2 * 6 + 2]).toBe(16); // the painted middle cell resolves to solid grass
    expect(data[1 * 6 + 2]).not.toBe(1); // the cell above it changed too
    expect(s.past.length).toBe(s0.past.length + 1);
    expect(undo(s).level).toBe(s0.level);
  });

  it('Theme J J2: game_tiles_autotile over a rect equals the brush on the same cells', () => {
    const s0 = createEditState(level([wangset]));
    const id = s0.level.layers.find((l) => l.type === 'tilelayer')!.id!;
    // A differently coloured cell outside the rect and its neighbours: neither path may touch it.
    const seeded = { ...s0, level: { ...s0.level, layers: s0.level.layers.map((l) => (l.id === id ? { ...l, data: l.data!.map((g, i) => (i === 0 ? 16 : g)) } : l)) } } as typeof s0;
    const cells = [];
    for (let y = 1; y < 4; y++) for (let x = 2; x < 5; x++) cells.push({ x, y });
    const brushed = paintTerrain(seeded, id, cells, 0, 2).level.layers.find((l) => l.id === id)!.data!;
    const intent = applyAgentOps(seeded, [{ op: 'tile-autotile', layer: id, wangset: 'ground', color: 'grass', rect: { x: 2, y: 1, width: 3, height: 3 } }], { unit: 'px', entityTypes: [] });
    expect(intent.result.ok).toBe(true);
    const applied = intent.state.level.layers.find((l) => l.id === id)!.data!;
    expect(applied).toEqual(brushed);
    expect(applied[0]).toBe(16);
    const compiled = autotileTileCells(seeded.level as unknown as TileLevel, id, { wangset: 'ground', color: 'grass', rect: { x: 2, y: 1, width: 3, height: 3 } });
    expect(typeof compiled).not.toBe('string');
  });

  it('an unknown set, layer or off-map cell changes nothing', () => {
    const s = createEditState(level([wangset]));
    const id = s.level.layers.find((l) => l.type === 'tilelayer')!.id!;
    expect(paintTerrain(s, id, [{ x: 1, y: 1 }], 5, 2)).toBe(s);
    expect(paintTerrain(s, 999, [{ x: 1, y: 1 }], 0, 2)).toBe(s);
    expect(paintTerrain(s, id, [{ x: -3, y: 40 }], 0, 2)).toBe(s);
  });

  it('Alt-pick reads the colour under a cell', () => {
    const s = createEditState(level([wangset]));
    const id = s.level.layers.find((l) => l.type === 'tilelayer')!.id!;
    expect(terrainColourAt(s, id, { x: 0, y: 0 }, 0)).toBe(1);
    const grass = paintTerrain(s, id, [{ x: 2, y: 2 }], 0, 2);
    expect(terrainColourAt(grass, id, { x: 2, y: 2 }, 0)).toBe(2);
  });
});
