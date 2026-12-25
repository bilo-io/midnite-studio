import { describe, expect, it } from 'vitest';

import { layoutGlobeAnnotations } from './annotation-layout';
import { lookAtLatLon } from './arcball';
import { COUNTRY_BY_ISO2 } from './country-catalog';
import {
  latLonToVec3,
  projectPointToScreen,
  raycastGlobeLatLon,
  vec3ToLatLon,
} from './geo-math';
import { pickCountryAtLatLon } from './topo-decode';
import { getCountryCentroidMap, getWorldGeometries } from './world-data';

describe('spherical geo-math & Natural Earth 1:110m decoding', () => {
  it('round-trips lat/lon <-> vec3 accurately across all quadrants', () => {
    const samples: [number, number][] = [
      [0, 0],
      [51.5, -0.1],
      [-33.8, 151.2],
      [35.7, 139.7],
      [-22.9, -43.2],
    ];
    for (const [lat, lon] of samples) {
      const [outLat, outLon] = vec3ToLatLon(latLonToVec3(lat, lon));
      expect(outLat).toBeCloseTo(lat, 5);
      expect(outLon).toBeCloseTo(lon, 5);
    }
  });

  it('decodes all 177 Natural Earth 1:110m geometries including Kosovo, Somaliland, and N. Cyprus', () => {
    const geometries = getWorldGeometries();
    expect(geometries.length).toBe(177);
    const isoSet = new Set(geometries.map((g) => g.iso2));
    expect(isoSet.has('US')).toBe(true);
    expect(isoSet.has('RU')).toBe(true);
    expect(isoSet.has('FJ')).toBe(true);
    expect(isoSet.has('AQ')).toBe(true);
    expect(isoSet.has('XK')).toBe(true);
    expect(isoSet.has('XS')).toBe(true);
    expect(isoSet.has('XN')).toBe(true);
    for (const g of geometries) {
      expect(COUNTRY_BY_ISO2.has(g.iso2)).toBe(true);
    }
  });

  it('picks antimeridian-crossing countries (Russia, Fiji, US Alaska) and interior enclave Lesotho inside South Africa', () => {
    const geometries = getWorldGeometries();
    // Germany (Berlin)
    expect(pickCountryAtLatLon(52.5, 13.4, geometries)).toBe('DE');
    // Russia Chukotka near +175E
    expect(pickCountryAtLatLon(66.0, 175.0, geometries)).toBe('RU');
    // US Alaska
    expect(pickCountryAtLatLon(64.0, -152.0, geometries)).toBe('US');
    // Fiji (Viti Levu near 178E)
    expect(pickCountryAtLatLon(-17.8, 178.0, geometries)).toBe('FJ');
    // Lesotho enclave vs surrounding South Africa
    expect(pickCountryAtLatLon(-29.6, 28.2, geometries)).toBe('LS');
    expect(pickCountryAtLatLon(-30.5, 22.9, geometries)).toBe('ZA');
  });

  it('raycasts the screen center back to the looked-at coordinate', () => {
    const q = lookAtLatLon(35.68, 139.65);
    const hit = raycastGlobeLatLon(200, 150, 400, 300, 1.4, q);
    expect(hit).not.toBeNull();
    expect(hit![0]).toBeCloseTo(35.68, 2);
    expect(hit![1]).toBeCloseTo(139.65, 2);
    // Corner far outside sphere misses cleanly
    expect(raycastGlobeLatLon(2, 2, 400, 300, 1, q)).toBeNull();
  });

  it('horizon-culls back-hemisphere annotations and keeps front-hemisphere focus pins', () => {
    const q = lookAtLatLon(51.2, 10.4); // Facing Germany; New Zealand is on the back hemisphere
    const deProj = projectPointToScreen(latLonToVec3(51.2, 10.4), q, 400, 300, 1);
    const nzProj = projectPointToScreen(latLonToVec3(-40.9, 174.9), q, 400, 300, 1);
    expect(deProj.visible).toBe(true);
    expect(deProj.opacity).toBeCloseTo(1, 3);
    expect(nzProj.visible).toBe(false);
    expect(nzProj.opacity).toBe(0);

    const laidOut = layoutGlobeAnnotations({
      annotations: [
        { id: 'de', countryIso2: 'DE', label: 'DE · 9', priority: 10 },
        { id: 'nz', countryIso2: 'NZ', label: 'NZ · 2', priority: 5 },
      ],
      centroidByIso2: getCountryCentroidMap(),
      quaternion: q,
      width: 400,
      height: 300,
      zoom: 1,
      activeCountry: 'DE',
      hoveredCountry: null,
      maxPins: 8,
    });
    expect(laidOut.map((p) => p.annotation.countryIso2)).toEqual(['DE']);
  });
});
