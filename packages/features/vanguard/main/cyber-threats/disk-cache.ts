/**
 * Atomic disk cache for Global Cyberattack Map snapshots at
 * `<userData>/vanguard/cyber-threats-cache.json`.
 *
 * Uses `.tmp` + `rename` with `0o600` file permissions and validates reads
 * through `CyberThreatSnapshotSchema` so corrupt files are cleanly ignored.
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  CyberThreatSnapshotSchema,
  type CyberThreatSnapshot,
} from '@midnite/studio-shared';

export const CYBER_THREATS_CACHE_REL = join('vanguard', 'cyber-threats-cache.json');

export interface CyberThreatsDiskCache {
  read(): Promise<CyberThreatSnapshot | null>;
  write(snapshot: CyberThreatSnapshot): Promise<void>;
}

export function createCyberThreatsDiskCache(userData: string): CyberThreatsDiskCache {
  const filePath = join(userData, CYBER_THREATS_CACHE_REL);
  const tmpPath = `${filePath}.tmp`;

  return {
    async read() {
      try {
        const raw = await readFile(filePath, 'utf8');
        const parsed: unknown = JSON.parse(raw);
        const result = CyberThreatSnapshotSchema.safeParse(parsed);
        return result.success ? result.data : null;
      } catch {
        return null;
      }
    },
    async write(snapshot) {
      await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
      await writeFile(tmpPath, JSON.stringify(snapshot), { encoding: 'utf8', mode: 0o600 });
      await rename(tmpPath, filePath);
    },
  };
}
