import { describe, expect, it } from 'vitest';

import { APP_MODULES, MODULE_HOST_IDS, RETIRED_APP_ALIASES, RETIRED_APP_IDS } from '@midnite/studio-shared/modules';

import {
  APPS,
  APP_IDS,
  BUNDLE_APP_IDS,
  LEGACY_APP_HOSTS,
  LEGACY_BUNDLE_APP_IDS,
  LEGACY_BUNDLE_NAMES,
  SECTION_ORDER,
  appById,
  studioHosts,
  tileIdFor,
} from './catalog';

describe('the 12-app catalog (Phase 124 Theme F, Midnite Git Phase 119 H)', () => {
  it('lists twelve apps, in one section, with none of the merged apps as a tile', () => {
    expect(APP_IDS).toHaveLength(12);
    expect(SECTION_ORDER).toEqual(['suite']);
    expect(APPS.every((a) => a.section === 'suite')).toBe(true);
    for (const id of RETIRED_APP_IDS) expect(APP_IDS as readonly string[]).not.toContain(id);
  });

  it('gives every host the modules `APP_MODULES` names, its own first', () => {
    for (const host of MODULE_HOST_IDS) {
      // Studio composes every module but its tile lists only its own.
      const expected = host === 'studio' ? ['studio'] : APP_MODULES[host];
      expect(appById(host).modules.map((m) => m.id)).toEqual(expected);
    }
    expect(appById('health').modules.map((m) => m.id)).toEqual(['health']);
  });

  it('flattens each app\'s features from its modules, with unique ids', () => {
    for (const app of APPS) {
      if (app.modules.length > 0) expect(app.features).toEqual(app.modules.flatMap((m) => m.features));
      expect(new Set(app.features.map((f) => f.id)).size).toBe(app.features.length);
    }
  });

  it('launches Accountant and Simulator, opening Accountant on the books view', () => {
    const module = (app: Parameters<typeof appById>[0], id: string) => appById(app).modules.find((m) => m.id === id)!;
    expect(module('money', 'accountant').comingSoon).toBeUndefined();
    expect(module('money', 'accountant').home).toEqual({ kind: 'view', view: 'books' });
    expect(appById('money').modules.some((m) => m.comingSoon)).toBe(false);
    expect(module('science', 'simulator').comingSoon).toBeUndefined();
    expect(appById('money').comingSoon).toBeUndefined();
    expect(appById('science').comingSoon).toBeUndefined();
    expect(module('money', 'money').comingSoon).toBeUndefined();
  });

  it('launches Startup with its own module and the Accountant', () => {
    expect(appById('startup').comingSoon).toBeUndefined();
    expect(appById('startup').modules.map((m) => m.id)).toEqual(['startup', 'accountant']);
  });

  it("lands Startup's tile and features on Studio's Startup view, one tab each", () => {
    const startup = appById('startup').modules.find((m) => m.id === 'startup')!;
    expect(appById('startup').home).toEqual({ kind: 'view', view: 'startup', tab: 'roadmap' });
    expect(startup.home).toEqual({ kind: 'view', view: 'startup', tab: 'roadmap' });
    expect(Object.fromEntries(startup.features.map((f) => [f.id, f.target]))).toEqual({
      roadmap: { kind: 'view', view: 'startup', tab: 'roadmap' },
      costs: { kind: 'view', view: 'startup', tab: 'runway' },
      erp: { kind: 'view', view: 'startup', tab: 'invoices' },
    });
  });

  it('launches Health, with no coming-soon app left', () => {
    expect(appById('health').comingSoon).toBeUndefined();
    expect(appById('health').modules.some((m) => m.comingSoon)).toBe(false);
  });

  it('folds each absorbed app\'s tagline and vision into its module', () => {
    for (const id of RETIRED_APP_IDS) {
      // Gamer was renamed GameDev, not folded into a host: there is no vision to carry.
      if (id === 'gamer') continue;
      const { app, module } = RETIRED_APP_ALIASES[id];
      const found = appById(app).modules.find((m) => m.id === module);
      expect(found?.vision, id).toBeTruthy();
      expect(found?.features.length, id).toBeGreaterThan(0);
    }
  });
});

describe('retired ids', () => {
  it('mirrors the shared aliases', () => {
    expect(LEGACY_APP_HOSTS).toEqual(RETIRED_APP_ALIASES);
    expect(Object.keys(LEGACY_APP_HOSTS).sort()).toEqual([...RETIRED_APP_IDS].sort());
  });

  it('keeps bundles for the six that still build, keyed apart from the tiles', () => {
    expect([...LEGACY_BUNDLE_APP_IDS].sort()).toEqual(
      RETIRED_APP_IDS.filter((id) => id !== 'accountant' && id !== 'simulator').sort(),
    );
    expect(Object.keys(LEGACY_BUNDLE_NAMES).sort()).toEqual([...LEGACY_BUNDLE_APP_IDS].sort());
    expect(BUNDLE_APP_IDS).toHaveLength(APP_IDS.length + LEGACY_BUNDLE_APP_IDS.length);
  });

  it('resolves a retired id to the tile that carries it', () => {
    expect(tileIdFor('coder')).toBe('agents');
    expect(tileIdFor('vault')).toBe('vanguard');
    expect(tileIdFor('capture')).toBe('mind');
    expect(tileIdFor('gamedev')).toBe('gamedev');
    expect(tileIdFor('toString')).toBeNull();
    expect(tileIdFor('nope')).toBeNull();
  });
});

describe('Midnite Git (Phase 119 Theme H)', () => {
  it('is a suite app that runs in Studio and lands on its own rail tabs', () => {
    const git = appById('git');
    expect(git.section).toBe('suite');
    expect(git.runsIn).toBe('studio');
    expect(git.modules).toEqual([]);
    expect(git.home).toEqual({ kind: 'git', view: 'git-host' });
    expect(git.features.map((f) => f.target)).toEqual([
      { kind: 'git', view: 'git-host' },
      { kind: 'git', view: 'git-mirrors' },
      { kind: 'git', view: 'git-runners' },
    ]);
    expect(BUNDLE_APP_IDS).toContain('git');
  });
});

describe('studioHostable', () => {
  it('marks exactly the apps whose views Studio does not mount', () => {
    const unhostable = APPS.filter((a) => !studioHosts(a)).map((a) => a.id);
    expect(unhostable.sort()).toEqual(['health', 'science']);
  });

  it('defaults to hostable, and Startup stays hostable', () => {
    expect(studioHosts(appById('startup'))).toBe(true);
    expect(studioHosts(appById('studio'))).toBe(true);
  });
});
