/**
 * Lazily decoded singleton cache of the vendored Natural Earth 1:110m
 * country geometries (`countries-110m.json`).
 */

import type { Iso2Code } from '@midnite/studio-shared';

import rawCountriesTopo from '../data/countries-110m.json';
import { COUNTRY_BY_ISO2, COUNTRY_NUMERIC_TO_ISO2 } from './country-catalog';
import {
  decodeWorldTopology,
  type DecodedCountryGeometry,
  type WorldTopology,
} from './topo-decode';

let cachedGeometries: readonly DecodedCountryGeometry[] | null = null;
let cachedCentroids: ReadonlyMap<Iso2Code, readonly [lat: number, lon: number]> | null = null;

export function getWorldGeometries(): readonly DecodedCountryGeometry[] {
  if (!cachedGeometries) {
    cachedGeometries = decodeWorldTopology(
      rawCountriesTopo as unknown as WorldTopology,
      COUNTRY_NUMERIC_TO_ISO2,
    );
  }
  return cachedGeometries;
}

export function getCountryCentroidMap(): ReadonlyMap<Iso2Code, readonly [lat: number, lon: number]> {
  if (!cachedCentroids) {
    const map = new Map<Iso2Code, readonly [lat: number, lon: number]>();
    for (const g of getWorldGeometries()) {
      const catalog = COUNTRY_BY_ISO2.get(g.iso2);
      map.set(g.iso2, catalog ? catalog.centroid : g.centroid);
    }
    for (const [iso2, meta] of COUNTRY_BY_ISO2) {
      if (!map.has(iso2)) map.set(iso2, meta.centroid);
    }
    cachedCentroids = map;
  }
  return cachedCentroids;
}
