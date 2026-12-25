import { describe, expect, it } from 'vitest';

import {
  isNavItemShown,
  isNavViewShown,
  NAV_VIEW_TABS,
  parseNavVisibility,
  setNavItemShown,
  setNavViewShown,
  type NavVisibility,
} from './view';
import { SIDEBAR_SETTING_SPECS } from '../settings/pages/sidebar';

const shownTabs = (map: NavVisibility) => NAV_VIEW_TABS.media.filter((tab) => isNavItemShown(map, 'media', tab));

describe('nav visibility', () => {
  it('keeps a saved "Media hidden" hiding every media row', () => {
    const saved = parseNavVisibility({ media: false });
    expect(shownTabs(saved)).toEqual([]);
    expect(isNavViewShown(saved, 'media')).toBe(false);
  });

  it('drops unknown keys and non-booleans, and keeps known per-item ones', () => {
    expect(
      parseNavVisibility({ 'media/image': false, 'media/nope': false, 'notes/x': false, bogus: false, 'media/doc': 'no' }),
    ).toEqual({ 'media/image': false });
    expect(parseNavVisibility('media')).toEqual({});
    expect(parseNavVisibility({ projects: false })).toEqual({ tasks: false });
  });

  it('hides one row alone, and the view only once every row is off', () => {
    let map = setNavItemShown({}, 'media', 'image', false);
    expect(shownTabs(map)).toEqual(['library', 'doc', 'audio', 'video']);
    expect(isNavViewShown(map, 'media')).toBe(true);
    for (const tab of NAV_VIEW_TABS.media) map = setNavItemShown(map, 'media', tab, false);
    expect(isNavViewShown(map, 'media')).toBe(false);
  });

  it('shows just the one row when a wholly hidden view gets a row back', () => {
    expect(shownTabs(setNavItemShown({ media: false }, 'media', 'audio', true))).toEqual(['audio']);
  });

  it('keeps per-row choices across hiding and showing the whole view', () => {
    const map = setNavViewShown(setNavViewShown({ 'media/doc': false }, 'media', false), 'media', true);
    expect(map).toEqual({ 'media/doc': false });
  });

  it('showing a view with every row off shows them all', () => {
    let map: NavVisibility = {};
    for (const tab of NAV_VIEW_TABS.media) map = setNavItemShown(map, 'media', tab, false);
    expect(setNavViewShown(map, 'media', true)).toEqual({});
  });
});

describe('nav settings', () => {
  it('has one setting per tab row, and keeps the whole-view keys for voice and MCP', () => {
    const keys = new Map(SIDEBAR_SETTING_SPECS.map((spec) => [spec.key, spec]));
    for (const [view, tabs] of Object.entries(NAV_VIEW_TABS)) {
      expect(keys.get(`navVisibility.${view}`)?.noControl, view).toBe(true);
      for (const tab of tabs) expect(keys.has(`navVisibility.${view}/${tab}`), `${view}/${tab}`).toBe(true);
    }
    expect(keys.get('navVisibility.media/image')?.label).toBe('Show Media Images in the sidenav');
  });
});
