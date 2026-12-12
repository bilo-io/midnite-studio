import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import {
  ANONYMOUS_ENTITLEMENTS,
  ApiResultSchema,
  EntitlementsSchema,
  type Entitlements,
} from '@midnite/studio-shared/account';
import { z } from 'zod';

/**
 * Phase 156 Theme E — a desktop app's entitlements: what the signed-in plan
 * unlocks, fetched from `GET /api/v1/me/entitlements`.
 *
 * - Fetched on sign-in and on every `account:changed`, at boot, and on app focus
 *   at most every 15 minutes.
 * - The last good answer is kept in `<data dir>/entitlements.json` with the user
 *   id it belongs to (no token in it) and used offline, for that user only, until
 *   its `validUntil`; after that the app is `ANONYMOUS_ENTITLEMENTS` until a
 *   fetch succeeds. A copy stamped in the future (a clock set back) is not trusted.
 * - An account change drops the previous account's copy and discards any fetch
 *   still in flight with its bearer.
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
  /** The signed-in user's id, or null: the cache is used only for the user it was fetched for. */
  accountId: () => Promise<string | null>;
  store: EntitlementsStore;
  /** Called with the effective entitlements whenever they change. */
  onChanged?: (entitlements: Entitlements) => void;
  now?: () => Date;
}

export interface EntitlementsService {
  /** The effective entitlements now: last-good while valid and the same user's, otherwise anonymous. */
  current(): Promise<Entitlements>;
  /** Fetches (or, signed out, resets) and answers the effective entitlements. */
  refresh(): Promise<Entitlements>;
  /** Sign-in, sign-out or expiry: forget the previous account's copy and refresh. */
  accountChanged(): Promise<Entitlements>;
  /** App focus: refreshes when the last attempt was 15+ minutes ago. */
  onFocus(): Promise<void>;
}

const ResponseSchema = ApiResultSchema(EntitlementsSchema);
const CachedSchema = z.object({ userId: z.string().min(1), entitlements: EntitlementsSchema });
type Cached = z.infer<typeof CachedSchema>;

/** How far in the future a cached `fetchedAt` may sit before the copy is distrusted. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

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

const anonymous = (): Entitlements => ({ ...ANONYMOUS_ENTITLEMENTS, features: [] });

export function createEntitlementsService(deps: EntitlementsServiceDeps): EntitlementsService {
  const now = deps.now ?? (() => new Date());
  /** `undefined`: not loaded from the store yet. */
  let lastGood: Cached | null | undefined;
  let lastEmitted: string | null = null;
  let lastAttemptAt = Number.NEGATIVE_INFINITY;
  /** Bumped on every account change; a fetch from an older generation is discarded. */
  let generation = 0;
  let inFlight: { generation: number; promise: Promise<Entitlements> } | null = null;

  async function loadLastGood(): Promise<Cached | null> {
    if (lastGood !== undefined) return lastGood;
    try {
      const raw = await deps.store.read();
      const parsed = raw ? CachedSchema.safeParse(JSON.parse(raw)) : null;
      lastGood = parsed?.success && !parsed.data.entitlements.anonymous ? parsed.data : null;
    } catch {
      lastGood = null;
    }
    return lastGood;
  }

  async function forget(): Promise<void> {
    if (lastGood !== null) await deps.store.clear().catch(() => undefined);
    lastGood = null;
  }

  async function userId(): Promise<string | null> {
    try {
      return await deps.accountId();
    } catch {
      return null;
    }
  }

  function effective(good: Cached | null, user: string | null): Entitlements {
    const at = now().getTime();
    if (
      good &&
      user !== null &&
      good.userId === user &&
      Date.parse(good.entitlements.validUntil) > at &&
      Date.parse(good.entitlements.fetchedAt) <= at + CLOCK_SKEW_MS
    ) {
      return good.entitlements;
    }
    return anonymous();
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

  async function doRefresh(gen: number): Promise<Entitlements> {
    lastAttemptAt = now().getTime();
    await loadLastGood();
    const header = await deps.authHeader().catch(() => null);
    const user = header ? await userId() : null;
    if (!header || !user) {
      await forget();
      return emit(anonymous());
    }
    try {
      const response = await deps.fetch(`${deps.origin}/api/v1/me/entitlements`, {
        headers: { ...header, accept: 'application/json' },
        signal: AbortSignal.timeout(ENTITLEMENTS_TIMEOUT_MS),
      });
      const parsed = ResponseSchema.safeParse(await response.json());
      // An account change while this was in flight: the answer is the old account's.
      if (gen !== generation) return effective(lastGood ?? null, await userId());
      if (parsed.success && parsed.data.ok) {
        if (parsed.data.data.anonymous) {
          await forget();
        } else {
          lastGood = { userId: user, entitlements: parsed.data.data };
          await deps.store.write(JSON.stringify(lastGood)).catch(() => undefined);
        }
      }
    } catch {
      // Offline or a bad answer: keep last-good; `effective` applies the grace.
    }
    return emit(effective(lastGood ?? null, user));
  }

  function refresh(): Promise<Entitlements> {
    if (inFlight && inFlight.generation === generation) return inFlight.promise;
    const gen = generation;
    const previous = inFlight?.promise.catch(() => undefined) ?? Promise.resolve();
    const promise = previous
      .then(() => doRefresh(gen))
      .finally(() => {
        if (inFlight?.promise === promise) inFlight = null;
      });
    inFlight = { generation: gen, promise };
    return promise;
  }

  return {
    async current() {
      return emit(effective(await loadLastGood(), await userId()));
    },
    refresh,
    async accountChanged() {
      generation += 1;
      await loadLastGood();
      await forget();
      return refresh();
    },
    async onFocus() {
      if (now().getTime() - lastAttemptAt >= FOCUS_REFRESH_MS) await refresh();
    },
  };
}
