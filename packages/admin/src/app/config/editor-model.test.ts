import { defaultRemoteConfigDraft, validateDraft } from '@midnite/studio-shared/admin-config';
import { describe, expect, it } from 'vitest';

import {
  addCustomFlag,
  errorsUnder,
  groupedFlagKeys,
  isoToUtcInput,
  newBanner,
  newCreative,
  removeFlag,
  setFlag,
  utcInputToIso,
  weightShare,
} from './editor-model';

describe('flags', () => {
  it('groups every built-in key by prefix', () => {
    const groups = groupedFlagKeys(defaultRemoteConfigDraft().flags);
    expect(groups.app).toContain('app:studio');
    expect(groups.module.length).toBeGreaterThan(0);
    expect(groups.feature).toContain('feature:councils.pro');
    expect(groups.other).toEqual(['auth.required']);
  });

  it('sets, adds and removes a flag without touching the others', () => {
    const draft = defaultRemoteConfigDraft();
    const off = setFlag(draft, 'module:capture', { enabled: false });
    expect(off.flags['module:capture']).toEqual({ enabled: false, minTier: 'free' });
    expect(draft.flags['module:capture']?.enabled).toBe(true);

    const added = addCustomFlag(off, ' feature:beta-x ');
    expect('draft' in added && added.draft.flags['feature:beta-x']).toEqual({ enabled: true, minTier: 'free' });
    expect(addCustomFlag(off, 'module:capture')).toEqual({ error: 'module:capture already exists' });
    expect('error' in addCustomFlag(off, 'Bad Key')).toBe(true);
    if ('draft' in added) expect(removeFlag(added.draft, 'feature:beta-x').flags['feature:beta-x']).toBeUndefined();
  });
});

describe('UTC date-time inputs', () => {
  it('round-trips through the datetime-local value as UTC', () => {
    expect(isoToUtcInput('2026-12-24T18:30:00.000Z')).toBe('2026-12-24T18:30');
    expect(utcInputToIso('2026-12-24T18:30')).toBe('2026-12-24T18:30:00.000Z');
    expect(utcInputToIso('2026-12-24T18:30:15')).toBe('2026-12-24T18:30:15.000Z');
    expect(utcInputToIso('')).toBeNull();
    expect(utcInputToIso('2026-13-40T99:99')).toBeNull();
    expect(isoToUtcInput('nope')).toBe('');
  });
});

describe('new items', () => {
  it('a new banner is valid, starts on the next hour and runs a week', () => {
    const banner = newBanner(new Date('2026-12-19T12:34:56Z'), 'b');
    expect(banner.startsAt).toBe('2026-12-19T13:00:00.000Z');
    expect(banner.endsAt).toBe('2026-12-26T13:00:00.000Z');
    expect(validateDraft({ ...defaultRemoteConfigDraft(), banners: [banner] }).ok).toBe(true);
  });

  it('a new creative needs an image before it validates', () => {
    const base = defaultRemoteConfigDraft();
    const creative = newCreative('c');
    const result = validateDraft({ ...base, ads: { ...base.ads, creatives: [creative] } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(errorsUnder(result.errors, 'ads.creatives.0'))).toContain('imageUrl');
    expect(validateDraft({ ...base, ads: { ...base.ads, creatives: [{ ...creative, imageUrl: '/media/config/x.png' }] } }).ok).toBe(true);
  });

  it('weightShare is a share of the total weight', () => {
    const creatives = [{ ...newCreative('a'), weight: 1 }, { ...newCreative('b'), weight: 3 }];
    expect(weightShare(creatives, 0)).toBe(25);
    expect(weightShare(creatives, 1)).toBe(75);
    expect(weightShare([], 0)).toBe(0);
  });
});

describe('errorsUnder', () => {
  it('takes the prefix off and keeps only that subtree', () => {
    expect(errorsUnder({ 'banners.0.title': 'a', 'banners.10.id': 'b', 'ads.maxPerDay': 'c', banners: 'd' }, 'banners.0')).toEqual({ title: 'a' });
    expect(errorsUnder({ banners: 'd' }, 'banners')).toEqual({ '': 'd' });
  });
});
