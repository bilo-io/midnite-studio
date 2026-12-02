// vitest/node: pure data checks — no browser capability needed.
import { describe, expect, it } from 'vitest';

import { COMPANION_SETTING_KEYS, COMPANION_SETTING_SPECS, type CompanionSettingSpec } from '../companion';
import { SETTING_EXEMPT, SETTING_PAGE_ONLY, SETTING_SPECS } from './index';
import { COMPANION_PAGE_SETTING_SPECS } from './pages/companion';
import {
  composeSettingSpecs,
  defineSetting,
  settingEnum,
  settingParentKey,
  settingSpecProblems,
  type SettingSectionIndex,
  type SettingSpec,
  type SettingSpecCore,
} from './setting-spec';

const SECTIONS: SettingSectionIndex = { terminal: [{ id: 'appearance' }], sidebar: [{ id: 'sidenav' }] };

const FIXTURES: readonly SettingSpec[] = [
  defineSetting({ key: 'fxBool', label: 'Bool', help: 'A switch.', page: 'terminal', value: { kind: 'bool' }, default: true }),
  defineSetting({
    key: 'fxEnum',
    label: 'Enum',
    help: 'A choice.',
    page: 'terminal',
    section: 'appearance',
    value: settingEnum({ a: 'Alpha', b: 'Beta' }),
    default: 'a',
  }),
  defineSetting({
    key: 'fxNumber',
    label: 'Number',
    help: 'A slider.',
    page: 'terminal',
    value: { kind: 'number', min: 9, max: 20, step: 1, spokenUnit: 'px' },
    default: 12,
  }),
  defineSetting({ key: 'fxText', label: 'Text', help: 'A field.', page: 'terminal', value: { kind: 'text', max: 10, nullable: true }, default: null }),
  defineSetting({ key: 'fxList', label: 'List', help: 'Pills.', page: 'terminal', value: { kind: 'list', min: 1 }, default: ['x'] }),
  defineSetting({
    key: 'navVisibility.fx',
    label: 'Sub-key',
    help: 'A leaf of a map.',
    page: 'sidebar',
    section: 'sidenav',
    value: { kind: 'bool' },
    default: true,
  }),
  defineSetting({ key: 'fxOrphan', label: 'Orphan', help: 'No page.', page: null, noControl: true, value: { kind: 'bool' }, default: false }),
];

describe('SettingSpec', () => {
  it.each(FIXTURES.map((spec) => [spec.key, spec] as const))('%s is a sound spec', (_key, spec) => {
    expect(settingSpecProblems(spec, SECTIONS)).toEqual([]);
  });

  it('rejects an unknown page', () => {
    const spec = { ...FIXTURES[0]!, page: 'nowhere' } as unknown as SettingSpec;
    expect(settingSpecProblems(spec, SECTIONS).join()).toMatch(/unknown page "nowhere"/);
  });

  it('rejects an unknown section slug', () => {
    const spec = { ...FIXTURES[1]!, section: 'not-a-section' };
    expect(settingSpecProblems(spec, SECTIONS).join()).toMatch(/unknown section "not-a-section"/);
  });

  it('rejects a number spec whose default is outside its range', () => {
    const spec = { ...FIXTURES[2]!, default: 40 };
    expect(settingSpecProblems(spec, SECTIONS).join()).toMatch(/default 40 is outside 9–20/);
  });

  it('rejects an enum default that is not one of its values, and a null default on a non-nullable kind', () => {
    expect(settingSpecProblems({ ...FIXTURES[1]!, default: 'c' }).join()).toMatch(/not one of its values/);
    expect(settingSpecProblems({ ...FIXTURES[0]!, default: null }).join()).toMatch(/not nullable/);
  });

  it('rejects a page-less spec unless it is noControl', () => {
    const { noControl: _drop, ...spec } = FIXTURES[6]!;
    expect(settingSpecProblems(spec).join()).toMatch(/must be noControl/);
  });

  it('words a default read-back from the value kind', () => {
    expect(FIXTURES[0]!.readBack(false)).toBe('Bool is off.');
    expect(FIXTURES[1]!.readBack('b')).toBe('Enum is Beta.');
    expect(FIXTURES[2]!.readBack(14)).toBe('Number is 14 pixels.');
    const ms = defineSetting({ key: 'fxMs', label: 'Delay', help: 'A delay.', page: 'terminal', value: { kind: 'number', min: 0, max: 600_000, step: 1000, spokenUnit: 'ms' }, default: 0 });
    expect(ms.readBack(120_000)).toBe('Delay is 2 minutes.');
    expect(ms.readBack(30_000)).toBe('Delay is 30 seconds.');
  });

  it('composes groups and refuses a duplicate key', () => {
    expect(composeSettingSpecs(FIXTURES.slice(0, 2), FIXTURES.slice(2)).length).toBe(FIXTURES.length);
    expect(() => composeSettingSpecs(FIXTURES, [FIXTURES[0]!])).toThrow(/duplicate setting spec "fxBool"/);
  });

  it("keeps Phase 109's CompanionSettingSpec a SettingSpecCore, so its rows are reused unedited", () => {
    const asCore: SettingSpecCore = COMPANION_SETTING_SPECS.companionVolume satisfies CompanionSettingSpec<'companionVolume'>;
    expect(asCore.key).toBe('companionVolume');
  });
});

describe('the Studio registry', () => {
  it('every Studio-owned spec is sound (sections are checked against the frame in app)', () => {
    expect(SETTING_SPECS.flatMap((spec) => settingSpecProblems(spec))).toEqual([]);
  });

  it('has no key twice across specs, page-only rows and exemptions', () => {
    const keys = [...SETTING_SPECS, ...SETTING_PAGE_ONLY, ...SETTING_EXEMPT].map((row) => row.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('never exempts a key that also has a spec or a page-only row under it', () => {
    const described = new Set([...SETTING_SPECS, ...SETTING_PAGE_ONLY].map((row) => settingParentKey(row.key)));
    expect(SETTING_EXEMPT.filter((row) => described.has(row.key))).toEqual([]);
  });

  it("re-uses every Phase 109 companion row unchanged, adding only placement", () => {
    expect(COMPANION_PAGE_SETTING_SPECS.map((spec) => spec.key)).toEqual([...COMPANION_SETTING_KEYS]);
    for (const spec of COMPANION_PAGE_SETTING_SPECS) {
      const original = COMPANION_SETTING_SPECS[spec.key as keyof typeof COMPANION_SETTING_SPECS];
      expect(spec).toMatchObject({ ...original, page: 'companion', storage: 'companion' });
      expect(spec.readBack).toBe(original.readBack);
    }
  });

  it('gives no never-tier spec an example phrase', () => {
    for (const spec of SETTING_SPECS) {
      if (spec.tier === 'never') expect(spec.example, spec.key).toBeNull();
    }
  });
});
