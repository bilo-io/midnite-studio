import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import {
  ANONYMOUS_ENTITLEMENTS,
  ApiResultSchema,
  EntitlementsSchema,
  type Entitlements,
} from '@midnite/studio-shared/account';

/**
 * Phase 156 Theme E — a desktop app's entitlements: what the signed-in plan
 * unlocks, fetched from `GET /api/v1/me/entitlements`.
 *
 * - Fetched on sign-in and on every `account:changed`, at boot, and on app focus
 *   at most every 15 minutes.
 * - The last good answer is kept in `<data dir>/entitlements.json` (no token in
 *   it) and used offline until its `validUntil`; after that the app is
 *   `ANONYMOUS_ENTITLEMENTS` until a fetch succeeds.
 * - Signed out, no request is made at all — the anonymous answer is local — and
 *   the previous account's file is deleted.
 *
 * No `electron`: the host injects the fetch, the bearer and the store. Nothing
 * here throws to the caller.
 */

export const ENTITLEMENTS_FILE = 'entitlements.json';
export const FOCUS_REFRESH_MS = 15 * 60 * 1000;
export const ENTITLEMENTS_TIMEOUT_MS = 15_000;

export interface EntitlementsStore {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  clear(): Promise<void>;
}

export interface EntitlementsServiceDeps {
  /** The server origin (`resolveServerOrigin(...)`). */
  origin: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** The account service's `authHeader()`: null when signed out. */
  authHeader: () => Promise<{ Authorization: string } | null>;
  store: EntitlementsStore;
  /** Called with the effective entitlements whenever they change. */
  onChanged?: (entitlements: Entitlements) => void;
  now?: () => Date;
}

export interface EntitlementsService {
  /** The effective entitlements now: last-good while valid, otherwise anonymous. */
  current(): Promise<Entitlements>;
  /** Fetches (or, signed out, resets) and answers the effective entitlements. */
  refresh(): Promise<Entitlements>;
  /** App focus: refreshes when the last attempt was 15+ minutes ago. */
  onFocus(): Promise<void>;
}

const ResponseSchema = ApiResultSchema(EntitlementsSchema);

/** A file store over `path`, written atomically (temp file + rename). */
export function createFileEntitlementsStore(path: string): EntitlementsStore {
  return {
    async read() {
      try {
        return await readFile(path, 'utf8');
      } catch {
        return null;
      }
    },
    async write(value) {
      await mkdir(dirname(path), { recursive: true });
      const tmp = `${path}.${process.pid}.tmp`;
      await writeFile(tmp, value, { encoding: 'utf8', mode: 0o600 });
      await rename(tmp, path);
    },
    async clear() {
      await rm(path, { force: true });
    },
  };
}

export function createEntitlementsService(deps: EntitlementsServiceDeps): EntitlementsService {
  const now = deps.now ?? (() => new Date());
  /** `undefined`: not loaded from the store yet. */
  let lastGood: Entitlements | null | undefined;
  let lastEmitted: string | null = null;
  let lastAttemptAt = Number.NEGATIVE_INFINITY;
  let inFlight: Promise<Entitlements> | null = null;

  async function loadLastGood(): Promise<Entitlements | null> {
    if (lastGood !== undefined) return lastGood;
    try {
      const raw = await deps.store.read();
      const parsed = raw ? EntitlementsSchema.safeParse(JSON.parse(raw)) : null;
      lastGood = parsed?.success && !parsed.data.anonymous ? parsed.data : null;
    } catch {
      lastGood = null;
    }
    return lastGood;
  }

  function effective(good: Entitlements | null): Entitlements {
    if (good && Date.parse(good.validUntil) > now().getTime()) return good;
    return { ...ANONYMOUS_ENTITLEMENTS, features: [] };
  }

  function emit(value: Entitlements): Entitlements {
    const key = JSON.stringify(value);
    if (key !== lastEmitted) {
      const first = lastEmitted === null;
      lastEmitted = key;
      // The first value is the baseline, not a change.
      if (!first) deps.onChanged?.(value);
    }
    return value;
  }

  async function doRefresh(): Promise<Entitlements> {
    lastAttemptAt = now().getTime();
    await loadLastGood();
    let header: { Authorization: string } | null = null;
    try {
      header = await deps.authHeader();
    } catch {
      header = null;
    }
    if (!header) {
      if (lastGood) await deps.store.clear().catch(() => undefined);
      lastGood = null;
      return emit(effective(null));
    }
    try {
      const response = await deps.fetch(`${deps.origin}/api/v1/me/entitlements`, {
        headers: { ...header, accept: 'application/json' },
        signal: AbortSignal.timeout(ENTITLEMENTS_TIMEOUT_MS),
      });
      const parsed = ResponseSchema.safeParse(await response.json());
      if (parsed.success && parsed.data.ok) {
        lastGood = parsed.data.data.anonymous ? null : parsed.data.data;
        if (lastGood) await deps.store.write(JSON.stringify(lastGood)).catch(() => undefined);
        else await deps.store.clear().catch(() => undefined);
      }
    } catch {
      // Offline or a bad answer: keep last-good; `effective` applies the grace.
    }
    return emit(effective(lastGood ?? null));
  }

  function refresh(): Promise<Entitlements> {
    inFlight ??= doRefresh().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  return {
    async current() {
      return emit(effective(await loadLastGood()));
    },
    refresh,
    async onFocus() {
      if (now().getTime() - lastAttemptAt >= FOCUS_REFRESH_MS) await refresh();
    },
  };
}
