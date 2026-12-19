// Imported by next.config.ts, which Next loads without the tsconfig path map,
// so this file imports nothing; the test holds MEDIA_PATH to shared's CONFIG_MEDIA_PATH.
export const MEDIA_PATH = '/media';

/**
 * `/media/config/<name>` → the Blob store's public URL for `config/<name>`
 * (Phase 157 Theme F). Only an `https:` base is used, and only the `config/`
 * prefix the upload route writes is exposed.
 */
export function mediaRewrites(base: string | undefined): { source: string; destination: string }[] {
  if (!base?.trim()) return [];
  let origin: string;
  try {
    const url = new URL(base.trim());
    if (url.protocol !== 'https:') return [];
    origin = url.origin;
  } catch {
    return [];
  }
  return [{ source: `${MEDIA_PATH}/config/:name`, destination: `${origin}/config/:name` }];
}
