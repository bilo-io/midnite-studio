// vitest/node: opening a level whose Tiled orientation the editor cannot hold (Phase 143 Theme I).
import { describe, expect, it } from 'vitest';

import { openLevelFrom, UNSUPPORTED_ORIENTATION_MESSAGE } from './level-store';

const fixture = (orientation: string) => ({
  level: { type: 'map', orientation, infinite: false, width: 2, height: 2, tilewidth: 64, tileheight: 32, layers: [], tilesets: [] },
  issues: [{ path: 'orientation', message: 'Invalid enum value. Expected \'orthogonal\' | \'isometric\'' }],
  images: {},
});

describe('unsupported orientations', () => {
  it.each(['staggered', 'hexagonal'])('I3: a %s map opens unreadable with the plain message', (orientation) => {
    const open = openLevelFrom('scene', fixture(orientation) as never);
    expect(open.unreadable).toBe(true);
    expect(open.issues).toEqual([UNSUPPORTED_ORIENTATION_MESSAGE]);
    expect(UNSUPPORTED_ORIENTATION_MESSAGE).toBe('Staggered and hexagonal maps are not supported yet.');
  });

  it('an orthogonal or isometric map is unaffected', () => {
    for (const orientation of ['orthogonal', 'isometric']) {
      const open = openLevelFrom('scene', { ...fixture(orientation), issues: [] } as never);
      expect(open.unreadable).toBe(false);
      expect(open.issues).toEqual([]);
    }
  });
});
