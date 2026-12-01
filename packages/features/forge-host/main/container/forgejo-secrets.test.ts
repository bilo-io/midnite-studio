import { describe, expect, it } from 'vitest';

import { fakeVault } from './fake-vault.test-helper';
import { ensureForgejoLfsSecret, ensureForgejoSecrets, FORGE_HOST_VAULT_KEYS } from './forgejo-secrets';

describe('ensureForgejoSecrets', () => {
  it('generates each secret once into the forge-host namespace, then reuses it', async () => {
    const vault = fakeVault();
    const first = await ensureForgejoSecrets(vault);
    expect(first.ok && first.generated).toBe(true);
    expect(vault.writes).toEqual(Object.values(FORGE_HOST_VAULT_KEYS).map((k) => `forge-host:${k}`));
    const second = await ensureForgejoSecrets(vault);
    expect(second.ok && second.generated).toBe(false);
    expect(first.ok && second.ok && second.secrets).toEqual(first.ok && first.secrets);
    expect(vault.writes).toHaveLength(3);
  });

  it('makes JWT_SECRET 32 bytes of raw-URL base64 and the rest long and distinct', async () => {
    const result = await ensureForgejoSecrets(fakeVault());
    if (!result.ok) throw new Error(result.message);
    expect(result.secrets.jwtSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.secrets.secretKey.length).toBeGreaterThanOrEqual(64);
    expect(new Set(Object.values(result.secrets)).size).toBe(3);
  });

  it.each(['locked', 'denied', 'unavailable'] as const)('never mints a replacement when the vault is %s', async (kind) => {
    const vault = fakeVault({ readFailure: kind });
    const result = await ensureForgejoSecrets(vault);
    expect(result.ok).toBe(false);
    expect(vault.writes).toHaveLength(0);
  });

  it('refuses without encryption, and notices a write the vault dropped', async () => {
    expect((await ensureForgejoSecrets(fakeVault({ available: false }))).ok).toBe(false);
    expect(await ensureForgejoSecrets(fakeVault({ dropWrites: true }))).toEqual({
      ok: false,
      message: 'The vault did not keep the forge key.',
    });
  });
});

describe('ensureForgejoLfsSecret', () => {
  it('mints the LFS JWT secret once, beside the other keys, and reuses it', async () => {
    const vault = fakeVault();
    const first = await ensureForgejoLfsSecret(vault);
    expect(first).toMatchObject({ ok: true, generated: true });
    expect(first.ok && first.lfsJwtSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(vault.writes).toEqual(['forge-host:forgejo.lfs-jwt-secret']);
    const second = await ensureForgejoLfsSecret(vault);
    expect(second.ok && second.generated).toBe(false);
    expect(second.ok && first.ok && second.lfsJwtSecret).toBe(first.ok && first.lfsJwtSecret);
    expect(vault.writes).toHaveLength(1);
  });

  it.each(['locked', 'denied', 'unavailable'] as const)('never re-mints while the vault is %s', async (kind) => {
    const vault = fakeVault({ readFailure: kind });
    expect((await ensureForgejoLfsSecret(vault)).ok).toBe(false);
    expect(vault.writes).toHaveLength(0);
  });

  it('refuses without encryption, and notices a dropped write', async () => {
    expect((await ensureForgejoLfsSecret(fakeVault({ available: false }))).ok).toBe(false);
    expect(await ensureForgejoLfsSecret(fakeVault({ dropWrites: true }))).toEqual({ ok: false, message: 'The vault did not keep the forge key.' });
  });
});
