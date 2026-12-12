import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { AccountSessionStore } from '@midnite/studio-runtime/account/account-service';

/**
 * The launcher's Midnyte Account session store (Phase 156 Theme C).
 *
 * Studio keeps its session in the runtime vault's `midnite-account` namespace;
 * the launcher is off the graph and composes no vault, so it keeps the same JSON
 * in its own `midnite-account.vault.json`, encrypted with the injected cipher
 * (Electron `safeStorage` in production — the launcher's own keychain item). With
 * no working keychain the session is held in memory for this run and never
 * written, the runtime vault's `whenUnavailable: 'session'`.
 */

export interface SessionCipher {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export const ACCOUNT_FILE = 'midnite-account.vault.json';

export function createLauncherAccountStore(userData: string, cipher: SessionCipher): AccountSessionStore {
  const file = join(userData, ACCOUNT_FILE);
  let memory: string | null = null;
  return {
    async read() {
      if (memory !== null) return memory;
      if (!cipher.isEncryptionAvailable()) return null;
      try {
        const stored = JSON.parse(await readFile(file, 'utf8')) as { version?: number; session?: string };
        if (stored.version !== 1 || typeof stored.session !== 'string') return null;
        return cipher.decryptString(Buffer.from(stored.session, 'base64'));
      } catch {
        return null;
      }
    },
    async write(value) {
      if (!cipher.isEncryptionAvailable()) {
        memory = value;
        return;
      }
      memory = null;
      const body = JSON.stringify({ version: 1, session: cipher.encryptString(value).toString('base64') });
      await mkdir(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, body, { mode: 0o600 });
      await rename(temp, file);
    },
    async clear() {
      memory = null;
      await rm(file, { force: true });
    },
  };
}
