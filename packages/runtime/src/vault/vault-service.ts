import { BROWSER_AGENT_PRINCIPAL, type RuntimePrincipal } from '../app-id';
import { createVaultAuditLog, type VaultAuditLog } from './audit/vault-audit';
import { createBreachChecker, type BreachChecker } from './breach/hibp-check';
import { createVaultClipboardManager, type ClipboardAdapter, type VaultClipboardManager } from './clipboard';
import { createVaultIntegrity, type VaultIntegrity } from './integrity';
import {
  createSecureJsonStore,
  decryptSecret,
  encryptSecret,
  withSecret as withSecretBuffer,
  type SecureJsonStore,
  type VaultCipher,
} from './secure-store';
import type { PasscodeService } from './unlock/passcode';

/**
 * The runtime's one vault — Phase 113 Theme D, item 1.
 *
 * Studio had three `safeStorage` vaults, each a thin binding over the same
 * secure-store primitive: app secrets (`secrets-vault.ts`), forge account
 * tokens (`forge/forge-account-vault.ts`) and database passwords
 * (`db/credential-vault.ts`). They are now three **namespaces** of this one
 * service, and the desktop modules that used to own them are bindings over a
 * {@link VaultClient}.
 *
 * ## Why one service, owned by the runtime
 *
 * On macOS, `safeStorage` encrypts with a key held in the login keychain
 * under the *process's* app name ("<name> Safe Storage"). Two app processes
 * each composing their own vault over the same files would each hold a
 * different key, and neither could read what the other wrote. So exactly one
 * process — the runtime — composes this service with its `safeStorage`, and
 * every app reads through it. Today the runtime process *is* Studio's main
 * process, so the key, the files and the answers are exactly what they were.
 *
 * **Compose it once per process, and only in the runtime.** Each namespace's
 * store caches its file in memory; a second service over the same directory
 * would not see the first one's writes. Apps in other processes will reach
 * this one through the runtime daemon's transport (Theme E/G), not by
 * composing their own.
 *
 * ## The wire still says only `hasToken`
 *
 * Nothing here is an IPC channel. A plaintext value leaves the service only
 * through `get`, to main-process code that needs it (a `git push` header, a
 * DB driver); what reaches a renderer is {@link VaultClient.has}'s boolean,
 * exactly as `ForgeAccountSchema.hasToken` always was.
 *
 * ## Existing data keeps decrypting
 *
 * Each namespace maps to the file its old vault wrote — same name, same
 * directory (`userData`), same `{ version: 1, entries }` shape, same entry
 * fields — so there is no migration step to get wrong: the service opens
 * those files as they are.
 */

/** The one place each namespace's on-disk file and degraded-mode behaviour is written down. */
export const VAULT_NAMESPACES = {
  /** App-wide secrets keyed by `SecretKey` (Phase 76 Theme D — the Twelve Data key). */
  secrets: { fileName: 'secrets.vault.json', fingerprinted: false, whenUnavailable: 'session' },
  /**
   * Forge personal access tokens keyed `${provider}:${host}:${login}` (Phase 90
   * Theme B). The one namespace that keeps a token for the session when the
   * keychain is unavailable rather than dropping it — see
   * `desktop/src/main/forge/forge-account-vault.ts` for why.
   */
  'forge-accounts': {
    fileName: 'forge-accounts.vault.json',
    fingerprinted: false,
    whenUnavailable: 'session',
  },
  /**
   * Saved database passwords keyed by connection id, each stored with a
   * fingerprint of the connection's non-secret fields so an edited connection
   * drops a stale password (Phase 76 Theme D).
   */
  'db-credentials': {
    fileName: 'db-connections.vault.json',
    fingerprinted: true,
    // Phase 91 Theme G: degrade like the STT vault and the forge vault — hold the
    // password for the session — instead of silently dropping what the user typed.
    whenUnavailable: 'session',
  },
  /**
   * The two canary values (Phase 121 Theme D): generated, shaped like a GitHub PAT and an AWS key, and written to
   * `~/.config/midnite/.env.canary` where an agent's shell can reach them. Nothing legitimate reads this
   * namespace except the outbound-redaction matcher, which scrubs them from every prompt and raises a critical
   * finding if one is found there. Reserved: the per-engine key Theme I hands an agent at spawn never comes from here.
   */
  canaries: { fileName: 'canaries.vault.json', fingerprinted: false, whenUnavailable: 'session' },
  /**
   * The local forge's own secrets (Phase 119 Theme B): Forgejo's `SECRET_KEY`, `INTERNAL_TOKEN` and JWT secrets,
   * generated once. `drop`, never `session`: a key held only for the session would be regenerated on the next
   * launch and lock the forge out of its own data, so the supervisor refuses to start without a working vault.
   */
  'forge-host': { fileName: 'forge-host.vault.json', fingerprinted: false, whenUnavailable: 'drop' },
  /**
   * The Midnyte Account session (Phase 156 Theme C): one key, `session`, holding
   * `{ token, expiresAt, account }` JSON (`AccountSessionSchema`), written by
   * `account/account-service.ts`. `session` when the keychain is unavailable: a
   * sign-in that lasts until quit beats one that silently does not stick.
   */
  'midnite-account': { fileName: 'midnite-account.vault.json', fingerprinted: false, whenUnavailable: 'session' },
} as const satisfies Record<string, VaultNamespaceSpec>;

type VaultNamespaceSpec = {
  /** The file under the vault directory — unchanged from the vault this namespace replaced. */
  fileName: string;
  /** Whether every entry carries a `fingerprint` (and an entry without one is unreadable). */
  fingerprinted: boolean;
  /** What `set` does when encryption is unavailable: silently drop, or hold for the session. */
  whenUnavailable: 'drop' | 'session';
};

export type VaultNamespace = keyof typeof VAULT_NAMESPACES;

export const VAULT_NAMESPACE_IDS = Object.keys(VAULT_NAMESPACES) as VaultNamespace[];

/**
 * One access, as {@link VaultAuthorize} sees it. `key` is the entry id, never
 * a value — an authorizer has no business seeing a secret.
 */
export type VaultAccess = {
  appId: RuntimePrincipal;
  namespace: VaultNamespace;
  key: string;
  op: 'read' | 'write' | 'delete';
};

/**
 * The seam Theme J's per-app grants slot into. Today the runtime composes
 * the service with {@link allowAllVaultAccess}, so every app sees every entry
 * — which, with Studio the only caller, is exactly today's behaviour.
 *
 * A denied read answers as if the entry were absent (`null` / `false`); a
 * denied write or delete throws {@link VaultAccessDeniedError}, because a
 * write that silently did nothing is the failure a user pastes a token twice
 * over.
 */
export type VaultAuthorize = (access: VaultAccess) => boolean;

export const allowAllVaultAccess: VaultAuthorize = () => true;

export class VaultAccessDeniedError extends Error {
  constructor(readonly access: VaultAccess) {
    super(`${access.appId} may not ${access.op} ${access.namespace}:${access.key}`);
    this.name = 'VaultAccessDeniedError';
  }
}

export type VaultRead =
  | { ok: true; value: string }
  | { ok: false; kind: 'absent' | 'denied' | 'locked' | 'unavailable' };

/** One app's handle on the vault: every call is made as {@link appId}. */
export interface VaultClient {
  readonly appId: RuntimePrincipal;
  /** Whether OS-backed encryption works in the runtime's process. */
  isAvailable(): boolean;
  /** Whether an entry exists and decrypts — the `hasToken` answer, never the value. */
  has(namespace: VaultNamespace, key: string): Promise<boolean>;
  /** The decrypted value, or an explicit reason when not ok (Theme B). */
  read(namespace: VaultNamespace, key: string): Promise<VaultRead>;
  /** The decrypted value, or `null` when absent, unreadable, locked or not granted (deprecated). */
  get(namespace: VaultNamespace, key: string): Promise<string | null>;
  /**
   * Encrypt and store `value`. A fingerprinted namespace requires
   * `fingerprint`. When encryption is unavailable the namespace's
   * `whenUnavailable` decides: drop silently, or hold it for the session.
   */
  set(namespace: VaultNamespace, key: string, value: string, options?: { fingerprint?: string }): Promise<void>;
  delete(namespace: VaultNamespace, key: string): Promise<void>;
  /**
   * The entry ids of a namespace that the app may read — names only, never a
   * value. What a metadata-only list (the Vault app's) is built from.
   */
  keys(namespace: VaultNamespace): Promise<string[]>;
  /** The stored fingerprint for a fingerprinted namespace's entry, or `null`. */
  fingerprint(namespace: VaultNamespace, key: string): Promise<string | null>;
  /**
   * Reads decrypted secret into a buffer, invokes fn, and zeroes the buffer in finally (Phase 118 Theme H).
   */
  withSecret<T>(
    namespace: VaultNamespace,
    key: string,
    fn: (secret: Buffer) => Promise<T> | T,
  ): Promise<T | null>;
}

export interface VaultService {
  /** Whether OS-backed encryption works in the runtime's process. */
  isAvailable(): boolean;
  /** A handle that makes every access as `appId`. Cheap; handles share one store per namespace. */
  forApp(appId: RuntimePrincipal): VaultClient;

  // Lock state & re-auth (Theme B)
  isLocked(): boolean;
  lock(reason?: string): void;
  unlock(proof?: unknown): boolean | Promise<boolean>;
  onLockedChange(listener: (locked: boolean) => void): () => void;
  /**
   * Fires once, at the vault's first real operation (the moment integrity verification, and with it
   * the keychain, is first reached). Fires immediately when that has already happened.
   */
  onFirstAccess(listener: () => void): () => void;
  /** Fires after any entry is set or deleted in any namespace (Phase 115 Theme C: refreshes the write-scrubber's values). */
  onEntriesChanged(listener: () => void): () => void;
  readonly recentUnlockAt: number | null;
  isReauthValid(windowMs?: number): boolean;

  // Integrity (Theme H)
  readonly integrity: VaultIntegrity;
  getTamperedFile(): string | null;
  resetTamper(): void;

  withSecret<T>(
    namespace: VaultNamespace,
    key: string,
    fn: (secret: Buffer) => Promise<T> | T,
  ): Promise<T | null>;

  // Audit log & breach check (Themes D & E)
  readonly audit: VaultAuditLog;
  readonly breachChecker: BreachChecker;

  // Reveal & copy (Theme C)
  reveal(namespace: VaultNamespace, key: string): Promise<{ ok: true; value: string } | { ok: false; error: string }>;
  copy(
    namespace: VaultNamespace,
    key: string,
    clipboard: ClipboardAdapter,
    options?: { timeoutSeconds?: number },
  ): Promise<{ ok: boolean; error?: string; timeoutSeconds?: number }>;
}

export type VaultServiceOptions = {
  /** Where the namespace files live — Studio's `userData`, which is where they always were. */
  directory: string;
  /**
   * `electron.safeStorage` of the runtime's own process (see the module
   * docblock for why it must be that process's), or a fake in tests.
   */
  cipher: VaultCipher;
  /** Defaults to {@link allowAllVaultAccess}; Theme J replaces it with real grants. */
  authorize?: VaultAuthorize;
  /** Passcode service for unlocking (Phase 91/118 Theme B). */
  passcodeService?: PasscodeService;
  /** Touch ID prompt injector for macOS (Theme B). */
  promptTouchId?: (reason: string) => Promise<boolean>;
  /** Whether Touch ID hardware is available and enrolled. */
  canPromptTouchId?: () => boolean;
  /** Initial lock state (defaults to false). */
  initialLocked?: boolean;
  /** Custom integrity manager (Phase 118 Theme H). */
  integrity?: VaultIntegrity;
};

/** The on-disk entry: `{ encrypted }`, plus `fingerprint` in a fingerprinted namespace. */
type StoredEntry = { fingerprint?: string; encrypted: string };

function entryParser(fingerprinted: boolean): (value: unknown) => Record<string, StoredEntry> {
  return (value) => {
    if (typeof value !== 'object' || value === null) return {};
    const entries = (value as { entries?: unknown }).entries;
    if (typeof entries !== 'object' || entries === null) return {};

    const out: Record<string, StoredEntry> = {};
    for (const [id, raw] of Object.entries(entries as Record<string, unknown>)) {
      if (!id || typeof raw !== 'object' || raw === null) continue;
      const row = raw as Record<string, unknown>;
      const encrypted = row['encrypted'];
      if (typeof encrypted !== 'string') continue;
      if (!fingerprinted) {
        out[id] = { encrypted };
        continue;
      }
      const fingerprint = row['fingerprint'];
      if (typeof fingerprint === 'string') out[id] = { fingerprint, encrypted };
    }
    return out;
  };
}

export function createVaultService(options: VaultServiceOptions): VaultService {
  const { directory, cipher, authorize = allowAllVaultAccess, passcodeService, promptTouchId } = options;

  let locked = options.initialLocked ?? false;
  let recentUnlockAt: number | null = locked ? null : Date.now();
  const lockListeners = new Set<(locked: boolean) => void>();

  const integrity = options.integrity ?? createVaultIntegrity({ directory, cipher });
  const audit = createVaultAuditLog(
    directory,
    (p) => integrity.updateFile(p),
    (p) => integrity.markWriting(p),
  );
  integrity.setAudit(audit);

  integrity.setOnTamper((tamperedFile) => {
    lock(`tamper: ${tamperedFile}`);
  });

  const breachChecker = createBreachChecker(directory);

  // Integrity verification reads the HMAC key, which on macOS is a keychain access. It therefore
  // runs on the first real vault operation (memoised), never at construction: a boot that touches
  // no secret must not prompt. Every entry point awaits it before serving anything, so a tampered
  // file still locks the vault before the first read is answered.
  const firstAccessListeners = new Set<() => void>();
  let verification: Promise<void> | null = null;
  // Audit writes re-baseline the audit file's HMAC (and read the key), so none may happen before
  // verifyAll has judged the files. A lock before first access queues its line here.
  let verified = false;
  const pendingAudit: Parameters<typeof audit.log>[0][] = [];
  const logAudit = (record: Parameters<typeof audit.log>[0]) => {
    if (verified) void audit.log(record);
    else pendingAudit.push({ ...record, t: Date.now() });
  };
  // The file watcher stays armed from construction, so a vault-file write before first access
  // still runs verifyFile (a keychain read). That is deliberate: tamper detection must not wait.
  const ensureVerified = (): Promise<void> => {
    if (!verification) {
      // Memoise before notifying: a listener that reads the vault re-enters here and must find it.
      verification = integrity
        .verifyAll()
        .then(
          () => false,
          () => true,
        )
        .then((failed) => {
          // A verification that could not run fails closed.
          if (failed) lock('integrity verification failed');
          verified = true;
          for (const record of pendingAudit.splice(0)) void audit.log(record);
        });
      for (const listener of firstAccessListeners) {
        try {
          listener();
        } catch {
          // A listener must never fail a vault operation.
        }
      }
    }
    return verification;
  };
  integrity.startWatch();

  const stores = new Map<VaultNamespace, SecureJsonStore<StoredEntry>>();
  const storeFor = (namespace: VaultNamespace): SecureJsonStore<StoredEntry> => {
    let store = stores.get(namespace);
    if (!store) {
      const spec = VAULT_NAMESPACES[namespace];
      store = createSecureJsonStore<StoredEntry>(
        directory,
        spec.fileName,
        entryParser(spec.fingerprinted),
        (filePath) => integrity.updateFile(filePath),
        (filePath) => integrity.markWriting(filePath),
      );
      stores.set(namespace, store);
    }
    return store;
  };

  /**
   * Tokens held for this process's lifetime only, for a `whenUnavailable:
   * 'session'` namespace on a machine with no working keychain. Owned by the
   * service, not a client, so every app sees the same session-only token.
   */
  const sessionOnly = new Map<VaultNamespace, Map<string, string>>();
  const sessionMap = (namespace: VaultNamespace): Map<string, string> => {
    let map = sessionOnly.get(namespace);
    if (!map) {
      map = new Map();
      sessionOnly.set(namespace, map);
    }
    return map;
  };

  const entryListeners = new Set<() => void>();
  const entriesChanged = (): void => {
    for (const listener of entryListeners) {
      try {
        listener();
      } catch {
        // A listener must never fail a vault write.
      }
    }
  };

  const isAvailable = (): boolean => cipher.isEncryptionAvailable();

  const internalRead = async (namespace: VaultNamespace, key: string): Promise<string | null> => {
    await ensureVerified();
    const held = sessionOnly.get(namespace)?.get(key);
    if (held !== undefined) return held;
    const entry = await storeFor(namespace).get(key);
    if (!entry) return null;
    return decryptSecret(cipher, entry.encrypted);
  };

  const isLocked = () => locked;

  const lock = (reason?: string) => {
    if (!locked) {
      locked = true;
      recentUnlockAt = null;
      for (const listener of lockListeners) listener(true);
      logAudit({ op: 'lock', app: 'vault', principal: 'system', result: 'ok', reason });
    }
  };

  const unlock = async (proof?: unknown): Promise<boolean> => {
    const firstVerification = verification === null;
    await ensureVerified();
    if (firstVerification && integrity.getTamperedFile() !== null) {
      // Tamper found by this very call: refuse this unlock. The tamper audit line re-baselines the
      // audit file, so a later unlock can still succeed (as on main); the forgery stays recorded in
      // the audit log rather than being prevented.
      logAudit({
        op: 'unlock-failed',
        app: 'vault',
        principal: 'user',
        result: 'failed',
        reason: `Tamper detected in ${integrity.getTamperedFile()}`,
      });
      return false;
    }
    if (integrity.getTamperedFile() !== null) {
      const check = await integrity.verifyAll();
      if (!check.valid) {
        void audit.log({
          op: 'unlock-failed',
          app: 'vault',
          principal: 'user',
          result: 'failed',
          reason: `Tamper detected in ${check.tamperedFile}`,
        });
        return false;
      }
      integrity.resetTamper();
    }
    if (proof === 'touchid' || proof === true) {
      if (promptTouchId) {
        const ok = await promptTouchId('Unlock Midnite Studio Vault');
        if (ok) {
          locked = false;
          recentUnlockAt = Date.now();
          for (const listener of lockListeners) listener(false);
          void audit.log({ op: 'unlock', app: 'vault', principal: 'user', result: 'ok' });
          return true;
        }
        void audit.log({ op: 'unlock-failed', app: 'vault', principal: 'user', result: 'failed', reason: 'Touch ID refused' });
        return false;
      }
    }

    if (typeof proof === 'string') {
      if (passcodeService && passcodeService.hasPasscode()) {
        const ok = passcodeService.verify(proof);
        if (ok) {
          locked = false;
          recentUnlockAt = Date.now();
          for (const listener of lockListeners) listener(false);
          void audit.log({ op: 'unlock', app: 'vault', principal: 'user', result: 'ok' });
          return true;
        }
        void audit.log({ op: 'unlock-failed', app: 'vault', principal: 'user', result: 'failed', reason: 'Wrong passcode' });
        return false;
      }
    }

    // Default unlock if no passcode is configured
    if (!passcodeService || !passcodeService.hasPasscode()) {
      locked = false;
      recentUnlockAt = Date.now();
      for (const listener of lockListeners) listener(false);
      void audit.log({ op: 'unlock', app: 'vault', principal: 'user', result: 'ok' });
      return true;
    }

    void audit.log({ op: 'unlock-failed', app: 'vault', principal: 'user', result: 'failed', reason: 'Passcode required' });
    return false;
  };

  const isReauthValid = (windowMs = 60_000): boolean => {
    return !locked && recentUnlockAt !== null && Date.now() - recentUnlockAt <= windowMs;
  };

  const onLockedChange = (listener: (locked: boolean) => void): (() => void) => {
    lockListeners.add(listener);
    return () => {
      lockListeners.delete(listener);
    };
  };

  let clipboardManager: VaultClipboardManager | null = null;

  const reveal = async (
    namespace: VaultNamespace,
    key: string,
  ): Promise<{ ok: true; value: string } | { ok: false; error: string }> => {
    await ensureVerified();
    if (locked) {
      await audit.log({ op: 'reveal', namespace, id: key, app: 'vault', principal: 'user', result: 'locked' });
      return { ok: false, error: 'Vault is locked' };
    }
    if (!isReauthValid()) {
      await audit.log({
        op: 'reveal',
        namespace,
        id: key,
        app: 'vault',
        principal: 'user',
        result: 'denied',
        reason: 'Re-authentication required',
      });
      return { ok: false, error: 'Re-authentication required (within 60s)' };
    }
    const val = await internalRead(namespace, key);
    if (val === null) {
      await audit.log({
        op: 'reveal',
        namespace,
        id: key,
        app: 'vault',
        principal: 'user',
        result: 'denied',
        reason: 'Secret not found',
      });
      return { ok: false, error: 'Secret not found' };
    }
    await audit.log({ op: 'reveal', namespace, id: key, app: 'vault', principal: 'user', result: 'ok' });
    return { ok: true, value: val };
  };

  const copy = async (
    namespace: VaultNamespace,
    key: string,
    clipboard: ClipboardAdapter,
    options?: { timeoutSeconds?: number },
  ): Promise<{ ok: boolean; error?: string; timeoutSeconds?: number }> => {
    await ensureVerified();
    if (locked) {
      await audit.log({ op: 'copy', namespace, id: key, app: 'vault', principal: 'user', result: 'locked' });
      return { ok: false, error: 'Vault is locked' };
    }
    if (!isReauthValid()) {
      await audit.log({
        op: 'copy',
        namespace,
        id: key,
        app: 'vault',
        principal: 'user',
        result: 'denied',
        reason: 'Re-authentication required',
      });
      return { ok: false, error: 'Re-authentication required (within 60s)' };
    }
    const val = await internalRead(namespace, key);
    if (val === null) {
      await audit.log({
        op: 'copy',
        namespace,
        id: key,
        app: 'vault',
        principal: 'user',
        result: 'denied',
        reason: 'Secret not found',
      });
      return { ok: false, error: 'Secret not found' };
    }
    if (!clipboardManager) {
      clipboardManager = createVaultClipboardManager(clipboard);
    }
    const res = await clipboardManager.copySecret(val, options);
    await audit.log({ op: 'copy', namespace, id: key, app: 'vault', principal: 'user', result: 'ok' });
    return { ok: true, timeoutSeconds: res.timeoutSeconds };
  };

  const forApp = (appId: RuntimePrincipal): VaultClient => {
    // Phase 117 Theme G: the browser agent is refused here, before any authorizer runs, so a
    // service built with `allowAllVaultAccess` still gives an agent session nothing.
    const allowed = (namespace: VaultNamespace, key: string, op: VaultAccess['op']): boolean =>
      appId !== BROWSER_AGENT_PRINCIPAL && authorize({ appId, namespace, key, op });
    const demand = (namespace: VaultNamespace, key: string, op: VaultAccess['op']): void => {
      if (!allowed(namespace, key, op)) throw new VaultAccessDeniedError({ appId, namespace, key, op });
    };

    const client: VaultClient = {
      appId,
      isAvailable,

      has: async (namespace, key) => {
        await ensureVerified();
        if (!allowed(namespace, key, 'read')) return false;
        if (sessionOnly.get(namespace)?.has(key)) return true;
        return (await storeFor(namespace).get(key)) !== null;
      },

      read: async (namespace, key): Promise<VaultRead> => {
        await ensureVerified();
        if (locked) {
          await audit.log({ op: 'get', namespace, id: key, app: appId, principal: 'guest', result: 'locked' });
          return { ok: false, kind: 'locked' };
        }
        if (!allowed(namespace, key, 'read')) {
          await audit.log({ op: 'get', namespace, id: key, app: appId, principal: 'guest', result: 'denied' });
          return { ok: false, kind: 'denied' };
        }
        if (!isAvailable()) {
          const held = sessionOnly.get(namespace)?.get(key);
          if (held !== undefined) {
            await audit.log({ op: 'get', namespace, id: key, app: appId, principal: 'guest', result: 'ok' });
            return { ok: true, value: held };
          }
          return { ok: false, kind: 'unavailable' };
        }
        const val = await internalRead(namespace, key);
        if (val === null) {
          return { ok: false, kind: 'absent' };
        }
        await audit.log({ op: 'get', namespace, id: key, app: appId, principal: 'guest', result: 'ok' });
        return { ok: true, value: val };
      },

      get: async (namespace, key) => {
        const res = await client.read(namespace, key);
        return res.ok ? res.value : null;
      },

      set: async (namespace, key, value, setOptions) => {
        await ensureVerified();
        demand(namespace, key, 'write');
        const spec = VAULT_NAMESPACES[namespace];
        const fingerprint = setOptions?.fingerprint;
        if (spec.fingerprinted && fingerprint === undefined) {
          throw new Error(`vault namespace ${namespace} requires a fingerprint`);
        }
        if (!isAvailable()) {
          if (spec.whenUnavailable === 'session') sessionMap(namespace).set(key, value);
          await audit.log({ op: 'set', namespace, id: key, app: appId, principal: 'user', result: 'ok' });
          entriesChanged();
          return;
        }
        sessionOnly.get(namespace)?.delete(key);
        const encrypted = encryptSecret(cipher, value);
        // Field order matches what the old vaults wrote, so a file's diff
        // across the move is the changed entry and nothing else.
        await storeFor(namespace).set(key, spec.fingerprinted ? { fingerprint, encrypted } : { encrypted });
        await audit.log({ op: 'set', namespace, id: key, app: appId, principal: 'user', result: 'ok' });
        entriesChanged();
      },

      delete: async (namespace, key) => {
        await ensureVerified();
        demand(namespace, key, 'delete');
        sessionOnly.get(namespace)?.delete(key);
        await storeFor(namespace).delete(key);
        await audit.log({ op: 'delete', namespace, id: key, app: appId, principal: 'user', result: 'ok' });
        entriesChanged();
      },

      keys: async (namespace) => {
        await ensureVerified();
        const ids = new Set(await storeFor(namespace).keys());
        for (const id of sessionOnly.get(namespace)?.keys() ?? []) ids.add(id);
        return [...ids].filter((id) => allowed(namespace, id, 'read'));
      },

      fingerprint: async (namespace, key) => {
        await ensureVerified();
        if (!allowed(namespace, key, 'read')) return null;
        return (await storeFor(namespace).get(key))?.fingerprint ?? null;
      },

      withSecret: async <T>(
        namespace: VaultNamespace,
        key: string,
        fn: (secret: Buffer) => Promise<T> | T,
      ): Promise<T | null> => {
        await ensureVerified();
        if (locked) {
          await audit.log({ op: 'get', namespace, id: key, app: appId, principal: 'guest', result: 'locked' });
          return null;
        }
        if (!allowed(namespace, key, 'read')) {
          await audit.log({ op: 'get', namespace, id: key, app: appId, principal: 'guest', result: 'denied' });
          return null;
        }
        const held = sessionOnly.get(namespace)?.get(key);
        if (held !== undefined) {
          const buf = Buffer.from(held, 'utf8');
          try {
            await audit.log({ op: 'get', namespace, id: key, app: appId, principal: 'guest', result: 'ok' });
            return await fn(buf);
          } finally {
            buf.fill(0);
          }
        }
        if (!isAvailable()) return null;
        const entry = await storeFor(namespace).get(key);
        if (!entry) return null;
        await audit.log({ op: 'get', namespace, id: key, app: appId, principal: 'guest', result: 'ok' });
        return withSecretBuffer(cipher, entry.encrypted, fn);
      },
    };

    return client;
  };

  return {
    isAvailable,
    isLocked,
    lock,
    unlock,
    onLockedChange,
    onFirstAccess: (listener) => {
      if (verification) {
        try {
          listener();
        } catch {
          // A listener must never fail a vault operation.
        }
        return () => {};
      }
      firstAccessListeners.add(listener);
      return () => {
        firstAccessListeners.delete(listener);
      };
    },
    onEntriesChanged: (listener) => {
      entryListeners.add(listener);
      return () => {
        entryListeners.delete(listener);
      };
    },
    get recentUnlockAt() {
      return recentUnlockAt;
    },
    isReauthValid,
    integrity,
    getTamperedFile: () => integrity.getTamperedFile(),
    resetTamper: () => integrity.resetTamper(),
    audit,
    breachChecker,
    reveal,
    copy,

    withSecret: async <T>(
      namespace: VaultNamespace,
      key: string,
      fn: (secret: Buffer) => Promise<T> | T,
    ): Promise<T | null> => {
      const client = forApp('studio');
      return client.withSecret(namespace, key, fn);
    },

    forApp,
  };
}
