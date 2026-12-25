/**
 * Pure 4-dimension geographic & political filter engine and instant entity
 * search for the Hologram Globe.
 *
 * Semantics:
 * - Within any single dimension (`continents`, `hemispheres`, `blocs`): OR (union)
 * - Across active group dimensions (`continents`, `hemispheres`, `blocs`): AND (intersection)
 * - Explicit `countries` selection: pin-union with any active group filter so
 *   clicking or searching a country adds it for comparison rather than vanishing.
 */

import {
  CONTINENT_IDS,
  HEMISPHERE_IDS,
  POLITICAL_BLOC_IDS,
  type ContinentId,
  type HemisphereId,
  type Iso2Code,
  type PoliticalBlocId,
} from '@midnite/studio-shared';

import {
  BLOC_LABELS,
  CONTINENT_LABELS,
  HEMISPHERE_LABELS,
  type CountryMeta,
} from './country-catalog';

export type GlobeFilterState = {
  search: string;
  countries: readonly Iso2Code[];
  continents: readonly ContinentId[];
  hemispheres: readonly HemisphereId[];
  blocs: readonly PoliticalBlocId[];
};

export const EMPTY_GLOBE_FILTERS: GlobeFilterState = {
  search: '',
  countries: [],
  continents: [],
  hemispheres: [],
  blocs: [],
};

export type GlobeFilterResult = {
  /** True whenever at least one country, continent, hemisphere, or bloc filter is active. */
  filterActive: boolean;
  /** Set of highlighted ISO2 country codes (contains every catalog country when `!filterActive`). */
  matched: ReadonlySet<Iso2Code>;
  /** Total active chip count across all 4 dimensions. */
  activeCount: number;
};

export function evaluateGlobeFilters(
  catalog: readonly CountryMeta[],
  filters: GlobeFilterState,
): GlobeFilterResult {
  const hasGroupFilter =
    filters.continents.length > 0 ||
    filters.hemispheres.length > 0 ||
    filters.blocs.length > 0;
  const activeCount =
    filters.countries.length +
    filters.continents.length +
    filters.hemispheres.length +
    filters.blocs.length;

  if (!hasGroupFilter && filters.countries.length === 0) {
    return {
      filterActive: false,
      matched: new Set(catalog.map((c) => c.iso2)),
      activeCount: 0,
    };
  }

  const countryPins = new Set(filters.countries);
  const continents = new Set(filters.continents);
  const hemispheres = new Set(filters.hemispheres);
  const blocs = new Set(filters.blocs);

  const matched = new Set<Iso2Code>();
  for (const country of catalog) {
    if (countryPins.has(country.iso2)) {
      matched.add(country.iso2);
      continue;
    }
    if (!hasGroupFilter) continue;
    const okContinent = continents.size === 0 || continents.has(country.continent);
    const okHemisphere =
      hemispheres.size === 0 || country.hemispheres.some((h) => hemispheres.has(h));
    const okBloc = blocs.size === 0 || country.blocs.some((b) => blocs.has(b));
    if (okContinent && okHemisphere && okBloc) {
      matched.add(country.iso2);
    }
  }

  return {
    filterActive: true,
    matched,
    activeCount,
  };
}

export type GlobeSearchMatch =
  | { kind: 'country'; iso2: Iso2Code; label: string; subtitle: string; score: number }
  | { kind: 'continent'; id: ContinentId; label: string; subtitle: string; score: number }
  | { kind: 'hemisphere'; id: HemisphereId; label: string; subtitle: string; score: number }
  | { kind: 'bloc'; id: PoliticalBlocId; label: string; subtitle: string; score: number };

function matchScore(needle: string, target: string): number {
  const hay = target.toLowerCase();
  if (hay === needle) return 100;
  if (hay.startsWith(needle)) return 80;
  const wordIdx = hay.indexOf(` ${needle}`);
  if (wordIdx >= 0) return 65;
  if (hay.includes(needle)) return 40;
  return 0;
}

/** Searches countries (name, ISO2, ISO3, aliases), continents, hemispheres, and political blocs. */
export function searchGlobeEntities(
  catalog: readonly CountryMeta[],
  rawQuery: string,
  limit = 12,
): GlobeSearchMatch[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const results: GlobeSearchMatch[] = [];

  for (const id of POLITICAL_BLOC_IDS) {
    const label = BLOC_LABELS[id];
    const score = Math.max(matchScore(q, label), matchScore(q, id));
    if (score > 0) {
      results.push({ kind: 'bloc', id, label, subtitle: 'Political bloc', score: score + 5 });
    }
  }

  for (const id of CONTINENT_IDS) {
    const label = CONTINENT_LABELS[id];
    const score = matchScore(q, label);
    if (score > 0) {
      results.push({ kind: 'continent', id, label, subtitle: 'Continent', score: score + 3 });
    }
  }

  for (const id of HEMISPHERE_IDS) {
    const label = HEMISPHERE_LABELS[id];
    const score = matchScore(q, `${label} hemisphere`);
    if (score > 0) {
      results.push({ kind: 'hemisphere', id, label: `${label} Hemisphere`, subtitle: 'Hemisphere', score });
    }
  }

  for (const country of catalog) {
    let best = Math.max(
      matchScore(q, country.name),
      matchScore(q, country.iso2),
      matchScore(q, country.iso3),
    );
    for (const alias of country.aliases) {
      const s = matchScore(q, alias);
      if (s > best) best = s;
    }
    if (best > 0) {
      results.push({
        kind: 'country',
        iso2: country.iso2,
        label: country.name,
        subtitle: `${country.iso2} · ${CONTINENT_LABELS[country.continent]}`,
        score: best,
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return results.slice(0, limit);
}

export function toggleInList<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}
