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
  railActivePath,
  railGroupDropIndex,
  railItemHref,
  railTargetForPath,
  railViewLabel,
} from './nav-groups';
import { RAIL_VIEW_IDS } from './nav-visibility';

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
      'Browser',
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
    ]);
    expect(labels('health')).toEqual([
      ['Today', 'health'],
      ['Biometrics', 'health'],
      ['Nutrition', 'health'],
      ['Workouts', 'health'],
      ['Progress', 'health'],
    ]);
    expect(labels('browser')).toEqual([['Browser', 'browser']]);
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
      'browser',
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
