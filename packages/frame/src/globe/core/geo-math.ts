/**
 * Pure spherical geometry, perspective camera projection, ray-sphere hit
 * testing, antimeridian ring unwrapping, point-in-polygon (outer rings minus
 * interior holes), and spherical polygon triangulation.
 *
 * Shared by the WebGL renderer, Canvas2D fallback, HTML annotation projector,
 * and pointer country picker so all four align sub-pixel identically.
 */

import {
  conjugateQuat,
  dotVec3,
  normalizeVec3,
  rotateVec3ByQuat,
  type Quat,
  type Vec3,
} from './arcball';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/** Camera constants shared identically with `THREE.PerspectiveCamera`. */
export const GLOBE_CAMERA_FOV_DEG = 36;
export const GLOBE_CAMERA_Z = 4.2;
const TAN_HALF_FOV = Math.tan((GLOBE_CAMERA_FOV_DEG * 0.5) * DEG2RAD);
const SILHOUETTE_RATIO = 1 / Math.sqrt(GLOBE_CAMERA_Z * GLOBE_CAMERA_Z - 1);

export type LonLat = readonly [lon: number, lat: number];
export type LatLon = readonly [lat: number, lon: number];
export type BBox = readonly [minLon: number, minLat: number, maxLon: number, maxLat: number];

export type PolygonWithHoles = {
  /** Exterior ring with unwrapped continuous longitudes. */
  outer: readonly LonLat[];
  /** Interior hole rings (e.g., Lesotho inside South Africa). */
  holes: readonly (readonly LonLat[])[];
  /** Unwrapped bounding box of `outer`. */
  bbox: BBox;
};

export type ScreenProjection = {
  x: number;
  y: number;
  /** View-space Z of the unit normal (`> 0` faces camera, `< 0` back hemisphere). */
  z: number;
  visible: boolean;
  /** Smooth horizon fade `clamp((z - 0.12) / 0.18, 0, 1)`. */
  opacity: number;
};

/**
 * Right-handed spherical-to-Cartesian mapping:
 * - `(lat=0, lon=0)` -> `(0, 0, +r)` (Prime Meridian & Equator faces `+Z`)
 * - `(lat=0, lon=90)` -> `(+r, 0, 0)` (East -> `+X`)
 * - `(lat=90, lon=0)` -> `(0, +r, 0)` (North Pole -> `+Y`)
 */
export function latLonToVec3(latDeg: number, lonDeg: number, radius = 1): Vec3 {
  const phi = latDeg * DEG2RAD;
  const lambda = lonDeg * DEG2RAD;
  const cosPhi = Math.cos(phi);
  return [
    radius * cosPhi * Math.sin(lambda),
    radius * Math.sin(phi),
    radius * cosPhi * Math.cos(lambda),
  ];
}

export function vec3ToLatLon(v: Vec3): LatLon {
  const n = normalizeVec3(v);
  const lat = Math.asin(Math.min(1, Math.max(-1, n[1]))) * RAD2DEG;
  const lon = Math.atan2(n[0], n[2]) * RAD2DEG;
  return [lat, lon];
}

/** Effective focal length in CSS pixels matching `THREE.PerspectiveCamera` with `zoom * min(1, aspect)`. */
export function globeFocalPx(width: number, height: number, zoom: number): number {
  const minDim = Math.max(1, Math.min(width, height));
  return (minDim * 0.5 * zoom) / TAN_HALF_FOV;
}

/** Projected screen radius (CSS px) of the unit sphere silhouette. */
export function globeScreenRadiusPx(width: number, height: number, zoom: number): number {
  return SILHOUETTE_RATIO * globeFocalPx(width, height, zoom);
}

/** Projects a local unit-sphere point `localVec` through orientation `q` to canvas coordinates. */
export function projectPointToScreen(
  localVec: Vec3,
  q: Quat,
  width: number,
  height: number,
  zoom: number,
): ScreenProjection {
  const world = rotateVec3ByQuat(localVec, q);
  const depth = GLOBE_CAMERA_Z - world[2];
  const focal = globeFocalPx(width, height, zoom);
  const x = width * 0.5 + (world[0] / depth) * focal;
  const y = height * 0.5 - (world[1] / depth) * focal;
  const z = world[2];
  const opacity = Math.min(1, Math.max(0, (z - 0.12) / 0.18));
  return { x, y, z, visible: opacity > 0, opacity };
}

/**
 * Intersects a screen-space pointer ray with the rotated unit sphere.
 * Returns `[lat, lon]` on the globe surface, or `null` if the pointer is outside the sphere.
 */
export function raycastGlobeLatLon(
  px: number,
  py: number,
  width: number,
  height: number,
  zoom: number,
  q: Quat,
): LatLon | null {
  const focal = globeFocalPx(width, height, zoom);
  const dx = (px - width * 0.5) / focal;
  const dy = -(py - height * 0.5) / focal;
  const dir = normalizeVec3([dx, dy, -1]);
  const b = GLOBE_CAMERA_Z * dir[2];
  const c = GLOBE_CAMERA_Z * GLOBE_CAMERA_Z - 1;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t <= 0) return null;
  const hitWorld: Vec3 = [t * dir[0], t * dir[1], GLOBE_CAMERA_Z + t * dir[2]];
  const hitLocal = rotateVec3ByQuat(hitWorld, conjugateQuat(q));
  return vec3ToLatLon(hitLocal);
}

/**
 * Unwraps consecutive longitudes in a ring so antimeridian jumps (`|dlon| > 180`)
 * become continuous coordinates, preserving local polygon topology for Russia,
 * Fiji, US Aleutians, etc.
 */
export function unwrapAntimeridianRing(ring: readonly LonLat[]): LonLat[] {
  if (ring.length === 0) return [];
  const out: LonLat[] = [ring[0]!];
  let prevLon = ring[0]![0];
  for (let i = 1; i < ring.length; i++) {
    const pt = ring[i]!;
    let lon = pt[0];
    const lat = pt[1];
    while (lon - prevLon > 180) lon -= 360;
    while (lon - prevLon < -180) lon += 360;
    out.push([lon, lat]);
    prevLon = lon;
  }
  return out;
}

export function computeRingBBox(ring: readonly LonLat[]): BBox {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return [minLon, minLat, maxLon, maxLat];
}

function pointInRing2D(lon: number, lat: number, ring: readonly LonLat[]): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Tests whether `(lat, lon)` lies inside a polygon (outer ring minus interior holes), handling antimeridian shifts. */
export function pointInPolygonWithHoles(lat: number, lon: number, poly: PolygonWithHoles): boolean {
  const [minLon, minLat, maxLon, maxLat] = poly.bbox;
  if (lat < minLat || lat > maxLat) return false;
  // Try base longitude plus +/-360 shifts to handle unwrapped antimeridian polygons.
  for (const shift of [0, 360, -360]) {
    const testLon = lon + shift;
    if (testLon < minLon || testLon > maxLon) continue;
    if (!pointInRing2D(testLon, lat, poly.outer)) continue;
    let inHole = false;
    for (const hole of poly.holes) {
      if (pointInRing2D(testLon, lat, hole)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

// ── Polygon triangulation (ear-clipping with hole bridging + spherical subdivision) ──

function signedArea2D(ring: readonly LonLat[]): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j]![0] - ring[i]![0]) * (ring[j]![1] + ring[i]![1]);
  }
  return area * 0.5;
}

function cleanRingVertices(ring: readonly LonLat[]): LonLat[] {
  const deduped: LonLat[] = [];
  for (const pt of ring) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(prev[0] - pt[0]) < 1e-9 && Math.abs(prev[1] - pt[1]) < 1e-9) {
      continue;
    }
    deduped.push(pt);
  }
  while (deduped.length >= 2) {
    const first = deduped[0]!;
    const last = deduped[deduped.length - 1]!;
    if (Math.abs(first[0] - last[0]) < 1e-9 && Math.abs(first[1] - last[1]) < 1e-9) {
      deduped.pop();
    } else {
      break;
    }
  }
  return deduped;
}

function orientRing(ring: readonly LonLat[], ccw: boolean): LonLat[] {
  const clean = cleanRingVertices(ring);
  // In standard (lon, lat) Cartesian coords, signedArea2D > 0 means counter-clockwise.
  const isCw = signedArea2D(clean) < 0;
  if ((ccw && isCw) || (!ccw && !isCw)) {
    return clean.reverse();
  }
  return clean;
}

function cross2D(a: LonLat, b: LonLat, c: LonLat): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function pointInTriangle2D(p: LonLat, a: LonLat, b: LonLat, c: LonLat): boolean {
  const c1 = cross2D(a, b, p);
  const c2 = cross2D(b, c, p);
  const c3 = cross2D(c, a, p);
  return c1 >= -1e-10 && c2 >= -1e-10 && c3 >= -1e-10;
}

/** Merges interior holes into the outer ring using rightmost-vertex bridges for simple ear-clipping. */
function mergeHolesIntoOuter(outerCCW: LonLat[], holesCW: LonLat[][]): LonLat[] {
  if (holesCW.length === 0) return outerCCW;
  // Sort holes by their rightmost x descending so earlier bridges never cross later holes.
  const sortedHoles = holesCW
    .map((hole) => {
      let maxIdx = 0;
      for (let i = 1; i < hole.length; i++) {
        if (hole[i]![0] > hole[maxIdx]![0]) maxIdx = i;
      }
      return { hole, maxIdx, maxX: hole[maxIdx]![0] };
    })
    .sort((a, b) => b.maxX - a.maxX);

  let merged = outerCCW;
  for (const { hole, maxIdx } of sortedHoles) {
    const bridgePt = hole[maxIdx]!;
    // Find nearest outer vertex with x >= bridgePt.x (or overall nearest as fallback).
    let bestOuterIdx = 0;
    let bestScore = Infinity;
    for (let i = 0; i < merged.length; i++) {
      const p = merged[i]!;
      const dx = p[0] - bridgePt[0];
      const dy = p[1] - bridgePt[1];
      const dist = dx * dx + dy * dy;
      const penalty = dx < -1e-6 ? 1e6 : 0;
      if (dist + penalty < bestScore) {
        bestScore = dist + penalty;
        bestOuterIdx = i;
      }
    }
    const rotatedHole: LonLat[] = [];
    for (let i = 0; i < hole.length; i++) {
      rotatedHole.push(hole[(maxIdx + i) % hole.length]!);
    }
    merged = [
      ...merged.slice(0, bestOuterIdx + 1),
      ...rotatedHole,
      bridgePt,
      merged[bestOuterIdx]!,
      ...merged.slice(bestOuterIdx + 1),
    ];
  }
  return merged;
}

/** Ear-clipping triangulation of a polygon with optional holes, returning `[a, b, c]` lon/lat triangles. */
export function triangulatePolygon2D(poly: PolygonWithHoles): [LonLat, LonLat, LonLat][] {
  const outer = orientRing(poly.outer, true);
  if (outer.length < 3) return [];
  const holes = poly.holes
    .map((h) => orientRing(h, false))
    .filter((h) => h.length >= 3);

  const verts = mergeHolesIntoOuter(outer, holes);
  const indices = verts.map((_, i) => i);
  const triangles: [LonLat, LonLat, LonLat][] = [];

  let guard = verts.length * verts.length + 32;
  let i = 0;
  while (indices.length > 3 && guard-- > 0) {
    const n = indices.length;
    const prevIdx = indices[(i + n - 1) % n]!;
    const currIdx = indices[i % n]!;
    const nextIdx = indices[(i + 1) % n]!;
    const a = verts[prevIdx]!;
    const b = verts[currIdx]!;
    const c = verts[nextIdx]!;

    if (cross2D(a, b, c) > 1e-10) {
      let hasInside = false;
      for (let k = 0; k < n; k++) {
        const testIdx = indices[k]!;
        if (testIdx === prevIdx || testIdx === currIdx || testIdx === nextIdx) continue;
        const p = verts[testIdx]!;
        if (
          (p[0] === a[0] && p[1] === a[1]) ||
          (p[0] === b[0] && p[1] === b[1]) ||
          (p[0] === c[0] && p[1] === c[1])
        ) {
          continue;
        }
        if (pointInTriangle2D(p, a, b, c)) {
          hasInside = true;
          break;
        }
      }
      if (!hasInside) {
        triangles.push([a, b, c]);
        indices.splice(i % n, 1);
        i = i % Math.max(1, indices.length);
        continue;
      }
    }
    i = (i + 1) % n;
  }

  if (indices.length === 3) {
    triangles.push([verts[indices[0]!]!, verts[indices[1]!]!, verts[indices[2]!]!]);
  }
  return triangles;
}

/**
 * Recursively subdivides any triangle on the unit sphere whose longest angular
 * edge exceeds `maxEdgeDeg` (default 6 deg) so large countries hug the sphere's
 * curvature cleanly without chord-clipping under the ocean.
 */
export function subdivideSphereTriangles(
  triangles: readonly [Vec3, Vec3, Vec3][],
  radius: number,
  maxEdgeDeg = 6,
  maxDepth = 5,
): Vec3[] {
  const cosThreshold = Math.cos(maxEdgeDeg * DEG2RAD);
  const out: Vec3[] = [];

  const scaleToRadius = (u: Vec3): Vec3 => [u[0] * radius, u[1] * radius, u[2] * radius];

  const emit = (a: Vec3, b: Vec3, c: Vec3, depth: number): void => {
    const dab = dotVec3(a, b);
    const dbc = dotVec3(b, c);
    const dca = dotVec3(c, a);
    const minDot = Math.min(dab, dbc, dca);
    if (depth >= maxDepth || minDot >= cosThreshold) {
      out.push(scaleToRadius(a), scaleToRadius(b), scaleToRadius(c));
      return;
    }
    // Split longest edge (smallest dot product).
    if (dab <= dbc && dab <= dca) {
      const m = normalizeVec3([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
      emit(a, m, c, depth + 1);
      emit(m, b, c, depth + 1);
    } else if (dbc <= dca) {
      const m = normalizeVec3([b[0] + c[0], b[1] + c[1], b[2] + c[2]]);
      emit(a, b, m, depth + 1);
      emit(a, m, c, depth + 1);
    } else {
      const m = normalizeVec3([c[0] + a[0], c[1] + a[1], c[2] + a[2]]);
      emit(a, b, m, depth + 1);
      emit(m, b, c, depth + 1);
    }
  };

  for (const [a, b, c] of triangles) {
    emit(normalizeVec3(a), normalizeVec3(b), normalizeVec3(c), 0);
  }
  return out;
}

/** Subdivides a polyline edge on the unit sphere so border lines follow sphere curvature smoothly. */
export function subdivideBorderRing(ring: readonly LonLat[], radius: number, maxStepDeg = 6): Vec3[] {
  const cosThreshold = Math.cos(maxStepDeg * DEG2RAD);
  const pts: Vec3[] = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = latLonToVec3(ring[i]![1], ring[i]![0], 1);
    const b = latLonToVec3(ring[i + 1]![1], ring[i + 1]![0], 1);
    const d = Math.min(1, Math.max(-1, dotVec3(a, b)));
    const steps = d < cosThreshold ? Math.max(2, Math.ceil(Math.acos(d) / (maxStepDeg * DEG2RAD))) : 1;
    let prev = a;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const cur =
        s === steps
          ? b
          : normalizeVec3([
              a[0] + (b[0] - a[0]) * t,
              a[1] + (b[1] - a[1]) * t,
              a[2] + (b[2] - a[2]) * t,
            ]);
      pts.push(
        [prev[0] * radius, prev[1] * radius, prev[2] * radius],
        [cur[0] * radius, cur[1] * radius, cur[2] * radius],
      );
      prev = cur;
    }
  }
  return pts;
}
