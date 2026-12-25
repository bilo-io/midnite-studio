import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { redactJsonForDisk } from '../disk-redaction';
import { writePrivateFile } from '../private-files';
import type { VisitedOrigin } from './checks/sites';

/**
 * The browser's visited origins, for Guard's sites check (Phase 122 Theme E) — opt-in, off by default.
 *
 * **Origins only.** A visit is cut to scheme, host and port ({@link visitedOriginOf}) before it is kept: no path,
 * query, fragment, credentials or page title ever reaches memory or disk. Only `http:` and `https:` are kept.
 *
 * The one thing kept besides the origin is what its server last announced in `Server` / `X-Powered-By` (software names
 * and versions, clipped), for the sites check's end-of-life rule.
 *
 * **Bounded.** An origin is kept for {@link VISITED_ORIGINS_RETENTION_MS} after its last visit and at most
 * {@link VISITED_ORIGINS_CAP} origins are kept (least recently visited dropped first). The file is
 * `<userData>/guard-visited-origins.json`, 0600 and atomic, scrubbed by `redactJsonForDisk`, written at most once per
 * {@link VISITED_ORIGINS_WRITE_DELAY_MS}. The tab an origin is open in stays in memory and is never written.
 *
 * **Off means nothing.** While `enabled()` is false a visit is dropped before it is looked at; the composer clears
 * the store when the switch goes off, so no file is left behind.
 */

export const VISITED_ORIGINS_FILE = 'guard-visited-origins.json';
/** Thirty days: Guard's look-back is seven, so a month covers it with room, and matches common "recent history" windows. */
export const VISITED_ORIGINS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** A thousand distinct origins is weeks of ordinary browsing; past it the least recent go first. */
export const VISITED_ORIGINS_CAP = 1_000;
export const VISITED_ORIGINS_WRITE_DELAY_MS = 2_000;

export const VISITED_ORIGINS_HEADER_CAP = 4;
export const VISITED_ORIGINS_HEADER_LENGTH = 120;

/** A visit the browser reports: the committed URL, the tab it is in, whether the page showed a login form, and what its server announced. */
export interface BrowserVisit {
  url: string;
  tabId?: string;
  loginForm?: boolean;
  /** `Server` / `X-Powered-By` values of the main-frame response. */
  serverHeaders?: readonly string[];
}

export interface VisitedOriginsStore {
  /** Note a visit; a no-op while the switch is off or for anything that is not an `http:`/`https:` URL. */
  record(visit: BrowserVisit): void;
  /** Origins last visited at or after `sinceMs`, newest first; `tabId` only while `isTabOpen` says the tab still is. */
  read(sinceMs: number, isTabOpen?: (tabId: string) => boolean): VisitedOrigin[];
  /** Forget one origin (Guard's `forget-origin` action), on disk at the next write. */
  forget(origin: string): void;
  /** Forget every origin, on disk too. */
  clear(): Promise<void>;
  /** Write any pending change now (quit, tests). */
  flush(): Promise<void>;
}

/** Scheme, host and port of an `http:`/`https:` URL (default ports dropped, host lower-cased); null otherwise. */
export function visitedOriginOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

type Entry = { visitedAt: number; loginForm?: true; serverHeaders?: string[] };
type Persisted = { version: 1; origins: ({ origin: string } & Entry)[] };

/** Header values are a remote server's text: control characters dropped, each clipped, a handful kept. */
function cleanHeaders(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') continue;
    // eslint-disable-next-line no-control-regex
    const clean = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, VISITED_ORIGINS_HEADER_LENGTH);
    if (clean !== '') out.add(clean);
    if (out.size === VISITED_ORIGINS_HEADER_CAP) break;
  }
  return [...out];
}

export function createVisitedOriginsStore(options: {
  directory: string;
  enabled: () => boolean;
  now?: () => number;
  writeDelayMs?: number;
}): VisitedOriginsStore {
  const filePath = join(options.directory, VISITED_ORIGINS_FILE);
  const now = options.now ?? Date.now;
  const delay = options.writeDelayMs ?? VISITED_ORIGINS_WRITE_DELAY_MS;
  /** Insertion order is last-visit order: a visit deletes and re-adds, so the oldest sit at the front. */
  let entries: Map<string, Entry> | null = null;
  const tabs = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();

  const load = (): Map<string, Entry> => {
    if (entries) return entries;
    entries = new Map();
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<Persisted>;
      if (parsed?.version === 1 && Array.isArray(parsed.origins)) {
        const valid = parsed.origins
          .filter((o) => typeof o?.origin === 'string' && visitedOriginOf(o.origin) === o.origin && Number.isFinite(o.visitedAt))
          .sort((a, b) => a.visitedAt - b.visitedAt);
        for (const o of valid) {
          const serverHeaders = cleanHeaders(o.serverHeaders);
          entries.set(o.origin, {
            visitedAt: o.visitedAt,
            ...(o.loginForm === true ? { loginForm: true as const } : {}),
            ...(serverHeaders.length ? { serverHeaders } : {}),
          });
        }
      }
    } catch {
      // Missing or unreadable: start empty.
    }
    prune(entries);
    return entries;
  };

  const prune = (map: Map<string, Entry>): void => {
    const cutoff = now() - VISITED_ORIGINS_RETENTION_MS;
    for (const [origin, entry] of map) {
      if (entry.visitedAt < cutoff) {
        map.delete(origin);
        tabs.delete(origin);
      }
    }
    for (const origin of map.keys()) {
      if (map.size <= VISITED_ORIGINS_CAP) break;
      map.delete(origin);
      tabs.delete(origin);
    }
  };

  /** Serialised after every earlier write or clear, and reads the map when it runs, so a clear is never undone. */
  const write = (): Promise<void> => {
    chain = chain
      .then(async () => {
        const map = load();
        if (map.size === 0) {
          await rm(filePath, { force: true });
          return;
        }
        const state: Persisted = {
          version: 1,
          origins: [...map].map(([origin, e]) => ({ origin, ...e })),
        };
        await writePrivateFile(filePath, `${JSON.stringify(redactJsonForDisk(state))}\n`);
      })
      .catch(() => undefined);
    return chain;
  };

  const schedule = (): void => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void write();
    }, delay);
    (timer as { unref?: () => void }).unref?.();
  };

  return {
    record(visit) {
      if (!options.enabled()) return;
      const origin = visitedOriginOf(visit.url);
      if (!origin) return;
      const map = load();
      const previous = map.get(origin);
      map.delete(origin);
      // A report that carries headers replaces them (the server may have been upgraded); one without keeps the last.
      const serverHeaders = visit.serverHeaders ? cleanHeaders(visit.serverHeaders) : (previous?.serverHeaders ?? []);
      map.set(origin, {
        visitedAt: now(),
        ...(visit.loginForm || previous?.loginForm ? { loginForm: true as const } : {}),
        ...(serverHeaders.length ? { serverHeaders } : {}),
      });
      if (visit.tabId) tabs.set(origin, visit.tabId);
      prune(map);
      schedule();
    },
    read(sinceMs, isTabOpen) {
      const map = load();
      prune(map);
      const out: VisitedOrigin[] = [];
      for (const [origin, entry] of map) {
        if (entry.visitedAt < sinceMs) continue;
        const tabId = tabs.get(origin);
        out.push({
          origin,
          visitedAt: entry.visitedAt,
          ...(tabId && isTabOpen?.(tabId) ? { tabId } : {}),
          ...(entry.loginForm ? { loginForm: true } : {}),
          ...(entry.serverHeaders ? { serverHeaders: entry.serverHeaders } : {}),
        });
      }
      return out.reverse();
    },
    forget(origin) {
      const key = visitedOriginOf(origin);
      if (!key) return;
      tabs.delete(key);
      if (load().delete(key)) schedule();
    },
    clear() {
      if (timer) clearTimeout(timer);
      timer = null;
      entries = new Map();
      tabs.clear();
      return write();
    },
    flush() {
      if (!timer) return chain;
      clearTimeout(timer);
      timer = null;
      return write();
    },
  };
}
