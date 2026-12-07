import { describe, expect, it } from 'vitest';

import { GAMEDEV_NAV_ITEMS, RAIL_GROUPS } from './nav-groups';
import { RAIL_VIEW_IDS } from './nav-visibility';

describe('the GameDev rail group', () => {
  it('is its own group after Agents, with Assets and Game Engine, and not part of Media', () => {
    const keys = RAIL_GROUPS.map((g) => g.key);
    expect(keys).toEqual(['workspace', 'git', 'agents', 'gamedev']);
    const group = RAIL_GROUPS.find((g) => g.key === 'gamedev')!;
    expect(group.title).toBe('GameDev');
    expect(group.items).toBe(GAMEDEV_NAV_ITEMS);
    expect(group.items.map((i) => [i.view, i.label])).toEqual([
      ['assets', 'Assets'],
      ['game-engine', 'Game Engine'],
    ]);
    // Media keeps its own row, in the Agents group.
    expect(RAIL_GROUPS.find((g) => g.key === 'agents')!.items.map((i) => i.view)).toContain('media');
    expect(group.items.map((i) => i.view)).not.toContain('media');
  });

  it('lists both views for Settings > Sidebar visibility', () => {
    expect(RAIL_VIEW_IDS).toContain('assets');
    expect(RAIL_VIEW_IDS).toContain('game-engine');
  });
});
