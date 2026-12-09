/**
 * The bilo-assets commit that the showreels, game covers and hero loops load from. Pinned rather than
 * `master`, so a re-cut reaches visitors past the raw.githubusercontent and browser caches: bump it
 * whenever those files change in bilo-assets.
 */
export const ASSETS_COMMIT = '32bafc64231691147f12389f73ffa3d8c9493636';

export const assetsUrl = (path: string) => `https://raw.githubusercontent.com/bilo-io/bilo-assets/${ASSETS_COMMIT}/${path}`;
