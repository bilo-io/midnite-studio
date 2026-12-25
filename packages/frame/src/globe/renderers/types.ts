/**
 * Narrow seam shared by the Three.js WebGL hologram renderer and the automatic
 * 2D Canvas orthographic fallback.
 */

import type { Iso2Code } from '@midnite/studio-shared';

import type { Quat } from '../core/arcball';
import type { GlobePalette } from '../core/palette';

export type CountryHighlightStyle = {
  /** Fill tint in hex (`#rrggbb`); overrides default land tint or heat ramp. */
  fill?: string;
  /** Fill opacity `0..1` (default `0.62`). */
  fillOpacity?: number;
  /** Border stroke color override. */
  borderColor?: string;
  /** `0..1` normalized intensity (maps through `palette.heatStops` when `fill` is omitted). */
  intensity?: number;
  /** Subtle radial pulse halo on the country centroid (paused under reduced motion / blur). */
  pulse?: boolean;
};

export type ResolvedCountryStyle = {
  fillHex: string;
  fillAlpha: number;
  borderHex: string;
  borderAlpha: number;
  pulse: boolean;
  hovered: boolean;
  selected: boolean;
};

export type GlobeFrameState = {
  quaternion: Quat;
  zoom: number;
  timeSec: number;
  reducedMotion: boolean;
};

export interface GlobeRenderBackend {
  readonly kind: 'webgl' | 'canvas2d';
  resize(width: number, height: number, dpr: number): void;
  setTheme(palette: GlobePalette): void;
  setCountryStyles(styles: ReadonlyMap<Iso2Code, ResolvedCountryStyle>): void;
  render(frame: GlobeFrameState): void;
  dispose(): void;
}
