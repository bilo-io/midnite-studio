/**
 * Automatic 2D Canvas fallback renderer implementing `GlobeRenderBackend`.
 *
 * Shares the exact same `projectPointToScreen` projection math as the WebGL
 * renderer so arcball interaction, picking, and annotations align seamlessly
 * under jsdom, headless GPU-less environments, or WebGL context loss.
 */

import type { Iso2Code } from '@midnite/studio-shared';

import {
  globeScreenRadiusPx,
  latLonToVec3,
  projectPointToScreen,
} from '../core/geo-math';
import type { GlobePalette } from '../core/palette';
import type { DecodedCountryGeometry } from '../core/topo-decode';
import type { GlobeFrameState, GlobeRenderBackend, ResolvedCountryStyle } from './types';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha)).toFixed(3)})`;
}

export function createGlobeCanvas2DRenderer(
  canvas: HTMLCanvasElement,
  geometries: readonly DecodedCountryGeometry[],
  centroidByIso2: ReadonlyMap<Iso2Code, readonly [lat: number, lon: number]>,
  initialPalette: GlobePalette,
): GlobeRenderBackend {
  let ctx: CanvasRenderingContext2D | null = null;
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
  if (!isJsdom) {
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
  }

  let palette = initialPalette;
  let width = 300;
  let height = 300;
  let dpr = 1;
  let styles: ReadonlyMap<Iso2Code, ResolvedCountryStyle> = new Map();

  // Precompute unit-sphere points per country ring once.
  const precomputed = geometries.map((country) => ({
    iso2: country.iso2,
    rings: country.polygons.map((poly) =>
      poly.outer.map(([lon, lat]) => latLonToVec3(lat, lon, 1.004)),
    ),
  }));

  return {
    kind: 'canvas2d',
    resize(nextWidth, nextHeight, nextDpr) {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      dpr = Math.min(nextDpr, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    },
    setTheme(nextPalette) {
      palette = nextPalette;
    },
    setCountryStyles(nextStyles) {
      styles = nextStyles;
    },
    render(frame: GlobeFrameState) {
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;
      const radius = globeScreenRadiusPx(width, height, frame.zoom);

      // 1. Outer atmosphere glow
      const halo = ctx.createRadialGradient(cx, cy, radius * 0.88, cx, cy, radius * 1.14);
      halo.addColorStop(0, hexToRgba(palette.atmosphereColor, palette.atmosphereAlpha));
      halo.addColorStop(1, hexToRgba(palette.atmosphereColor, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.14, 0, Math.PI * 2);
      ctx.fill();

      // 2. Ocean sphere with Fresnel edge gradient
      const oceanGrad = ctx.createRadialGradient(
        cx - radius * 0.25,
        cy - radius * 0.25,
        radius * 0.1,
        cx,
        cy,
        radius,
      );
      oceanGrad.addColorStop(0, hexToRgba(palette.oceanBase, palette.oceanAlpha));
      oceanGrad.addColorStop(0.82, hexToRgba(palette.oceanBase, palette.oceanAlpha));
      oceanGrad.addColorStop(1, hexToRgba(palette.fresnelInner, 0.55));
      ctx.fillStyle = oceanGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Clip interior to sphere silhouette
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.clip();

      // 3. Subtle graticule lines
      ctx.lineWidth = 0.75;
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.strokeStyle = hexToRgba(
          palette.graticuleColor,
          lat === 0 ? palette.graticuleMajorAlpha : palette.graticuleAlpha,
        );
        ctx.beginPath();
        let penDown = false;
        for (let lon = -180; lon <= 180; lon += 10) {
          const p = projectPointToScreen(
            latLonToVec3(lat, lon, 1.002),
            frame.quaternion,
            width,
            height,
            frame.zoom,
          );
          if (p.z > 0.02) {
            if (!penDown) {
              ctx.moveTo(p.x, p.y);
              penDown = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          } else {
            penDown = false;
          }
        }
        ctx.stroke();
      }

      // 4. Country polygons (front hemisphere)
      for (const country of precomputed) {
        const st = styles.get(country.iso2);
        const fillStyle = hexToRgba(
          st ? st.fillHex : palette.landBase,
          st ? st.fillAlpha : palette.landAlpha,
        );
        const strokeStyle = hexToRgba(
          st?.hovered
            ? palette.borderHover
            : st?.selected
              ? palette.borderSelected
              : st
                ? st.borderHex
                : palette.borderBase,
          st?.hovered || st?.selected ? 1 : (st ? st.borderAlpha : palette.borderAlpha),
        );
        ctx.fillStyle = fillStyle;
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = st?.hovered || st?.selected ? 1.6 : 0.8;

        for (const ring of country.rings) {
          let visibleCount = 0;
          const projected = ring.map((v) => {
            const p = projectPointToScreen(v, frame.quaternion, width, height, frame.zoom);
            if (p.z > -0.05) visibleCount++;
            return p;
          });
          if (visibleCount < 3) continue;

          ctx.beginPath();
          let started = false;
          for (const p of projected) {
            if (p.z <= -0.05) {
              started = false;
              continue;
            }
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }

      // 5. Pulse rings
      for (const [iso2, st] of styles) {
        if (!st.pulse) continue;
        const anchor = centroidByIso2.get(iso2);
        if (!anchor) continue;
        const p = projectPointToScreen(
          latLonToVec3(anchor[0], anchor[1], 1.008),
          frame.quaternion,
          width,
          height,
          frame.zoom,
        );
        if (p.z <= 0.12) continue;
        const cycle = frame.reducedMotion ? 0.25 : (frame.timeSec * 0.75) % 1;
        const ringR = 4 + cycle * 9;
        ctx.strokeStyle = hexToRgba(st.fillHex, (1 - cycle) * 0.8);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();

      // 6. Crisp Fresnel outer rim stroke
      ctx.strokeStyle = hexToRgba(palette.fresnelInner, 0.5);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    },
    dispose() {
      ctx = null;
    },
  };
}
