import { describe, expect, it } from 'vitest';

import { layoutGlobeAnnotations } from './annotation-layout';
import { lookAtLatLon } from './arcball';
import { COUNTRY_BY_ISO2 } from './country-catalog';
import {
  computeRingBBox,
  latLonToVec3,
  pointInPolygonWithHoles,
  projectPointToScreen,
  raycastGlobeLatLon,
  subdivideLonLatTriangles,
  triangulatePolygon2D,
  vec3ToLatLon,
  type LonLat,
  type PolygonWithHoles,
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

  it('stacks colliding focus annotations on the same country vertically without overlap', () => {
    const q = lookAtLatLon(51.2, 10.4);
    const laidOut = layoutGlobeAnnotations({
      annotations: [
        { id: 'user-de', countryIso2: 'DE', label: 'Monitor grid IOCs', tone: 'user', priority: 10000 },
        { id: 'hotspot-de', countryIso2: 'DE', label: 'DE · 2', tone: 'danger', priority: 2 },
      ],
      centroidByIso2: getCountryCentroidMap(),
      quaternion: q,
      width: 600,
      height: 400,
      zoom: 1.5,
      activeCountry: 'DE',
      hoveredCountry: null,
      maxPins: 8,
    });
    expect(laidOut).toHaveLength(2);
    expect(Math.abs(laidOut[0]!.y - laidOut[1]!.y)).toBeGreaterThanOrEqual(24);
  });

  it('triangulates CCW/CW squares, concave L-shapes, South Africa with Lesotho hole, and all 177 Natural Earth countries', () => {
    const triArea = ([a, b, c]: [LonLat, LonLat, LonLat]) =>
      Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * 0.5;

    // Simple square (both CCW and CW inputs must yield 2 interior triangles summing to area 1.0)
    const ccwSquare: LonLat[] = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
    const cwSquare: LonLat[] = [...ccwSquare].reverse();
    for (const outer of [ccwSquare, cwSquare]) {
      const poly: PolygonWithHoles = { outer, holes: [], bbox: computeRingBBox(outer) };
      const tris = triangulatePolygon2D(poly);
      expect(tris).toHaveLength(2);
      expect(tris.reduce((sum, t) => sum + triArea(t), 0)).toBeCloseTo(1, 5);
    }

    // Concave L-shape (area = 3.0) with consecutive duplicate vertex
    const lOuter: LonLat[] = [[0, 0], [2, 0], [2, 1], [2, 1], [1, 1], [1, 2], [0, 2], [0, 0]];
    const lPoly: PolygonWithHoles = { outer: lOuter, holes: [], bbox: computeRingBBox(lOuter) };
    const lTris = triangulatePolygon2D(lPoly);
    expect(lTris).toHaveLength(4);
    expect(lTris.reduce((sum, t) => sum + triArea(t), 0)).toBeCloseTo(3, 5);
    for (const [a, b, c] of lTris) {
      const cx = (a[0] + b[0] + c[0]) / 3;
      const cy = (a[1] + b[1] + c[1]) / 3;
      expect(pointInPolygonWithHoles(cy, cx, lPoly)).toBe(true);
    }

    // South Africa (with Lesotho interior hole) + all 177 Natural Earth countries emit valid triangles
    const geometries = getWorldGeometries();
    const za = geometries.find((g) => g.iso2 === 'ZA')!;
    const ls = geometries.find((g) => g.iso2 === 'LS')!;
    const zaMainPoly = za.polygons.find((p) => p.holes.length > 0)!;
    const zaTris = triangulatePolygon2D(zaMainPoly);
    expect(zaTris.length).toBeGreaterThan(20);
    // No South Africa fill triangle centroid may fall inside Lesotho!
    for (const [a, b, c] of zaTris) {
      const cLon = (a[0] + b[0] + c[0]) / 3;
      const cLat = (a[1] + b[1] + c[1]) / 3;
      expect(pointInPolygonWithHoles(cLat, cLon, ls.polygons[0]!)).toBe(false);
    }

    // Every single one of the 177 countries emits non-empty positive-area triangles
    for (const country of geometries) {
      let totalTris = 0;
      let totalArea = 0;
      for (const poly of country.polygons) {
        const tris = triangulatePolygon2D(poly);
        totalTris += tris.length;
        for (const t of tris) totalArea += triArea(t);
      }
      expect(totalTris, `${country.iso2} (${country.sourceName}) emitted 0 triangles`).toBeGreaterThan(0);
      expect(totalArea, `${country.iso2} (${country.sourceName}) emitted zero area`).toBeGreaterThan(0);
    }
  });

  it('subdivides wide high-latitude triangles in (lon, lat) space so Russia never bows across the Arctic Ocean', () => {
    const russiaWideTri: [LonLat, LonLat, LonLat] = [
      [156.7, 61.4],
      [72.4, 66.2],
      [37.0, 63.9],
    ];
    const verts = subdivideLonLatTriangles([russiaWideTri], 1.003, 8, 6);
    expect(verts.length).toBeGreaterThan(3 * 4);
    expect(verts.length % 3).toBe(0);
    for (const v of verts) {
      const [lat] = vec3ToLatLon(v);
      expect(lat).toBeGreaterThanOrEqual(61.3);
      expect(lat).toBeLessThanOrEqual(66.3);
    }
  });
});
