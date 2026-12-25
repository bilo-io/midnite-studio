/**
 * `@midnite/studio-frame/globe` — reusable Layer-1 3D Hologram Arcball Globe
 * subpath entry. Kept off `@midnite/studio-frame`'s root barrel so `three` and
 * Natural Earth 1:110m TopoJSON load strictly in a lazy chunk.
 */

export { HologramGlobe, type HologramGlobeProps } from './ui/hologram-globe';
export { GlobeTile, type GlobeTileProps } from './ui/globe-tile';
export { GlobeFilterHud, type GlobeFilterHudProps } from './ui/globe-filter-hud';
export { GlobeAnnotations, type GlobeAnnotationsProps } from './ui/globe-annotations';
export { GlobeTooltip, type GlobeTooltipProps } from './ui/globe-tooltip';

export {
  EMPTY_GLOBE_FILTERS,
  evaluateGlobeFilters,
  searchGlobeEntities,
  toggleInList,
  type GlobeFilterResult,
  type GlobeFilterState,
  type GlobeSearchMatch,
} from './core/filter-engine';

export {
  BLOC_LABELS,
  CONTINENT_LABELS,
  COUNTRY_BY_ISO2,
  COUNTRY_CATALOG,
  COUNTRY_NUMERIC_TO_ISO2,
  HEMISPHERE_LABELS,
  type CountryMeta,
} from './core/country-catalog';

export {
  DARK_GLOBE_PALETTE,
  LIGHT_GLOBE_PALETTE,
  heatColorForIntensity,
  resolveGlobePalette,
  type GlobePalette,
} from './core/palette';

export type {
  CountryHighlightStyle,
  GlobeFrameState,
  GlobeRenderBackend,
  ResolvedCountryStyle,
} from './renderers/types';
