/**
 * Pure horizon-culling and greedy 2D bounding-box de-overlapper for
 * front-hemisphere globe annotations.
 */

import type { GlobeAnnotation, Iso2Code } from '@midnite/studio-shared';

import type { Quat } from './arcball';
import { latLonToVec3, projectPointToScreen } from './geo-math';

export type ProjectedAnnotation = {
  annotation: GlobeAnnotation;
  x: number;
  y: number;
  z: number;
  opacity: number;
  isFocus: boolean;
};

export type LayoutAnnotationsInput = {
  annotations: readonly GlobeAnnotation[];
  centroidByIso2: ReadonlyMap<Iso2Code, readonly [lat: number, lon: number]>;
  quaternion: Quat;
  width: number;
  height: number;
  zoom: number;
  activeCountry: Iso2Code | null;
  hoveredCountry: Iso2Code | null;
  maxPins: number;
};

type Box = { left: number; top: number; right: number; bottom: number };

function boxesOverlap(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * Projects annotations onto screen space, culls back-hemisphere pins (`z < 0.12`),
 * sorts by focus / user-note / priority / frontness, and greedily de-overlaps.
 */
export function layoutGlobeAnnotations(input: LayoutAnnotationsInput): ProjectedAnnotation[] {
  const {
    annotations,
    centroidByIso2,
    quaternion,
    width,
    height,
    zoom,
    activeCountry,
    hoveredCountry,
    maxPins,
  } = input;

  if (annotations.length === 0 || width <= 0 || height <= 0 || maxPins <= 0) return [];

  const candidates: ProjectedAnnotation[] = [];
  for (const annotation of annotations) {
    const anchor = annotation.anchor ?? centroidByIso2.get(annotation.countryIso2);
    if (!anchor) continue;
    const vec = latLonToVec3(anchor[0], anchor[1], 1.008);
    const proj = projectPointToScreen(vec, quaternion, width, height, zoom);
    if (!proj.visible) continue;
    // Skip pins far outside the canvas bounds.
    if (proj.x < 12 || proj.x > width - 12 || proj.y < 16 || proj.y > height - 16) continue;
    const isFocus =
      annotation.countryIso2 === activeCountry || annotation.countryIso2 === hoveredCountry;
    candidates.push({
      annotation,
      x: proj.x,
      y: proj.y,
      z: proj.z,
      opacity: proj.opacity,
      isFocus,
    });
  }

  candidates.sort((a, b) => {
    if (a.isFocus !== b.isFocus) return a.isFocus ? -1 : 1;
    const aUser = a.annotation.tone === 'user' ? 1 : 0;
    const bUser = b.annotation.tone === 'user' ? 1 : 0;
    if (aUser !== bUser) return bUser - aUser;
    const pDiff = (b.annotation.priority ?? 0) - (a.annotation.priority ?? 0);
    if (pDiff !== 0) return pDiff;
    return b.z - a.z;
  });

  const placed: ProjectedAnnotation[] = [];
  const boxes: Box[] = [];
  const STACK_STEP_PX = 26;

  for (const item of candidates) {
    if (placed.length >= maxPins && !item.isFocus) break;
    const pillWidth = Math.min(148, Math.max(48, item.annotation.label.length * 6.5 + 22));
    const pillHeight = 22;
    const boxForY = (yPos: number): Box => ({
      left: item.x - pillWidth * 0.5 - 4,
      right: item.x + pillWidth * 0.5 + 4,
      top: yPos - pillHeight - 10,
      bottom: yPos + 4,
    });

    let y = item.y;
    let box = boxForY(y);
    if (boxes.some((b) => boxesOverlap(box, b))) {
      if (!item.isFocus) continue;
      // Stack colliding focus annotations cleanly above (or below if near top edge) so both stay legible.
      let resolved = false;
      for (let step = 1; step <= 4; step++) {
        const upY = item.y - step * STACK_STEP_PX;
        if (upY >= pillHeight + 12) {
          const upBox = boxForY(upY);
          if (!boxes.some((b) => boxesOverlap(upBox, b))) {
            y = upY;
            box = upBox;
            resolved = true;
            break;
          }
        }
        const downY = item.y + step * STACK_STEP_PX;
        if (downY <= height - 8) {
          const downBox = boxForY(downY);
          if (!boxes.some((b) => boxesOverlap(downBox, b))) {
            y = downY;
            box = downBox;
            resolved = true;
            break;
          }
        }
      }
      if (!resolved) {
        y = Math.max(pillHeight + 12, item.y - STACK_STEP_PX);
        box = boxForY(y);
      }
    }
    placed.push({ ...item, y });
    boxes.push(box);
  }

  return placed;
}
