/**
 * Pure visual calculation helpers for the Simulator renderers (Phase 158 Theme G).
 * Kept free of React, Three.js DOM access, and WebGL so they are unit-testable in bare vitest.
 */

import type { Body } from './nbody';
import type { View } from './grid';
import { clampZoom } from './grid';

export type RenderQuality = 'standard' | 'high';
export type AutomataColorMode = 'classic' | 'heatmap';
export type CameraFollowTarget = 'none' | 'com' | number;

/** RGB tuple in [0, 1] for Three.js vertex / instance colors. */
export type Rgb01 = [number, number, number];
/** RGB tuple in [0, 255] for canvas ImageData pixels. */
export type Rgb255 = readonly [number, number, number];

/** Parses a `#rrggbb` hex colour into `[r, g, b]` in [0, 1]. Falls back to white on bad input. */
export function parseHexRgb01(hex: string): Rgb01 {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0]! + clean[0]!, 16);
    const g = Number.parseInt(clean[1]! + clean[1]!, 16);
    const b = Number.parseInt(clean[2]! + clean[2]!, 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r / 255, g / 255, b / 255];
  }
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r / 255, g / 255, b / 255];
  }
  return [1, 1, 1];
}

/**
 * Generates a vertex-color gradient buffer (RGB floats in [0, 1]) for a trail of `count` points,
 * fading smoothly from a dark/transparent-looking tail (`k = 0`) to a bright head (`k = count - 1`).
 */
export function writeTrailColorRamp(out: Float32Array, count: number, baseHex: string, gamma = 1.8): number {
  const [br, bg, bb] = parseHexRgb01(baseHex);
  const n = Math.min(count, Math.floor(out.length / 3));
  if (n <= 0) return 0;
  if (n === 1) {
    out[0] = br;
    out[1] = bg;
    out[2] = bb;
    return 1;
  }
  const denom = n - 1;
  for (let k = 0; k < n; k++) {
    const t = k / denom;
    const f = Math.pow(t, gamma);
    const o = 3 * k;
    // Slight warm/white highlight right at the head of the trail.
    const boost = t > 0.85 ? ((t - 0.85) / 0.15) * 0.25 : 0;
    out[o] = Math.min(1, br * f + boost);
    out[o + 1] = Math.min(1, bg * f + boost);
    out[o + 2] = Math.min(1, bb * f + boost);
  }
  return n;
}

/**
 * Decides which N-body bodies render as luminous stars (additive halo + selective bloom).
 * A body qualifies if it is the heaviest body when there is a dominant mass (>= 5× median/second),
 * or if its mass is at least 10% of the heaviest body in a single-star-like system.
 */
export function isStarBody(bodies: readonly Body[], index: number): boolean {
  const b = bodies[index];
  if (!b || bodies.length === 0) return false;
  let maxMass = 0;
  for (let i = 0; i < bodies.length; i++) {
    const m = bodies[i]!.mass;
    if (m > maxMass) maxMass = m;
  }
  if (maxMass <= 0) return false;
  return b.mass >= maxMass * 0.25;
}

/** Computes the mass-weighted centre-of-mass of `bodies` from a live flat `positions` array. */
export function computeCenterOfMass(bodies: readonly Body[], positions: Float32Array): { x: number; y: number; z: number } {
  let totalMass = 0;
  let mx = 0;
  let my = 0;
  let mz = 0;
  const n = Math.min(bodies.length, Math.floor(positions.length / 3));
  for (let i = 0; i < n; i++) {
    const m = Math.max(0, bodies[i]!.mass);
    if (m === 0) continue;
    totalMass += m;
    mx += positions[3 * i]! * m;
    my += positions[3 * i + 1]! * m;
    mz += positions[3 * i + 2]! * m;
  }
  if (totalMass <= 0) return { x: 0, y: 0, z: 0 };
  return { x: mx / totalMass, y: my / totalMass, z: mz / totalMass };
}

/** Resolves the desired camera target point for a follow mode, or `null` when follow is off. */
export function resolveCameraFollowTarget(
  mode: CameraFollowTarget,
  bodies: readonly Body[],
  positions: Float32Array,
): { x: number; y: number; z: number } | null {
  if (mode === 'none') return null;
  if (mode === 'com') return computeCenterOfMass(bodies, positions);
  if (mode < 0 || mode >= bodies.length || positions.length < 3 * mode + 3) return null;
  return {
    x: positions[3 * mode]!,
    y: positions[3 * mode + 1]!,
    z: positions[3 * mode + 2]!,
  };
}

/** Smooth exponential lerp factor for camera follow. */
export function lerpCameraTarget(
  current: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
  alpha: number,
): { x: number; y: number; z: number } {
  const t = Math.min(1, Math.max(0, alpha));
  return {
    x: current.x + (target.x - current.x) * t,
    y: current.y + (target.y - current.y) * t,
    z: current.z + (target.z - current.z) * t,
  };
}

/**
 * Computes a boid colour tinted by normalised speed (`0..1`) along a cyan → indigo → violet ramp.
 */
export function boidSpeedColor(speedNorm: number): Rgb01 {
  const t = Math.min(1, Math.max(0, speedNorm));
  // Low speed: cool sky/indigo (#38bdf8 -> #6366f1), high speed: bright cyan/white-violet (#a78bfa -> #e0f2fe)
  if (t < 0.5) {
    const u = t * 2;
    return [0.22 + u * 0.17, 0.74 - u * 0.34, 0.97 - u * 0.02];
  }
  const u = (t - 0.5) * 2;
  return [0.39 + u * 0.48, 0.4 + u * 0.48, 0.95 + u * 0.05];
}

/**
 * Computes a predator/prey colour optionally modulated by normalised energy (`0..1`).
 */
export function predPreyColor(isPredator: boolean, energyNorm = 0.75): Rgb01 {
  const e = 0.55 + 0.45 * Math.min(1, Math.max(0, energyNorm));
  if (isPredator) {
    // Vivid coral/red for predators, brighter when energised.
    return [Math.min(1, 0.96 * e + 0.04), 0.28 * e, 0.28 * e];
  }
  // Crisp emerald/teal for prey.
  return [0.16 * e, Math.min(1, 0.85 * e + 0.05), 0.56 * e];
}

/**
 * Maps a living cell's age (in generations, `>= 1`) to an RGB heatmap pixel:
 * - Newly born (`age === 1`): bright cyan-white
 * - Young (`2..6`): electric cyan → sky blue
 * - Mature (`7..24`): indigo
 * - Long-lived (`25+`): cooling toward deep indigo / slate
 */
export function cellAgeColor(age: number): Rgb255 {
  if (age <= 0) return [11, 15, 25];
  if (age === 1) return [224, 247, 255];
  const t = Math.min(1, Math.log2(age) / 6); // 0 at age 1, ~1 at age 64+
  if (t < 0.35) {
    const u = t / 0.35;
    return [
      Math.round(56 + (34 - 56) * u),
      Math.round(238 + (211 - 238) * u),
      Math.round(255 + (238 - 255) * u),
    ];
  }
  if (t < 0.7) {
    const u = (t - 0.35) / 0.35;
    return [
      Math.round(34 + (99 - 34) * u),
      Math.round(211 + (102 - 211) * u),
      Math.round(238 + (241 - 238) * u),
    ];
  }
  const u = (t - 0.7) / 0.3;
  return [
    Math.round(99 + (51 - 99) * u),
    Math.round(102 + (65 - 102) * u),
    Math.round(241 + (115 - 241) * u),
  ];
}

/** Updates an age buffer in-place from a 0/1 cell snapshot (increments living cells, resets dead cells). */
export function advanceCellAges(ages: Uint16Array, cells: ArrayLike<number>, count: number): void {
  const n = Math.min(count, ages.length);
  for (let i = 0; i < n; i++) {
    if (cells[i]! > 0.5) {
      const next = ages[i]! + 1;
      ages[i] = next > 65535 ? 65535 : next;
    } else {
      ages[i] = 0;
    }
  }
}

/** Computes a zoomed view anchored around a pointer position relative to the viewport centre. */
export function zoomViewAt(view: View, factor: number, px: number, py: number): View {
  const zoom = clampZoom(view.zoom * factor);
  const k = zoom / view.zoom;
  return {
    zoom,
    x: px - (px - view.x) * k,
    y: py - (py - view.y) * k,
  };
}

/** Applies a screen-space pan delta to a view. */
export function panViewBy(view: View, dx: number, dy: number): View {
  return {
    zoom: view.zoom,
    x: view.x + dx,
    y: view.y + dy,
  };
}

/** Default reset view (1× centred). */
export const DEFAULT_VIEW: View = { zoom: 1, x: 0, y: 0 };

/** Whether cell gridlines should render given the current zoom and user toggle. */
export function shouldShowGridlines(enabled: boolean, zoom: number): boolean {
  return enabled && zoom >= 3;
}
