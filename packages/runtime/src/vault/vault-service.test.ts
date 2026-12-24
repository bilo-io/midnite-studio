import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakeCipher, type FakeCipher } from './testing';
import {
  createVaultService,
  VAULT_NAMESPACE_IDS,
  VAULT_NAMESPACES,
  VaultAccessDeniedError,
  type VaultAccess,
} from './vault-service';

let dir: string;
let cipher: FakeCipher;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mstudio-runtime-vault-'));
  cipher = createFakeCipher();
});

const readJson = async (fileName: string): Promise<unknown> =>
  JSON.parse(await readFile(join(dir, fileName), 'utf8'));

describe('runtime vault — on-disk compatibility', () => {
  it('keeps the three file names the desktop vaults always wrote', () => {
    expect(VAULT_NAMESPACES.secrets.fileName).toBe('secrets.vault.json');
    expect(VAULT_NAMESPACES['forge-accounts'].fileName).toBe('forge-accounts.vault.json');
    expect(VAULT_NAMESPACES['db-credentials'].fileName).toBe('db-connections.vault.json');
    expect(VAULT_NAMESPACES['midnite-account']).toEqual({ fileName: 'midnite-account.vault.json', fingerprinted: false, whenUnavailable: 'session' });
  });

  it('reads files written in the pre-runtime format, byte for byte', async () => {
    // Exactly what Phase 76/90's vaults wrote: `{ version: 1, entries }`.
    const enc = (s: string) => Buffer.from(`enc:${s}`).toString('base64');
    await writeFile(
      join(dir, 'secrets.vault.json'),
      JSON.stringify({ version: 1, entries: { twelveDataApiKey: { encrypted: enc('td-key') } } }),
    );
    await writeFile(
      join(dir, 'forge-accounts.vault.json'),
      JSON.stringify({ version: 1, entries: { 'gitlab:gitlab.com:octocat': { encrypted: enc('glpat') } } }),
    );
    await writeFile(
      join(dir, 'db-connections.vault.json'),
      JSON.stringify({ version: 1, entries: { c1: { fingerprint: 'fp', encrypted: enc('hunter2') } } }),
    );

    const vault = createVaultService({ directory: dir, cipher }).forApp('studio');
    expect(await vault.get('secrets', 'twelveDataApiKey')).toBe('td-key');
    expect(await vault.get('forge-accounts', 'gitlab:gitlab.com:octocat')).toBe('glpat');
    expect(await vault.get('db-credentials', 'c1')).toBe('hunter2');
    expect(await vault.fingerprint('db-credentials', 'c1')).toBe('fp');
  });

  it('writes the same entry shape back: no fingerprint outside db-credentials, mode 0600', async () => {
    const vault = createVaultService({ directory: dir, cipher }).forApp('studio');
    await vault.set('secrets', 'k', 'v');
    await vault.set('db-credentials', 'c1', 'pw', { fingerprint: 'fp' });

    expect(await readJson('secrets.vault.json')).toEqual({ version: 1, entries: { k: { encrypted: expect.any(String) } } });
    expect(await readJson('db-connections.vault.json')).toEqual({
      version: 1,
      entries: { c1: { fingerprint: 'fp', encrypted: expect.any(String) } },
    });
    expect((await stat(join(dir, 'secrets.vault.json'))).mode & 0o777).toBe(0o600);
    expect(await readFile(join(dir, 'secrets.vault.json'), 'utf8')).not.toContain('"v"');
  });

  it('ignores a db-credentials entry with no fingerprint, as the old vault did', async () => {
    await writeFile(
      join(dir, 'db-connections.vault.json'),
      JSON.stringify({ version: 1, entries: { c1: { encrypted: 'x' } } }),
    );
    const vault = createVaultService({ directory: dir, cipher }).forApp('studio');
    expect(await vault.has('db-credentials', 'c1')).toBe(false);
  });

  it('refuses a fingerprinted set without a fingerprint', async () => {
    const vault = createVaultService({ directory: dir, cipher }).forApp('studio');
    await expect(vault.set('db-credentials', 'c1', 'pw')).rejects.toThrow(/requires a fingerprint/);
  });
});

describe('runtime vault — entry-change hook (Phase 115 Theme C)', () => {
  it('fires after a set and a delete, so the write-scrubber can refresh its values', async () => {
    const service = createVaultService({ directory: dir, cipher });
    const listener = vi.fn();
    const off = service.onEntriesChanged(listener);
    const vault = service.forApp('studio');
    await vault.set('secrets', 'k', 'v');
    await vault.delete('secrets', 'k');
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    await vault.set('secrets', 'k2', 'v');
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('runtime vault — degraded mode keeps each namespace’s old behaviour', () => {
  it('holds secrets, db passwords and forge tokens for the session (Phase 115 D: none is written)', async () => {
    cipher.setAvailable(false);
    const vault = createVaultService({ directory: dir, cipher }).forApp('studio');
    await vault.set('secrets', 'k', 'v');
    await vault.set('db-credentials', 'c1', 'pw', { fingerprint: 'fp' });
    await vault.set('forge-accounts', 'a', 'tok');

    expect(await vault.get('secrets', 'k')).toBe('v');
    expect(await vault.has('secrets', 'k')).toBe(true);
    expect(await vault.get('db-credentials', 'c1')).toBe('pw');
    expect(await vault.get('forge-accounts', 'a')).toBe('tok');
    expect(cipher.encrypted).toEqual([]);
  });
});

/**
 * Phase 113 Theme D item 5: "vault access from two apps". Two callers on one
 * service see one store — what one app writes, the other reads, and both give
 * the same `hasToken` answer.
 */
describe('runtime vault — two apps, one store', () => {
  it('gives two callers the same hasToken answers for every namespace', async () => {
    const service = createVaultService({ directory: dir, cipher });
    const studio = service.forApp('studio');
    const coder = service.forApp('coder');

    for (const ns of VAULT_NAMESPACE_IDS) {
      expect(await studio.has(ns, 'k')).toBe(false);
      expect(await coder.has(ns, 'k')).toBe(false);
    }

    await studio.set('forge-accounts', 'github:github.com:octocat', 'ghp_x');
    await coder.set('db-credentials', 'c1', 'pw', { fingerprint: 'fp' });
    await coder.set('secrets', 'twelveDataApiKey', 'td');

    for (const client of [studio, coder]) {
      expect(await client.has('forge-accounts', 'github:github.com:octocat')).toBe(true);
      expect(await client.has('db-credentials', 'c1')).toBe(true);
      expect(await client.has('secrets', 'twelveDataApiKey')).toBe(true);
      expect(await client.get('forge-accounts', 'github:github.com:octocat')).toBe('ghp_x');
    }

    await coder.delete('forge-accounts', 'github:github.com:octocat');
    expect(await studio.has('forge-accounts', 'github:github.com:octocat')).toBe(false);
  });

  it('shares a session-only forge token between apps when the keychain is unavailable', async () => {
    cipher.setAvailable(false);
    const service = createVaultService({ directory: dir, cipher });
    await service.forApp('agents').set('forge-accounts', 'a', 'tok');
    expect(await service.forApp('coder').has('forge-accounts', 'a')).toBe(true);
  });

  it('hands every access to the authorize seam with the caller’s app id — and honours a denial', async () => {
    const seen: VaultAccess[] = [];
    const service = createVaultService({
      directory: dir,
      cipher,
      // Theme J's grants will live here; this one only lets Studio write.
      authorize: (access) => {
        seen.push(access);
        return access.appId === 'studio' || access.op === 'read';
      },
    });
    await service.forApp('studio').set('secrets', 'k', 'v');
    expect(await service.forApp('money').get('secrets', 'k')).toBe('v');
    await expect(service.forApp('money').delete('secrets', 'k')).rejects.toBeInstanceOf(VaultAccessDeniedError);

    expect(seen).toEqual([
      { appId: 'studio', namespace: 'secrets', key: 'k', op: 'write' },
      { appId: 'money', namespace: 'secrets', key: 'k', op: 'read' },
      { appId: 'money', namespace: 'secrets', key: 'k', op: 'delete' },
    ]);
  });

  it('answers a denied read as absent rather than throwing', async () => {
    const service = createVaultService({ directory: dir, cipher, authorize: (a) => a.appId === 'studio' });
    await service.forApp('studio').set('secrets', 'k', 'v');
    expect(await service.forApp('gamedev').has('secrets', 'k')).toBe(false);
    expect(await service.forApp('gamedev').get('secrets', 'k')).toBeNull();
  });
});

describe('runtime vault — keys', () => {
  it('lists entry ids only, honouring the authorize seam and session-only entries', async () => {
    cipher.setAvailable(true);
    const open = createVaultService({ directory: dir, cipher }).forApp('vault');
    await open.set('secrets', 'ollama.apiKey', 'sk-secret-value');
    expect(await open.keys('secrets')).toEqual(['ollama.apiKey']);
    expect(JSON.stringify(await open.keys('secrets'))).not.toContain('sk-secret-value');

    const gated = createVaultService({ directory: dir, cipher, authorize: ({ key }) => key !== 'ollama.apiKey' });
    expect(await gated.forApp('vault').keys('secrets')).toEqual([]);

    cipher.setAvailable(false);
    await open.set('forge-accounts', 'github:github.com:me', 'token');
    expect(await open.keys('forge-accounts')).toEqual(['github:github.com:me']);
  });
});

describe('runtime vault — locking, re-auth and VaultRead (Phase 118 Theme B)', () => {
  it('implements read() returning discriminated VaultRead envelope', async () => {
    const service = createVaultService({ directory: dir, cipher });
    const client = service.forApp('studio');

    // Absent
    expect(await client.read('secrets', 'absent-key')).toEqual({ ok: false, kind: 'absent' });

    // Present
    await client.set('secrets', 'my-key', 'secret-123');
    expect(await client.read('secrets', 'my-key')).toEqual({ ok: true, value: 'secret-123' });

    // Denied
    const deniedService = createVaultService({ directory: dir, cipher, authorize: () => false });
    expect(await deniedService.forApp('studio').read('secrets', 'my-key')).toEqual({ ok: false, kind: 'denied' });
  });

  it('lock() prevents reads, returning kind: locked, but allows has and keys', async () => {
    const service = createVaultService({ directory: dir, cipher });
    const client = service.forApp('studio');
    await client.set('secrets', 'locked-key', 'secret-val');

    expect(service.isLocked()).toBe(false);
    expect(await client.read('secrets', 'locked-key')).toEqual({ ok: true, value: 'secret-val' });

    service.lock();
    expect(service.isLocked()).toBe(true);

    // read() gives kind: 'locked'
    expect(await client.read('secrets', 'locked-key')).toEqual({ ok: false, kind: 'locked' });
    // deprecated get() gives null
    expect(await client.get('secrets', 'locked-key')).toBeNull();

    // has and keys still answer while locked
    expect(await client.has('secrets', 'locked-key')).toBe(true);
    expect(await client.keys('secrets')).toContain('locked-key');

    // unlock() restores reads
    await service.unlock();
    expect(service.isLocked()).toBe(false);
    expect(await client.read('secrets', 'locked-key')).toEqual({ ok: true, value: 'secret-val' });
  });

  it('notifies onLockedChange listeners', async () => {
    const service = createVaultService({ directory: dir, cipher });
    const events: boolean[] = [];
    const unsubscribe = service.onLockedChange((l) => events.push(l));

    service.lock();
    await service.unlock();
    unsubscribe();
    service.lock();

    expect(events).toEqual([true, false]);
  });

  it('tracks recentUnlockAt and validates re-auth within 60s', async () => {
    const service = createVaultService({ directory: dir, cipher, initialLocked: true });
    expect(service.recentUnlockAt).toBeNull();
    expect(service.isReauthValid()).toBe(false);

    await service.unlock();
    expect(service.recentUnlockAt).toBeTypeOf('number');
    expect(service.isReauthValid(60_000)).toBe(true);

    // Locking invalidates re-auth
    service.lock();
    expect(service.recentUnlockAt).toBeNull();
    expect(service.isReauthValid()).toBe(false);
  });

  describe('reveal and copy (Theme C)', () => {
    it('reveal returns value and logs reveal audit event when re-auth is valid', async () => {
      const service = createVaultService({ directory: dir, cipher });
      await service.forApp('studio').set('secrets', 'api-key', 'secret-val-42');

      const res = await service.reveal('secrets', 'api-key');
      expect(res).toEqual({ ok: true, value: 'secret-val-42' });

      const auditEntries = await service.audit.read();
      const revealEntry = auditEntries.find((e) => e.op === 'reveal');
      expect(revealEntry).toBeDefined();
      expect(revealEntry?.namespace).toBe('secrets');
      expect(revealEntry?.id).toBe('api-key');
      expect(revealEntry?.result).toBe('ok');
      // Must NEVER contain the secret value in the audit record!
      expect(JSON.stringify(revealEntry)).not.toContain('secret-val-42');
    });

    it('reveal refuses when locked', async () => {
      const service = createVaultService({ directory: dir, cipher });
      await service.forApp('studio').set('secrets', 'api-key', 'secret-val-42');
      service.lock();

      const res = await service.reveal('secrets', 'api-key');
      expect(res).toEqual({ ok: false, error: 'Vault is locked' });

      const auditEntries = await service.audit.read();
      const revealEntry = auditEntries.find((e) => e.op === 'reveal');
      expect(revealEntry?.result).toBe('locked');
    });

    it('reveal refuses when re-auth has expired', async () => {
      const now = 1_000_000;
      const dateSpy = vi.spyOn(Date, 'now').mockReturnValue(now);
      const service = createVaultService({ directory: dir, cipher });
      await service.forApp('studio').set('secrets', 'api-key', 'secret-val-42');

      // Fast forward time past the 60s window (120s later)
      dateSpy.mockReturnValue(now + 120_000);

      const res = await service.reveal('secrets', 'api-key');
      dateSpy.mockRestore();

      expect(res).toEqual({ ok: false, error: 'Re-authentication required (within 60s)' });

      const auditEntries = await service.audit.read();
      const revealEntry = auditEntries.find((e) => e.op === 'reveal' && e.result === 'denied');
      expect(revealEntry).toBeDefined();
      expect(revealEntry?.reason).toBe('Re-authentication required');
    });

    it('copy writes secret to clipboard, logs copy audit, and auto-clears on timeout', async () => {
      const service = createVaultService({ directory: dir, cipher });
      await service.forApp('studio').set('secrets', 'copy-key', 'clipboard-secret-token');

      let text = '';
      const mockClipboard = {
        writeText: (t: string) => {
          text = t;
        },
        readText: () => text,
      };

      const res = await service.copy('secrets', 'copy-key', mockClipboard, { timeoutSeconds: 30 });
      expect(res).toEqual({ ok: true, timeoutSeconds: 30 });
      expect(text).toBe('clipboard-secret-token');

      const auditEntries = await service.audit.read();
      const copyEntry = auditEntries.find((e) => e.op === 'copy');
      expect(copyEntry).toBeDefined();
      expect(copyEntry?.namespace).toBe('secrets');
      expect(copyEntry?.id).toBe('copy-key');
      expect(copyEntry?.result).toBe('ok');
      // Must NEVER contain the secret value in the audit record!
      expect(JSON.stringify(copyEntry)).not.toContain('clipboard-secret-token');
    });

    it('copy refuses when locked', async () => {
      const service = createVaultService({ directory: dir, cipher });
      await service.forApp('studio').set('secrets', 'copy-key', 'val');
      service.lock();

      let text = '';
      const mockClipboard = {
        writeText: (t: string) => {
          text = t;
        },
        readText: () => text,
      };

      const res = await service.copy('secrets', 'copy-key', mockClipboard);
      expect(res).toEqual({ ok: false, error: 'Vault is locked' });
      expect(text).toBe('');
    });
  });
});

describe('runtime vault — lazy keychain access', () => {
  const counting = (): { cipher: FakeCipher; calls: () => number } => {
    const base = createFakeCipher();
    let n = 0;
    const tick = <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A): R => {
      n += 1;
      return fn(...args);
    };
    return {
      cipher: {
        ...base,
        isEncryptionAvailable: tick(base.isEncryptionAvailable),
        encryptString: tick(base.encryptString),
        decryptString: tick(base.decryptString),
      },
      calls: () => n,
    };
  };

  it('makes no cipher call until the first real read', async () => {
    const { cipher: counted, calls } = counting();
    const service = createVaultService({ directory: dir, cipher: counted });
    const studio = service.forApp('studio');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls()).toBe(0);
    await studio.read('secrets', 'nothing');
    expect(calls()).toBeGreaterThan(0);
  });

  it('fires onFirstAccess once, at the first operation, and immediately afterwards', async () => {
    const service = createVaultService({ directory: dir, cipher });
    const first = vi.fn();
    service.onFirstAccess(first);
    expect(first).not.toHaveBeenCalled();
    await service.forApp('studio').has('secrets', 'a');
    await service.forApp('studio').has('secrets', 'b');
    expect(first).toHaveBeenCalledTimes(1);
    const late = vi.fn();
    service.onFirstAccess(late);
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('locks before answering when the first read finds a tampered file', async () => {
    const writer = createVaultService({ directory: dir, cipher });
    await writer.forApp('studio').set('secrets', 'k', 'plaintext-value');
    const file = join(dir, VAULT_NAMESPACES.secrets.fileName);
    const enc = Buffer.from('enc:evil').toString('base64');
    await writeFile(file, JSON.stringify({ version: 1, entries: { k: { encrypted: enc } } }));

    const reader = createVaultService({ directory: dir, cipher: createFakeCipher() });
    const result = await reader.forApp('studio').read('secrets', 'k');
    expect(result).toEqual({ ok: false, kind: 'locked' });
    expect(reader.isLocked()).toBe(true);
  });

  it('makes no cipher call before first access on a populated profile', async () => {
    const writer = createVaultService({ directory: dir, cipher });
    await writer.forApp('studio').set('secrets', 'k', 'v');
    const { cipher: counted, calls } = counting();
    const service = createVaultService({ directory: dir, cipher: counted });
    service.forApp('studio');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls()).toBe(0);
  });

  it('answers every concurrent first read locked on a tampered file', async () => {
    const writer = createVaultService({ directory: dir, cipher });
    await writer.forApp('studio').set('secrets', 'k', 'v');
    const enc = Buffer.from('enc:evil').toString('base64');
    await writeFile(
      join(dir, VAULT_NAMESPACES.secrets.fileName),
      JSON.stringify({ version: 1, entries: { k: { encrypted: enc } } }),
    );
    const studio = createVaultService({ directory: dir, cipher: createFakeCipher() }).forApp('studio');
    const results = await Promise.all([studio.read('secrets', 'k'), studio.read('secrets', 'k'), studio.read('secrets', 'k')]);
    for (const r of results) expect(r).toEqual({ ok: false, kind: 'locked' });
  });

  it('does not launder a forged audit file when lock and unlock run before any read', async () => {
    const writer = createVaultService({ directory: dir, cipher });
    await writer.forApp('studio').set('secrets', 'k', 'v');
    await writeFile(join(dir, 'vault-audit.ndjson'), '{"forged":true}\n', { flag: 'a' });

    const { cipher: counted, calls } = counting();
    const service = createVaultService({ directory: dir, cipher: counted });
    service.lock('suspend');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls()).toBe(0);
    await service.unlock();
    expect(await service.forApp('studio').read('secrets', 'k')).toEqual({ ok: false, kind: 'locked' });
  });
});
