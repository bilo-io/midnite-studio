import { describe, expect, it } from 'vitest';

import {
  defaultRemoteConfigDraft,
  diffRemoteConfig,
  draftFromConfig,
  isEmptyDiff,
  publishedBody,
  sniffImageType,
  validateDraft,
  type RemoteConfigDraft,
} from './admin-config';
import { MIDNITE_APP_IDS } from './midnite-link';
import { RemoteConfigSchema, type Banner } from './remote-config';
import { MIDNITE_SERVER_ORIGIN } from './server-origin';

const banner = (over: Partial<Banner> = {}): Banner => ({
  id: 'b1',
  preset: 'announcement',
  title: 'Hello',
  body: '',
  cta: null,
  imageUrl: null,
  startsAt: '2026-12-01T00:00:00Z',
  endsAt: '2026-12-31T00:00:00Z',
  audience: { tiers: [], anonymous: true, apps: ['studio'] },
  priority: 0,
  dismissible: true,
  ...over,
});

describe('defaultRemoteConfigDraft', () => {
  it('carries a flag for every launcher app, plus modules, features and auth.required', () => {
    const draft = defaultRemoteConfigDraft();
    for (const id of MIDNITE_APP_IDS) expect(draft.flags[`app:${id}`]).toEqual({ enabled: true, minTier: 'free' });
    expect(draft.flags['auth.required']).toEqual({ enabled: false, minTier: 'free' });
    expect(draft.flags['feature:councils.pro']?.minTier).toBe('pro');
    expect(validateDraft(draft).ok).toBe(true);
  });
});

describe('validateDraft', () => {
  it('reports field-level errors keyed by path', () => {
    const draft = { ...defaultRemoteConfigDraft(), banners: [banner({ title: '' })] };
    const result = validateDraft(draft);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors)).toContain('banners.0.title');
  });

  it('refuses an end before the start, a foreign image host and a bad flag key', () => {
    const draft = {
      ...defaultRemoteConfigDraft(),
      flags: { 'nope:x': { enabled: true, minTier: 'free' } },
      banners: [banner({ endsAt: '2026-11-01T00:00:00Z', imageUrl: 'https://evil.example/x.png' })],
    };
    const result = validateDraft(draft);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors['banners.0.endsAt']).toMatch(/after/);
      expect(result.errors['banners.0.imageUrl']).toBeDefined();
      expect(Object.keys(result.errors).some((k) => k.startsWith('flags'))).toBe(true);
    }
  });

  it('refuses duplicate banner and creative ids', () => {
    const base = defaultRemoteConfigDraft();
    const creative = { id: 'c', title: 'T', body: '', imageUrl: '/x.png', cta: { label: 'Go', href: 'https://x.test' }, weight: 1 };
    const result = validateDraft({ ...base, banners: [banner(), banner()], ads: { ...base.ads, creatives: [creative, creative] } });
    expect(result).toEqual({ ok: false, errors: { 'banners.1.id': 'Duplicate id "b1"', 'ads.creatives.1.id': 'Duplicate id "c"' } });
  });

  it('accepts an image on the server origin', () => {
    const result = validateDraft({ ...defaultRemoteConfigDraft(), banners: [banner({ imageUrl: `${MIDNITE_SERVER_ORIGIN}/media/config/a.png` })] });
    expect(result.ok).toBe(true);
  });
});

describe('diffRemoteConfig', () => {
  it('names what changed', () => {
    const before: RemoteConfigDraft = { ...defaultRemoteConfigDraft(), banners: [banner(), banner({ id: 'gone' })] };
    const after: RemoteConfigDraft = {
      flags: { ...before.flags, 'module:capture': { enabled: false, minTier: 'free' }, 'feature:new-thing': { enabled: true, minTier: 'team' } },
      banners: [banner({ title: 'Changed' }), banner({ id: 'b2' })],
      ads: { ...before.ads, maxPerDay: 1 },
    };
    delete (after.flags as Record<string, unknown>)['auth.required'];
    expect(diffRemoteConfig(before, after)).toEqual({
      flagsChanged: ['module:capture'],
      flagsAdded: ['feature:new-thing'],
      flagsRemoved: ['auth.required'],
      bannersAdded: ['b2'],
      bannersRemoved: ['gone'],
      bannersChanged: ['b1'],
      adsChanged: true,
    });
  });

  it('is empty for an identical draft', () => {
    const d = defaultRemoteConfigDraft();
    expect(isEmptyDiff(diffRemoteConfig(d, structuredClone(d)))).toBe(true);
  });
});

describe('publishedBody / draftFromConfig', () => {
  it('stamps a valid RemoteConfig and reads the draft back', () => {
    const draft = defaultRemoteConfigDraft();
    const body = publishedBody(draft, 7, new Date('2026-12-19T10:00:00Z'));
    expect(RemoteConfigSchema.parse(body)).toMatchObject({ schemaVersion: 1, version: 7, publishedAt: '2026-12-19T10:00:00.000Z' });
    expect(draftFromConfig(body)).toEqual(draft);
    expect(draftFromConfig({ junk: true })).toBeNull();
  });
});

describe('sniffImageType', () => {
  it('reads png, jpeg and webp by magic bytes and nothing else', () => {
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
    expect(sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull();
  });
});
