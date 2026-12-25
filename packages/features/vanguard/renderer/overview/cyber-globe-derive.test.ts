import { describe, expect, it } from 'vitest';
import type { CyberIncident } from '@midnite/studio-shared';

import { deriveCyberGlobeData } from './cyber-globe-derive';

const NOW_MS = Date.parse('2026-12-24T12:00:00Z');

const SAMPLE_INCIDENTS: CyberIncident[] = [
  {
    id: '1',
    title: 'US hospital ransomware',
    countryIso2: 'US',
    date: '2026-12-24',
    publishedAt: Date.parse('2026-12-24T09:00:00Z'),
    category: 'ransomware',
    threatGroup: 'LockBit',
    sourceId: 'ransomware-live',
    sourceName: 'Ransomware.live',
  },
  {
    id: '2',
    title: 'US municipal breach',
    countryIso2: 'US',
    date: '2026-12-23',
    publishedAt: Date.parse('2026-12-23T14:00:00Z'),
    category: 'breach',
    sourceId: 'the-record',
    sourceName: 'The Record',
  },
  {
    id: '3',
    title: 'German energy APT',
    countryIso2: 'DE',
    date: '2026-12-23',
    publishedAt: Date.parse('2026-12-23T08:00:00Z'),
    category: 'apt',
    sourceId: 'gdelt',
    sourceName: 'GDELT',
  },
  {
    id: '4',
    title: 'Older Japanese outage',
    countryIso2: 'JP',
    date: '2026-12-05',
    publishedAt: Date.parse('2026-12-05T10:00:00Z'),
    category: 'ddos',
    sourceId: 'hacker-news',
    sourceName: 'The Hacker News',
  },
];

describe('deriveCyberGlobeData', () => {
  it('slices by time window and computes log-scaled per-country intensities & hotspot annotations', () => {
    const d7 = deriveCyberGlobeData(SAMPLE_INCIDENTS, '7d', null, null, NOW_MS);
    expect(d7.byDate).toHaveLength(7);
    expect(d7.totalIncidents).toBe(3); // excludes 2026-12-05
    expect(d7.activeCountryCount).toBe(2);
    expect(d7.byCountry.get('US')?.count).toBe(2);
    expect(d7.byCountry.get('US')?.intensity).toBeCloseTo(1, 5);
    expect(d7.byCountry.get('DE')?.count).toBe(1);
    expect(d7.byCountry.get('DE')?.intensity).toBeCloseTo(Math.log1p(1) / Math.log1p(2), 5);
    expect(d7.countryStyles.US?.pulse).toBe(true);
    expect(d7.hotspotAnnotations.map((a) => a.countryIso2)).toEqual(['US', 'DE']);

    const d30 = deriveCyberGlobeData(SAMPLE_INCIDENTS, '30d', null, null, NOW_MS);
    expect(d30.totalIncidents).toBe(4);
    expect(d30.activeCountryCount).toBe(3);
  });

  it('pins a single UTC day cleanly while keeping per-country window sparkline intact', () => {
    const pinned = deriveCyberGlobeData(SAMPLE_INCIDENTS, '7d', '2026-12-23', null, NOW_MS);
    expect(pinned.totalIncidents).toBe(2);
    expect(pinned.byCountry.get('US')?.count).toBe(1);
    expect(pinned.byCountry.get('DE')?.count).toBe(1);
    // Country sparkline retains both Dec 23 and Dec 24 so user can click to switch days.
    const usDec24 = pinned.byCountry.get('US')?.byDate.find((b) => b.date === '2026-12-24');
    expect(usDec24?.count).toBe(1);
  });

  it('scopes daily timeline buckets and hotspot annotations to active geographic filters', () => {
    const euOnly = deriveCyberGlobeData(
      SAMPLE_INCIDENTS,
      '7d',
      null,
      new Set(['DE', 'FR']),
      NOW_MS,
    );
    expect(euOnly.totalIncidents).toBe(1);
    expect(euOnly.activeCountryCount).toBe(1);
    expect(euOnly.byDate.find((b) => b.date === '2026-12-23')?.count).toBe(1);
    expect(euOnly.byDate.find((b) => b.date === '2026-12-24')?.count).toBe(0);
    expect(euOnly.hotspotAnnotations.map((a) => a.countryIso2)).toEqual(['DE']);
  });
});
