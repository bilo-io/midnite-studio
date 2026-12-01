import { randomBytes } from 'node:crypto';

import type { VaultRead } from '@midnite/studio-runtime';

/**
 * Forgejo's own secrets (Phase 119 Theme B), generated once and held in the runtime vault's
 * `forge-host` namespace — never written to disk in plaintext. They must be stable: a `SECRET_KEY`
 * that changed between launches would leave every encrypted column in the forge's database
 * unreadable. So a secret is generated only when the vault says it is *absent*; a locked, denied or
 * unavailable vault stops the start instead of minting a replacement.
 */

/** The slice of the runtime's `VaultClient` the forge host uses. Structural, so tests pass a map. */
export type ForgeHostVault = {
  isAvailable(): boolean;
  read(namespace: 'forge-host' | 'forge-accounts', key: string): Promise<VaultRead>;
  set(namespace: 'forge-host' | 'forge-accounts', key: string, value: string): Promise<void>;
};

export type ForgejoSecrets = { secretKey: string; internalToken: string; jwtSecret: string };

export const FORGE_HOST_VAULT_KEYS = {
  secretKey: 'forgejo.secret-key',
  internalToken: 'forgejo.internal-token',
  jwtSecret: 'forgejo.jwt-secret',
} as const satisfies Record<keyof ForgejoSecrets, string>;

/**
 * `JWT_SECRET` must be 32 bytes, raw-URL base64 (43 characters); the other two are opaque strings,
 * given the same 384 bits of entropy.
 */
const GENERATORS: Record<keyof ForgejoSecrets, () => string> = {
  secretKey: () => randomBytes(48).toString('base64url'),
  internalToken: () => randomBytes(48).toString('base64url'),
  jwtSecret: () => randomBytes(32).toString('base64url'),
};

export type SecretsOutcome = { ok: true; secrets: ForgejoSecrets; generated: boolean } | { ok: false; message: string };

export async function ensureForgejoSecrets(vault: ForgeHostVault): Promise<SecretsOutcome> {
  if (!vault.isAvailable()) return { ok: false, message: 'The vault is unavailable, so the forge cannot keep its keys.' };
  const secrets: Partial<ForgejoSecrets> = {};
  let generated = false;
  for (const field of Object.keys(FORGE_HOST_VAULT_KEYS) as (keyof ForgejoSecrets)[]) {
    const vaultKey = FORGE_HOST_VAULT_KEYS[field];
    const read = await vault.read('forge-host', vaultKey);
    if (read.ok) {
      secrets[field] = read.value;
      continue;
    }
    if (read.kind !== 'absent') return { ok: false, message: `The vault is ${read.kind}; unlock it to start the forge.` };
    const value = GENERATORS[field]();
    await vault.set('forge-host', vaultKey, value);
    // Read back: a vault that silently dropped the write would hand Forgejo a key it forgets on quit.
    const check = await vault.read('forge-host', vaultKey);
    if (!check.ok || check.value !== value) return { ok: false, message: 'The vault did not keep the forge key.' };
    secrets[field] = value;
    generated = true;
  }
  return { ok: true, secrets: secrets as ForgejoSecrets, generated };
}

/**
 * The LFS server's JWT secret (Phase 119 Theme I), kept beside `SECRET_KEY` under its own key so the three
 * secrets above stay exactly as they were (a vault written before this theme gains one entry, nothing moves).
 * The same rule holds: minted only when the vault says *absent*, never while it is locked, denied or unavailable
 * (a replacement would invalidate every LFS token in flight). 32 bytes, raw-URL base64, as Forgejo expects.
 */
export const FORGE_HOST_LFS_VAULT_KEY = 'forgejo.lfs-jwt-secret';

export type LfsSecretOutcome =
  { ok: true; lfsJwtSecret: string; generated: boolean } | { ok: false; message: string };

export async function ensureForgejoLfsSecret(vault: ForgeHostVault): Promise<LfsSecretOutcome> {
  if (!vault.isAvailable())
    return { ok: false, message: 'The vault is unavailable, so the forge cannot keep its keys.' };
  const read = await vault.read('forge-host', FORGE_HOST_LFS_VAULT_KEY);
  if (read.ok) return { ok: true, lfsJwtSecret: read.value, generated: false };
  if (read.kind !== 'absent')
    return { ok: false, message: `The vault is ${read.kind}; unlock it to start the forge.` };
  const value = randomBytes(32).toString('base64url');
  await vault.set('forge-host', FORGE_HOST_LFS_VAULT_KEY, value);
  const check = await vault.read('forge-host', FORGE_HOST_LFS_VAULT_KEY);
  if (!check.ok || check.value !== value)
    return { ok: false, message: 'The vault did not keep the forge key.' };
  return { ok: true, lfsJwtSecret: value, generated: true };
}
