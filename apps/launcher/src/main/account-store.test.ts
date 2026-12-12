import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ACCOUNT_FILE, createLauncherAccountStore, type SessionCipher } from './account-store';

const fakeCipher = (available = true): SessionCipher => ({
  isEncryptionAvailable: () => available,
  encryptString: (plain) => Buffer.from([...Buffer.from(plain)].reverse()),
  decryptString: (encrypted) => Buffer.from([...encrypted].reverse()).toString(),
});

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'launcher-account-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('launcher account store', () => {
  it('round-trips the session encrypted, owner-only, and clears it', async () => {
    const store = createLauncherAccountStore(dir, fakeCipher());
    await store.write('{"token":"secret-token"}');
    const raw = await readFile(join(dir, ACCOUNT_FILE), 'utf8');
    expect(raw).not.toContain('secret-token');
    expect((await stat(join(dir, ACCOUNT_FILE))).mode & 0o777).toBe(0o600);
    expect(await createLauncherAccountStore(dir, fakeCipher()).read()).toBe('{"token":"secret-token"}');
    await store.clear();
    expect(await store.read()).toBeNull();
  });

  it('holds the session in memory only when the keychain is unavailable', async () => {
    const store = createLauncherAccountStore(dir, fakeCipher(false));
    await store.write('{"token":"t"}');
    expect(await store.read()).toBe('{"token":"t"}');
    await expect(stat(join(dir, ACCOUNT_FILE))).rejects.toThrow();
  });
});
