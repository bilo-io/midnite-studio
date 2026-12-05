import { describe, expect, it } from 'vitest';

import { resolveMenuAlign } from './menu-align';

describe('resolveMenuAlign', () => {
  it('start-aligns when the panel fits to the right of the trigger start', () => {
    expect(resolveMenuAlign({ left: 100, right: 180 }, 1440)).toBe('start');
  });

  it('end-aligns a trigger near the right edge (the sessions "All endings" case)', () => {
    expect(resolveMenuAlign({ left: 1160, right: 1268 }, 1440)).toBe('end');
  });

  it('start-aligns when neither edge fits, rather than opening off the left side', () => {
    expect(resolveMenuAlign({ left: 50, right: 120 }, 200)).toBe('start');
  });

  it('start-aligns on an exact fit', () => {
    expect(resolveMenuAlign({ left: 152, right: 200 }, 440)).toBe('start');
  });
});
