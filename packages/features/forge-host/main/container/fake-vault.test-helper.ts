import type { VaultRead } from '@midnite/studio-runtime';

import type { ForgeHostVault } from './forgejo-secrets';

/** An in-memory vault with switches for the failure modes the forge host must respect. */
export function fakeVault(
  options: { available?: boolean; readFailure?: 'locked' | 'denied' | 'unavailable'; dropWrites?: boolean } = {},
): ForgeHostVault & { entries: Map<string, string>; writes: string[] } {
  const entries = new Map<string, string>();
  const writes: string[] = [];
  return {
    entries,
    writes,
    isAvailable: () => options.available ?? true,
    read: async (ns, key): Promise<VaultRead> => {
      if (options.readFailure) return { ok: false, kind: options.readFailure };
      const value = entries.get(`${ns}:${key}`);
      return value === undefined ? { ok: false, kind: 'absent' } : { ok: true, value };
    },
    set: async (ns, key, value) => {
      writes.push(`${ns}:${key}`);
      if (!options.dropWrites) entries.set(`${ns}:${key}`, value);
    },
  };
}
