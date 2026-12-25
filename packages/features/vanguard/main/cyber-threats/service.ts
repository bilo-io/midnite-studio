/**
 * Main-process Global Cyberattack Map threat-intel aggregator service.
 *
 * Fetches 6 unauthenticated public sources strictly through
 * `guardedFetchFor('vanguard')` (never raw `fetch`), enforces per-source
 * timeouts, HTTP 429 cooldowns, single-flight coalescing, 30-day retention,
 * cross-source deduplication, and atomic disk caching with stale fallback.
 */

import { EgressBlockedError, guardedFetchFor } from '@midnite/studio-runtime';
import type {
  CyberIncident,
  CyberSourceId,
  CyberSourceStatus,
  CyberThreatSnapshot,
  CyberThreatSnapshotResult,
} from '@midnite/studio-shared';

import { createCyberThreatsDiskCache, type CyberThreatsDiskCache } from './disk-cache';
import {
  MAX_FEED_BODY_CHARS,
  parseGdeltDoc,
  parseRansomwareLive,
  parseRssOrAtom,
} from './parsers';

export const DEFAULT_CACHE_TTL_MS = 20 * 60 * 1000;
export const SOURCE_TIMEOUT_MS = 12_000;
export const RATE_LIMIT_COOLDOWN_MS = 30 * 60 * 1000;
export const INCIDENT_RETENTION_DAYS = 30;
export const MAX_INCIDENTS = 1_500;

export type CyberThreatsFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface CyberThreatsServiceOptions {
  userData: string;
  fetchImpl?: CyberThreatsFetch;
  cache?: CyberThreatsDiskCache;
  now?: () => number;
  cacheTtlMs?: number;
  onChanged?: () => void;
  log?: (level: 'info' | 'warn' | 'error', message: string) => void;
}

export interface CyberThreatsService {
  get(): Promise<CyberThreatSnapshotResult>;
  refresh(): Promise<CyberThreatSnapshotResult>;
}

type FeedSourceDef = {
  id: CyberSourceId;
  name: string;
  url: string;
  accept: string;
  parse: (body: string) => CyberIncident[];
};

const FEED_SOURCES: readonly FeedSourceDef[] = [
  {
    id: 'ransomware-live',
    name: 'Ransomware.live',
    url: 'https://api.ransomware.live/v2/recentvictims',
    accept: 'application/json',
    parse: parseRansomwareLive,
  },
  {
    id: 'gdelt',
    name: 'GDELT',
    url: 'https://api.gdeltproject.org/api/v2/doc/doc?query=(cyberattack%20OR%20ransomware%20OR%20%22data%20breach%22)%20sourcelang:eng&mode=artlist&format=json&maxrecords=250&timespan=14d',
    accept: 'application/json',
    parse: parseGdeltDoc,
  },
  {
    id: 'the-record',
    name: 'The Record',
    url: 'https://therecord.media/feed/',
    accept: 'application/rss+xml, application/xml, text/xml',
    parse: (body) => parseRssOrAtom(body, 'the-record', 'The Record'),
  },
  {
    id: 'hacker-news',
    name: 'The Hacker News',
    url: 'https://thehackernews.com/feeds/posts/default',
    accept: 'application/atom+xml, application/rss+xml, application/xml',
    parse: (body) => parseRssOrAtom(body, 'hacker-news', 'The Hacker News'),
  },
  {
    id: 'bleeping-computer',
    name: 'BleepingComputer',
    url: 'https://www.bleepingcomputer.com/feed/',
    accept: 'application/rss+xml, application/xml, text/xml',
    parse: (body) => parseRssOrAtom(body, 'bleeping-computer', 'BleepingComputer'),
  },
  {
    id: 'cisa',
    name: 'CISA',
    url: 'https://www.cisa.gov/cybersecurity-advisories/all.xml',
    accept: 'application/rss+xml, application/xml, text/xml',
    parse: (body) => parseRssOrAtom(body, 'cisa', 'CISA'),
  },
];

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 72);
}

function richnessScore(item: CyberIncident): number {
  let score = 0;
  if (item.threatGroup) score += 3;
  if (item.sector) score += 2;
  if (item.summary) score += 1;
  if (item.url) score += 1;
  if (item.sourceId === 'ransomware-live') score += 2;
  return score;
}

function deduplicateAndBound(incidents: readonly CyberIncident[], nowMs: number): CyberIncident[] {
  const cutoffMs = nowMs - INCIDENT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const byKey = new Map<string, CyberIncident>();

  for (const item of incidents) {
    if (item.publishedAt < cutoffMs) continue;
    const urlKey = item.url ? `url:${item.url.toLowerCase()}` : null;
    const titleKey = `t:${item.countryIso2}:${item.date}:${normalizeTitleKey(item.title)}`;

    const existing = (urlKey ? byKey.get(urlKey) : undefined) ?? byKey.get(titleKey);
    if (!existing || richnessScore(item) > richnessScore(existing)) {
      if (existing) {
        if (existing.url) byKey.delete(`url:${existing.url.toLowerCase()}`);
        byKey.delete(
          `t:${existing.countryIso2}:${existing.date}:${normalizeTitleKey(existing.title)}`,
        );
      }
      if (urlKey) byKey.set(urlKey, item);
      byKey.set(titleKey, item);
    }
  }

  const unique = [...new Set(byKey.values())];
  unique.sort((a, b) => b.publishedAt - a.publishedAt || a.id.localeCompare(b.id));
  return unique.slice(0, MAX_INCIDENTS);
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers?.get('content-length');
  if (contentLength) {
    const parsedLen = Number.parseInt(contentLength, 10);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error(`Feed response exceeded ${maxBytes} bytes`);
    }
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    if (text.length > maxBytes) {
      throw new Error(`Feed response exceeded ${maxBytes} bytes`);
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  const chunks: string[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`Feed response exceeded ${maxBytes} bytes`);
        }
        chunks.push(decoder.decode(value, { stream: true }));
      }
    }
    chunks.push(decoder.decode());
    return chunks.join('');
  } finally {
    reader.releaseLock();
  }
}

export function createCyberThreatsService(options: CyberThreatsServiceOptions): CyberThreatsService {
  // Always default to `guardedFetchFor('vanguard')` — never bare `fetch`.
  const fetchFn: CyberThreatsFetch = options.fetchImpl ?? guardedFetchFor('vanguard');
  const cache = options.cache ?? createCyberThreatsDiskCache(options.userData);
  const now = options.now ?? Date.now;
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;

  let memorySnapshot: CyberThreatSnapshot | null = null;
  let inflight: Promise<CyberThreatSnapshotResult> | null = null;
  const cooldownUntil = new Map<CyberSourceId, number>();

  async function loadCached(): Promise<CyberThreatSnapshot | null> {
    if (memorySnapshot) return memorySnapshot;
    const fromDisk = await cache.read();
    if (fromDisk) memorySnapshot = fromDisk;
    return fromDisk;
  }

  async function fetchOneSource(
    source: FeedSourceDef,
    cached: CyberThreatSnapshot | null,
    nowMs: number,
  ): Promise<{ incidents: CyberIncident[]; status: CyberSourceStatus; blocked: boolean }> {
    const cooledUntil = cooldownUntil.get(source.id) ?? 0;
    if (cooledUntil > nowMs) {
      const prior = cached?.incidents.filter((i) => i.sourceId === source.id) ?? [];
      return {
        incidents: prior,
        status: {
          id: source.id,
          name: source.name,
          status: 'rate-limited',
          fetchedAt: cached?.sources.find((s) => s.id === source.id)?.fetchedAt ?? null,
          itemCount: prior.length,
          error: 'Cooling down after HTTP 429',
        },
        blocked: false,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);
    try {
      const response = await fetchFn(source.url, {
        method: 'GET',
        headers: {
          Accept: source.accept,
          'User-Agent': 'MidniteStudio/1.0 (+https://midnyte.io)',
        },
        signal: controller.signal,
      });

      if (response.status === 429) {
        cooldownUntil.set(source.id, nowMs + RATE_LIMIT_COOLDOWN_MS);
        const prior = cached?.incidents.filter((i) => i.sourceId === source.id) ?? [];
        return {
          incidents: prior,
          status: {
            id: source.id,
            name: source.name,
            status: 'rate-limited',
            fetchedAt: cached?.sources.find((s) => s.id === source.id)?.fetchedAt ?? null,
            itemCount: prior.length,
            error: 'HTTP 429 rate limited',
          },
          blocked: false,
        };
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const body = await readBoundedText(response, MAX_FEED_BODY_CHARS);
      const parsed = source.parse(body);
      return {
        incidents: parsed,
        status: {
          id: source.id,
          name: source.name,
          status: 'ok',
          fetchedAt: nowMs,
          itemCount: parsed.length,
        },
        blocked: false,
      };
    } catch (error: unknown) {
      const isBlocked =
        error instanceof EgressBlockedError ||
        (typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          (error as { code?: unknown }).code === 'EGRESS_BLOCKED');

      const message = error instanceof Error ? error.message : String(error);
      const prior = isBlocked ? [] : (cached?.incidents.filter((i) => i.sourceId === source.id) ?? []);
      return {
        incidents: prior,
        status: {
          id: source.id,
          name: source.name,
          status: isBlocked ? 'blocked' : 'error',
          fetchedAt: isBlocked
            ? null
            : (cached?.sources.find((s) => s.id === source.id)?.fetchedAt ?? null),
          itemCount: prior.length,
          error: message.slice(0, 280),
        },
        blocked: isBlocked,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function runFetch(force: boolean): Promise<CyberThreatSnapshotResult> {
    const nowMs = now();
    const cached = await loadCached();

    if (!force && cached && nowMs - cached.fetchedAt < cacheTtlMs) {
      return {
        ok: true,
        snapshot: {
          ...cached,
          fromCache: true,
          stale: false,
        },
      };
    }

    const results = await Promise.all(
      FEED_SOURCES.map((source) => fetchOneSource(source, cached, nowMs)),
    );

    const allBlocked = results.every((r) => r.blocked);
    if (allBlocked) {
      return {
        ok: false,
        kind: 'blocked',
        message: 'Cyber threat feeds are paused in Settings ▸ Privacy.',
        ...(cached ? { cached: { ...cached, fromCache: true, stale: true } } : {}),
      };
    }

    const okCount = results.filter((r) => r.status.status === 'ok').length;
    const statuses = results.map((r) => r.status);

    if (okCount === 0) {
      if (cached) {
        const staleSnapshot: CyberThreatSnapshot = {
          ...cached,
          fromCache: true,
          stale: true,
          sources: statuses,
        };
        return { ok: true, snapshot: staleSnapshot };
      }
      return {
        ok: false,
        kind: 'error',
        message: 'Live threat feeds are currently unreachable.',
      };
    }

    const merged = deduplicateAndBound(
      results.flatMap((r) => r.incidents),
      nowMs,
    );

    const snapshot: CyberThreatSnapshot = {
      fetchedAt: nowMs,
      fromCache: false,
      stale: false,
      incidents: merged,
      sources: statuses,
    };

    memorySnapshot = snapshot;
    try {
      await cache.write(snapshot);
    } catch (error: unknown) {
      options.log?.('warn', `cyber-threats cache write failed: ${String(error)}`);
    }
    options.onChanged?.();

    return { ok: true, snapshot };
  }

  function singleFlight(force: boolean): Promise<CyberThreatSnapshotResult> {
    if (inflight) return inflight;
    inflight = runFetch(force).finally(() => {
      inflight = null;
    });
    return inflight;
  }

  return {
    get: () => singleFlight(false),
    refresh: () => singleFlight(true),
  };
}
