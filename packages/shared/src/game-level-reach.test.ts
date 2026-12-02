import { describe, expect, it } from 'vitest';

import { exitReachable, type ReachGrid } from './game-level-reach';

/** Rows of '#' (solid) and '.' (empty) as a grid. */
function grid(rows: string[]): ReachGrid {
  const width = rows[0]!.length;
  return { width, height: rows.length, solid: Uint8Array.from(rows.join('').split('').map((c) => (c === '#' ? 1 : 0))) };
}
const tile = { w: 10, h: 10 };
const at = (x: number, y: number) => ({ x: x * 10 + 5, y: y * 10 + 5 });

describe('exitReachable', () => {
  it('top-down fill is blocked by a closed wall and cleared by a gap', () => {
    expect(exitReachable(grid(['..#..', '..#..']), tile, at(0, 0), [at(4, 0)], { movement: 'top-down' })).toBe('unreachable');
    expect(exitReachable(grid(['..#..', '.....']), tile, at(0, 0), [at(4, 0)], { movement: 'top-down' })).toBe('reachable');
  });

  it('a platformer jumps a wall of jumpTiles and not one cell more', () => {
    const wall = (n: number) => {
      const rows = Array.from({ length: 6 }, () => '.....');
      for (let i = 0; i < n; i++) rows[4 - i] = rows[4 - i]!.slice(0, 2) + '#' + rows[4 - i]!.slice(3);
      rows[5] = '#####';
      return grid(rows);
    };
    expect(exitReachable(wall(3), tile, at(0, 4), [at(4, 4)], { movement: 'platformer', jumpTiles: 3 })).toBe('reachable');
    expect(exitReachable(wall(4), tile, at(0, 4), [at(4, 4)], { movement: 'platformer', jumpTiles: 3 })).toBe('unreachable');
  });

  it('reports too large beyond the cell budget and skips with no exits', () => {
    expect(exitReachable({ width: 1001, height: 1000, solid: new Uint8Array(0) }, tile, at(0, 0), [at(1, 0)], { movement: 'top-down' })).toBe('too-large');
    expect(exitReachable(grid(['..']), tile, at(0, 0), [], { movement: 'top-down' })).toBe('skipped');
  });
});
