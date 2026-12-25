import { describe, expect, it } from 'vitest';

import { COUNTRY_BY_ISO2, COUNTRY_CATALOG } from './country-catalog';
import {
  EMPTY_GLOBE_FILTERS,
  evaluateGlobeFilters,
  searchGlobeEntities,
} from './filter-engine';

describe('globe 4-dimension filter engine', () => {
  it('returns every country and filterActive=false when filters are empty', () => {
    const res = evaluateGlobeFilters(COUNTRY_CATALOG, EMPTY_GLOBE_FILTERS);
    expect(res.filterActive).toBe(false);
    expect(res.activeCount).toBe(0);
    expect(res.matched.size).toBe(COUNTRY_CATALOG.length);
  });

  it('applies OR within a single dimension', () => {
    const res = evaluateGlobeFilters(COUNTRY_CATALOG, {
      ...EMPTY_GLOBE_FILTERS,
      continents: ['europe', 'oceania'],
    });
    expect(res.filterActive).toBe(true);
    expect(res.matched.has('DE')).toBe(true);
    expect(res.matched.has('AU')).toBe(true);
    expect(res.matched.has('JP')).toBe(false);
  });

  it('applies AND across active group dimensions (e.g., Europe ∩ NATO)', () => {
    const res = evaluateGlobeFilters(COUNTRY_CATALOG, {
      ...EMPTY_GLOBE_FILTERS,
      continents: ['europe'],
      blocs: ['nato'],
    });
    expect(res.matched.has('DE')).toBe(true);
    expect(res.matched.has('FR')).toBe(true);
    // US & Canada are NATO but North America -> excluded by continent AND
    expect(res.matched.has('US')).toBe(false);
    expect(res.matched.has('CA')).toBe(false);
    // Switzerland is Europe but not NATO -> excluded by bloc AND
    expect(res.matched.has('CH')).toBe(false);
  });

  it('pin-unions explicit countries with active group filters', () => {
    const res = evaluateGlobeFilters(COUNTRY_CATALOG, {
      ...EMPTY_GLOBE_FILTERS,
      blocs: ['nato'],
      countries: ['JP'],
    });
    expect(res.matched.has('US')).toBe(true);
    expect(res.matched.has('JP')).toBe(true);
    expect(res.matched.has('BR')).toBe(false);
  });

  it('accurately represents straddling hemispheres (Brazil, UK, Russia)', () => {
    expect(COUNTRY_BY_ISO2.get('BR')?.hemispheres).toEqual(['northern', 'southern', 'western']);
    expect(COUNTRY_BY_ISO2.get('GB')?.hemispheres).toEqual(['northern', 'eastern', 'western']);
    expect(COUNTRY_BY_ISO2.get('RU')?.hemispheres).toEqual(['northern', 'eastern', 'western']);

    const southernBrics = evaluateGlobeFilters(COUNTRY_CATALOG, {
      ...EMPTY_GLOBE_FILTERS,
      hemispheres: ['southern'],
      blocs: ['brics'],
    });
    expect(southernBrics.matched.has('BR')).toBe(true);
    expect(southernBrics.matched.has('ZA')).toBe(true);
    expect(southernBrics.matched.has('ID')).toBe(true);
    expect(southernBrics.matched.has('RU')).toBe(false);
  });

  it('searches countries by name, ISO2, ISO3, aliases, continents, and blocs', () => {
    const ukMatches = searchGlobeEntities(COUNTRY_CATALOG, 'UK');
    expect(ukMatches.some((m) => m.kind === 'country' && m.iso2 === 'GB')).toBe(true);

    const natoMatches = searchGlobeEntities(COUNTRY_CATALOG, 'nato');
    expect(natoMatches[0]).toMatchObject({ kind: 'bloc', id: 'nato' });

    const europeMatches = searchGlobeEntities(COUNTRY_CATALOG, 'Europe');
    expect(europeMatches.some((m) => m.kind === 'continent' && m.id === 'europe')).toBe(true);
  });
});
