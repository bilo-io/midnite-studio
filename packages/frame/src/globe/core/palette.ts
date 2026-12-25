/**
 * Theme-aware hologram color palettes ("Obsidian Holo" dark + "Architectural
 * Holo-Glass" light) and document theme observer.
 */

export type GlobePalette = {
  isDark: boolean;
  oceanBase: string;
  oceanAlpha: number;
  fresnelInner: string;
  fresnelOuter: string;
  fresnelPower: number;
  scanlineAlpha: number;
  graticuleColor: string;
  graticuleAlpha: number;
  graticuleMajorAlpha: number;
  landBase: string;
  landAlpha: number;
  landDimmed: string;
  landDimmedAlpha: number;
  borderBase: string;
  borderAlpha: number;
  borderHover: string;
  borderSelected: string;
  atmosphereColor: string;
  atmosphereAlpha: number;
  heatStops: readonly [low: string, elevated: string, high: string, critical: string];
};

export const DARK_GLOBE_PALETTE: GlobePalette = {
  isDark: true,
  oceanBase: '#06101f',
  oceanAlpha: 0.86,
  fresnelInner: '#22d3ee',
  fresnelOuter: '#6366f1',
  fresnelPower: 2.8,
  scanlineAlpha: 0.06,
  graticuleColor: '#38bdf8',
  graticuleAlpha: 0.12,
  graticuleMajorAlpha: 0.26,
  landBase: '#0e2c48',
  landAlpha: 0.62,
  landDimmed: '#0a1929',
  landDimmedAlpha: 0.22,
  borderBase: '#38bdf8',
  borderAlpha: 0.48,
  borderHover: '#a5f3fc',
  borderSelected: '#22d3ee',
  atmosphereColor: '#22d3ee',
  atmosphereAlpha: 0.34,
  heatStops: ['#06b6d4', '#f59e0b', '#f97316', '#f43f5e'],
};

export const LIGHT_GLOBE_PALETTE: GlobePalette = {
  isDark: false,
  oceanBase: '#e4effa',
  oceanAlpha: 0.9,
  fresnelInner: '#0284c7',
  fresnelOuter: '#4f46e5',
  fresnelPower: 2.4,
  scanlineAlpha: 0.04,
  graticuleColor: '#0369a1',
  graticuleAlpha: 0.14,
  graticuleMajorAlpha: 0.28,
  landBase: '#b8d0e8',
  landAlpha: 0.56,
  landDimmed: '#cbd5e1',
  landDimmedAlpha: 0.24,
  borderBase: '#0369a1',
  borderAlpha: 0.58,
  borderHover: '#0c4a6e',
  borderSelected: '#0284c7',
  atmosphereColor: '#0284c7',
  atmosphereAlpha: 0.22,
  heatStops: ['#0891b2', '#d97706', '#ea580c', '#dc2626'],
};

export function resolveGlobePalette(isDark: boolean): GlobePalette {
  return isDark ? DARK_GLOBE_PALETTE : LIGHT_GLOBE_PALETTE;
}

export function isDocumentDarkTheme(): boolean {
  if (typeof document === 'undefined') return true;
  return document.documentElement.classList.contains('dark');
}

/** Maps a normalized `[0..1]` intensity value to the theme-aware 4-stop heat ramp. */
export function heatColorForIntensity(intensity: number, palette: GlobePalette): string {
  const c = Math.min(1, Math.max(0, intensity));
  if (c <= 0) return palette.landBase;
  if (c < 0.3) return palette.heatStops[0];
  if (c < 0.6) return palette.heatStops[1];
  if (c < 0.85) return palette.heatStops[2];
  return palette.heatStops[3];
}
