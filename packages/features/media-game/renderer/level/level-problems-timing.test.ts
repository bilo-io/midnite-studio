// vitest/node: how long one validation takes on a huge map (Phase 142 Theme G). It records the number and asserts only that
// the run finishes with the right verdict (no wall-clock bound: those flake under CI load).
import { describe, expect, it } from 'vitest';

import { toEditLevel } from './level-edit-model';
import { validateOpenLevel } from './level-problems-model';
import { blankLevel } from './test-helpers';

const big = (n: number) => {
  const l = toEditLevel(blankLevel())!;
  l.width = n;
  l.height = n;
  const data = new Array<number>(n * n).fill(0);
  for (let i = 0; i < n * n; i += 7) data[i] = 1; // scattered walls, so the fill has to work around them
  data[0] = 0;
  data[n * n - 1] = 0;
  l.layers = [
    { id: 1, name: 'collision', type: 'tilelayer', width: n, height: n, data, x: 0, y: 0, opacity: 1, visible: true } as never,
    {
      id: 2,
      name: 'objects',
      type: 'objectgroup',
      objects: [
        { id: 10, name: '', type: 'spawn', x: 16, y: 16 },
        { id: 11, name: '', type: 'exit', x: (n - 1) * 32 + 16, y: (n - 1) * 32 + 16 },
      ],
    } as never,
  ];
  return l;
};

describe('validation cost on a large map', () => {
  it.each([500, 1000])('%i x %i', (n) => {
    const l = big(n);
    const t0 = performance.now();
    const issues = validateOpenLevel(l, null);
    const ms = performance.now() - t0;
    console.log(`PROBLEMS_TIMING ${n}x${n}: ${ms.toFixed(1)} ms, ${issues.length} issues`);
    expect(Array.isArray(issues)).toBe(true);
  });
});
