import { NAV_VIEW_TABS, NAV_VISIBILITY_SETTING_VIEWS, SETTING_SPECS } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import {
  ALL_RAIL_ITEMS,
  CORE_NAV_ITEMS,
  DEFAULT_RAIL_GROUP_ORDER,
  GAMEDEV_NAV_ITEMS,
  moveRailGroup,
  normalizeRailGroupOrder,
  orderRailGroups,
  RAIL_GROUPS,
  railItemTab,
  railSections,
  railActivePath,
  railGroupDropIndex,
  railItemHref,
  railTargetForPath,
  railViewLabel,
} from './nav-groups';
import { isNavItemVisible, RAIL_VIEW_IDS, type NavVisibility } from './nav-visibility';

const labels = (key: string) => RAIL_GROUPS.find((g) => g.key === key)!.items.map((i) => [i.label, i.view]);

describe('the rail groups', () => {
  it('heads the rail with Dashboard', () => {
    expect(CORE_NAV_ITEMS.map((i) => [i.label, i.view])).toEqual([
      ['Dashboard', 'dashboard'],
    ]);
  });

  it('lists the category groups in the requested default order, GameDev trailing', () => {
    expect(RAIL_GROUPS.map((g) => g.title)).toEqual([
      'Workspace',
      'Mind',
      'Agents',
      'Git',
      'Coder',
      'Media',
      'Money',
      'Startup',
      'GameDev',
      'Science',
      'Health',
    ]);
    expect(DEFAULT_RAIL_GROUP_ORDER).toEqual(RAIL_GROUPS.map((g) => g.key));
  });

  it('maps each requested name onto an existing view', () => {
    expect(labels('workspace')).toEqual([
      ['Explorer', 'files'],
      ['Search', 'search'],
      ['Sessions', 'sessions'],
      ['Optimizer', 'optimizer'],
      ['Monitor', 'monitor'],
      ['Guardian', 'vanguard'],
      ['Vault', 'vault'],
    ]);
    expect(labels('mind')).toEqual([
      ['Notes', 'notes'],
      ['Capture', 'capture'],
      ['Knowledge', 'knowledge'],
    ]);
    // Chats and Models were in no requested group: they trail Agents.
    expect(labels('agents')).toEqual([
      ['Agents', 'agents'],
      ['Councils', 'councils'],
      ['Graphs', 'workflows'],
      ['Prompts', 'prompts'],
      ['Chats', 'chats'],
      ['Models', 'models'],
    ]);
    expect(labels('git')).toEqual([
      ['Tasks', 'tasks'],
      ['Timeline', 'graph'],
      ['Actions', 'actions'],
      ['Reviews', 'reviews'],
      ['History', 'history'],
      ['Self-Hosted', 'git-host'],
    ]);
    expect(labels('coder')).toEqual([
      ['Tests', 'tests'],
      ['Database', 'database'],
      ['API Client', 'apiClient'],
    ]);
    expect(labels('media')).toEqual([
      ['Library', 'media'],
      ['Documents', 'media'],
      ['Images', 'media'],
      ['Audio', 'media'],
      ['Video', 'media'],
    ]);
    expect(labels('money')).toEqual([
      ['Overview', 'books'],
      ['Journal', 'books'],
      ['Accounts', 'books'],
      ['Reports', 'books'],
      ['Tax', 'books'],
      ['Import', 'books'],
    ]);
    expect(labels('startup').length).toBe(7);
    expect(labels('startup').every(([, view]) => view === 'startup')).toBe(true);
    expect(RAIL_GROUPS.find((g) => g.key === 'gamedev')!.items).toBe(GAMEDEV_NAV_ITEMS);
    expect(labels('science')).toEqual([
      ['Notebooks', 'science'],
      ['Templates', 'science'],
      ['Reference', 'science'],
    ]);
    expect(labels('health')).toEqual([
      ['Today', 'health'],
      ['Biometrics', 'health'],
      ['Nutrition', 'health'],
      ['Workouts', 'health'],
      ['Progress', 'health'],
    ]);
  });

  it('puts every rail view in exactly one group', () => {
    const views = [...new Set(ALL_RAIL_ITEMS.map((i) => i.view))];
    expect(views).toEqual([...RAIL_VIEW_IDS]);
    const media = ALL_RAIL_ITEMS.filter((i) => i.view === 'media');
    expect(media.map((i) => i.mediaTab)).toEqual(['library', 'doc', 'image', 'audio', 'video']);
    expect(ALL_RAIL_ITEMS.filter((i) => i.view !== 'media' && i.mediaTab !== undefined)).toEqual([]);
  });
});

describe('group order', () => {
  it('is the default for an empty, missing or garbage order', () => {
    expect(normalizeRailGroupOrder([])).toEqual([...DEFAULT_RAIL_GROUP_ORDER]);
    expect(normalizeRailGroupOrder(undefined)).toEqual([...DEFAULT_RAIL_GROUP_ORDER]);
    expect(normalizeRailGroupOrder('git')).toEqual([...DEFAULT_RAIL_GROUP_ORDER]);
  });

  it('keeps known ids in stored order, drops unknown and duplicate ids, and appends missing ones in default order', () => {
    expect(normalizeRailGroupOrder(['media', 'core', 'nope', 'git', 'media', 3])).toEqual([
      'media',
      'git',
      'workspace',
      'mind',
      'agents',
      'coder',
      'money',
      'startup',
      'gamedev',
      'science',
      'health',
    ]);
  });

  it('orders the groups themselves, never their rows', () => {
    const ordered = orderRailGroups(['startup', 'workspace']);
    expect(ordered.slice(0, 2).map((g) => g.key)).toEqual(['startup', 'workspace']);
    expect(ordered[1]!.items).toBe(RAIL_GROUPS[0]!.items);
  });

  it('moves a group to an index, clamped, and ignores an unknown key', () => {
    expect(moveRailGroup([], 'media', 0).slice(0, 2)).toEqual(['media', 'workspace']);
    expect(moveRailGroup([], 'workspace', 99).at(-1)).toBe('workspace');
    expect(moveRailGroup([], 'workspace', -4)[0]).toBe('workspace');
    expect(moveRailGroup([], 'core', 3)).toEqual([...DEFAULT_RAIL_GROUP_ORDER]);
  });

  it('drops a group before or after the section under the pointer, and first when dropped on Core', () => {
    // Default: workspace, mind, agents, git, coder, media, …
    const before = moveRailGroup([], 'media', railGroupDropIndex([], 'media', 'mind', false));
    expect(before.slice(0, 3)).toEqual(['workspace', 'media', 'mind']);
    const after = moveRailGroup([], 'workspace', railGroupDropIndex([], 'workspace', 'git', true));
    expect(after.slice(0, 4)).toEqual(['mind', 'agents', 'git', 'workspace']);
    expect(railGroupDropIndex([], 'git', 'core', true)).toBe(0);
  });
});

describe('rail routes', () => {
  it('links a Media row to its tab and resolves the path back', () => {
    const images = ALL_RAIL_ITEMS.find((i) => i.label === 'Images')!;
    expect(railItemHref(images)).toBe('/media/image');
    expect(railTargetForPath('/media/image')).toEqual({ view: 'media', mediaTab: 'image' });
    expect(railTargetForPath('/tasks')).toEqual({ view: 'tasks' });
    expect(railTargetForPath('/media/not-a-tab')).toEqual({ view: 'graph' });
  });

  it('marks exactly the active Media tab, and other views by their own path', () => {
    expect(railActivePath('media', 'audio')).toBe('/media/audio');
    expect(railActivePath('git-host', 'audio')).toBe('/git-host');
  });

  it('names the Media view "Media" for whole-view labels', () => {
    expect(railViewLabel('media')).toBe('Media');
    expect(railViewLabel('git-host')).toBe('Self-Hosted');
    expect(railViewLabel('landing')).toBeUndefined();
  });
});

describe('rows of tabbed views', () => {
  it('match the per-row switches `shared` declares, under the same names', () => {
    for (const [view, tabs] of Object.entries(NAV_VIEW_TABS)) {
      const rows = ALL_RAIL_ITEMS.filter((item) => item.view === view);
      expect(rows.map(railItemTab), view).toEqual([...tabs]);
      for (const row of rows) {
        const spec = SETTING_SPECS.find((s) => s.key === `navVisibility.${view}/${railItemTab(row)}`);
        expect(spec?.label, row.label).toBe(`Show ${railViewLabel(row.view)} ${row.label} in the sidenav`);
      }
    }
    // A whole view outside that list is one row, and nothing else opens a tab.
    for (const item of ALL_RAIL_ITEMS.filter((i) => !(i.view in NAV_VIEW_TABS))) {
      expect(railItemTab(item), item.label).toBeUndefined();
    }
  });

  it('names whole views in settings as the rail does', () => {
    for (const [view, name] of NAV_VISIBILITY_SETTING_VIEWS) expect(name, view).toBe(railViewLabel(view));
  });
});

describe('railSections', () => {
  const shownIn = (map: NavVisibility) => (items: (typeof ALL_RAIL_ITEMS)[number][]) =>
    items.filter((item) => isNavItemVisible(map, item.view, railItemTab(item)));

  it('drops a group with nothing to show and keeps the rest in the dragged order', () => {
    const map: NavVisibility = { tests: false, database: false, apiClient: false };
    const keys = railSections(['coder', 'git'], shownIn(map)).map((s) => s.key);
    expect(keys).not.toContain('coder');
    expect(keys[0]).toBe('git');
    expect(railSections(['coder', 'git'], shownIn({ tests: false }))[0]!.key).toBe('coder');
  });

  it('drops Media only once every one of its rows is off', () => {
    const one = railSections([], shownIn({ 'media/image': false })).find((s) => s.key === 'media')!;
    expect(one.items.map((i) => i.label)).toEqual(['Library', 'Documents', 'Audio', 'Video']);
    const none = Object.fromEntries(NAV_VIEW_TABS.media.map((tab) => [`media/${tab}`, false]));
    expect(railSections([], shownIn(none)).map((s) => s.key)).not.toContain('media');
  });
});
