/**
 * Minimal, zero-dependency TopoJSON decoder tailored to Natural Earth 1:110m
 * (`countries-110m.json`).
 *
 * Resolves all 177 country/territory geometries, including the 3 disputed
 * territories without numeric ISO codes (`Kosovo` -> `XK`, `Somaliland` -> `XS`,
 * `N. Cyprus` -> `XN`), and preserves interior holes + unwrapped antimeridian rings.
 */

import type { Iso2Code } from '@midnite/studio-shared';

import {
  computeRingBBox,
  pointInPolygonWithHoles,
  unwrapAntimeridianRing,
  type LatLon,
  type LonLat,
  type PolygonWithHoles,
} from './geo-math';

export type TopoJsonGeometry =
  | {
      type: 'Polygon';
      id?: string | number;
      properties?: { name?: string };
      arcs: number[][];
    }
  | {
      type: 'MultiPolygon';
      id?: string | number;
      properties?: { name?: string };
      arcs: number[][][];
    };

export type WorldTopology = {
  type: 'Topology';
  transform: {
    scale: [number, number];
    translate: [number, number];
  };
  objects: {
    countries: {
      type: 'GeometryCollection';
      geometries: TopoJsonGeometry[];
    };
  };
  arcs: number[][][];
};

export type DecodedCountryGeometry = {
  iso2: Iso2Code;
  numeric: string | null;
  sourceName: string;
  polygons: PolygonWithHoles[];
  /** Approximate visual centroid `[lat, lon]` of the largest landmass ring. */
  centroid: LatLon;
};

/** Disputed territories in Natural Earth 1:110m whose `id` is null or `-99`. */
const DISPUTED_NAME_TO_ISO2: Readonly<Record<string, Iso2Code>> = {
  Kosovo: 'XK',
  Somaliland: 'XS',
  'N. Cyprus': 'XN',
};

function decodeArcs(topo: WorldTopology): LonLat[][] {
  const [sx, sy] = topo.transform.scale;
  const [tx, ty] = topo.transform.translate;
  return topo.arcs.map((rawArc) => {
    let x = 0;
    let y = 0;
    const decoded: LonLat[] = [];
    for (const pt of rawArc) {
      x += pt[0]!;
      y += pt[1]!;
      decoded.push([x * sx + tx, y * sy + ty]);
    }
    return decoded;
  });
}

function stitchRing(arcIndices: readonly number[], decodedArcs: readonly LonLat[][]): LonLat[] {
  const ring: LonLat[] = [];
  for (const idx of arcIndices) {
    const reversed = idx < 0;
    const arc = decodedArcs[reversed ? ~idx : idx];
    if (!arc || arc.length === 0) continue;
    const start = ring.length > 0 ? 1 : 0;
    if (reversed) {
      for (let i = arc.length - 1 - start; i >= 0; i--) {
        ring.push(arc[i]!);
      }
    } else {
      for (let i = start; i < arc.length; i++) {
        ring.push(arc[i]!);
      }
    }
  }
  return ring;
}

function ringApproxArea(ring: readonly LonLat[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return Math.abs(sum) * 0.5;
}

function computePrimaryCentroid(polygons: readonly PolygonWithHoles[]): LatLon {
  let bestArea = -1;
  let bestPoly: PolygonWithHoles | null = null;
  for (const poly of polygons) {
    const area = ringApproxArea(poly.outer);
    if (area > bestArea) {
      bestArea = area;
      bestPoly = poly;
    }
  }
  if (!bestPoly) return [0, 0];
  const [minLon, minLat, maxLon, maxLat] = bestPoly.bbox;
  let lon = (minLon + maxLon) * 0.5;
  while (lon > 180) lon -= 360;
  while (lon < -180) lon += 360;
  const lat = Math.min(85, Math.max(-85, (minLat + maxLat) * 0.5));
  return [lat, lon];
}

function buildPolygon(ringArcGroups: readonly number[][], decodedArcs: readonly LonLat[][]): PolygonWithHoles | null {
  if (ringArcGroups.length === 0) return null;
  const outer = unwrapAntimeridianRing(stitchRing(ringArcGroups[0]!, decodedArcs));
  if (outer.length < 3) return null;
  const holes: LonLat[][] = [];
  for (let i = 1; i < ringArcGroups.length; i++) {
    const hole = unwrapAntimeridianRing(stitchRing(ringArcGroups[i]!, decodedArcs));
    if (hole.length >= 3) holes.push(hole);
  }
  return {
    outer,
    holes,
    bbox: computeRingBBox(outer),
  };
}

/**
 * Decodes `countries-110m.json` into per-country geometries using a caller-supplied
 * `numericToIso2` map (sourced from `country-catalog.ts`).
 */
export function decodeWorldTopology(
  topo: WorldTopology,
  numericToIso2: ReadonlyMap<string, Iso2Code>,
): DecodedCountryGeometry[] {
  const decodedArcs = decodeArcs(topo);
  const byIso = new Map<Iso2Code, DecodedCountryGeometry>();

  for (const geom of topo.objects.countries.geometries) {
    const sourceName = geom.properties?.name ?? '';
    const rawId = geom.id === undefined || geom.id === null ? '' : String(geom.id).padStart(3, '0');
    const iso2 =
      (rawId && rawId !== '-99' ? numericToIso2.get(rawId) : undefined) ??
      DISPUTED_NAME_TO_ISO2[sourceName];
    if (!iso2) continue;

    const polygons: PolygonWithHoles[] = [];
    if (geom.type === 'Polygon') {
      const poly = buildPolygon(geom.arcs, decodedArcs);
      if (poly) polygons.push(poly);
    } else if (geom.type === 'MultiPolygon') {
      for (const polyArcs of geom.arcs) {
        const poly = buildPolygon(polyArcs, decodedArcs);
        if (poly) polygons.push(poly);
      }
    }
    if (polygons.length === 0) continue;

    const existing = byIso.get(iso2);
    if (existing) {
      existing.polygons.push(...polygons);
      existing.centroid = computePrimaryCentroid(existing.polygons);
    } else {
      byIso.set(iso2, {
        iso2,
        numeric: rawId && rawId !== '-99' ? rawId : null,
        sourceName,
        polygons,
        centroid: computePrimaryCentroid(polygons),
      });
    }
  }

  return [...byIso.values()];
}

/**
 * Finds which country contains `(lat, lon)` via bbox pre-filter + exact point-in-polygon
 * (respecting interior holes such as Lesotho inside South Africa).
 */
export function pickCountryAtLatLon(
  lat: number,
  lon: number,
  geometries: readonly DecodedCountryGeometry[],
): Iso2Code | null {
  for (const country of geometries) {
    for (const poly of country.polygons) {
      if (pointInPolygonWithHoles(lat, lon, poly)) {
        return country.iso2;
      }
    }
  }
  return null;
}
