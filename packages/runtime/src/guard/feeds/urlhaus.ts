import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseUrlhausHosts } from '../checks/sites';
import type { FeedFetch } from './osv';

/** URLhaus's plain-text list of online malware URLs (CC0), pulled whole and matched on this Mac. */
export const URLHAUS_URL = 'https://urlhaus.abuse.ch/downloads/text_online/';

export interface UrlhausOptions {
  fetch: FeedFetch;
  /** `<userData>/security/feeds/urlhaus`. */
  cacheDir: string;
}

/**
 * The hosts URLhaus lists, for the sites check. Only the hosts are cached, never the listed URLs. A failed download,
 * or one with no host in it (an error page), falls back to the cache; with neither it throws, so the sweep records
 * the input as skipped rather than reading "nothing is listed".
 */
export async function loadUrlhausHosts(options: UrlhausOptions): Promise<string[]> {
  const file = join(options.cacheDir, 'hosts.json');
  try {
    const res = await options.fetch(URLHAUS_URL);
    if (res.ok) {
      const hosts = parseUrlhausHosts(await res.text());
      if (hosts.length > 0) {
        try {
          await mkdir(options.cacheDir, { recursive: true, mode: 0o700 });
          await writeFile(`${file}.tmp`, JSON.stringify(hosts), 'utf8');
          await rename(`${file}.tmp`, file);
        } catch {
          // cache is best-effort
        }
        return hosts;
      }
    }
  } catch {
    // network failure or the switch is off: fall through to the cache
  }
  try {
    const cached = JSON.parse(await readFile(file, 'utf8')) as unknown;
    if (Array.isArray(cached) && cached.length > 0 && cached.every((h) => typeof h === 'string')) return cached as string[];
  } catch {
    // no cache
  }
  throw new Error('the URLhaus feed is unavailable');
}
