import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  DEFAULT_REMOTE_CONFIG,
  parseRemoteConfig,
  type RemoteConfig,
} from '@midnite/studio-shared/remote-config';

/**
 * Phase 157 Theme A — Remote config client service.
 *
 * **Self-contained by design** (like `account-service.ts`): imports only node
 * builtins and `@midnite/studio-shared/remote-config` so Studio and `apps/launcher`
 * can share it without pulling any other runtime or Electron dependency.
 */

export const REMOTE_CONFIG_FOCUS_THROTTLE_MS = 15 * 60 * 1000;
export const REMOTE_CONFIG_POLL_INTERVAL_MS = 60 * 60 * 1000;
export const REMOTE_CONFIG_TIMEOUT_MS = 10_000;
export const REMOTE_CONFIG_CACHE_FILE = 'remote-config.json';

interface CachedDiskPayload {
  etag: string | null;
  config: unknown;
}

export interface RemoteConfigServiceDeps {
  origin: string;
  dataDir: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  defaults?: RemoteConfig;
  onChanged?: (config: RemoteConfig) => void;
  now?: () => number;
  isWindowFocused?: () => boolean;
  log?: (message: string, detail?: unknown) => void;
  timeoutMs?: number;
}

export interface RemoteConfigService {
  init(): Promise<RemoteConfig>;
  start(): Promise<RemoteConfig>;
  refresh(): Promise<RemoteConfig>;
  onWindowFocus(): Promise<RemoteConfig | null>;
  current(): RemoteConfig;
  stop(): void;
}

export function createRemoteConfigService(deps: RemoteConfigServiceDeps): RemoteConfigService {
  const defaults = deps.defaults ?? DEFAULT_REMOTE_CONFIG;
  const now = deps.now ?? Date.now;
  const timeoutMs = deps.timeoutMs ?? REMOTE_CONFIG_TIMEOUT_MS;
  const cachePath = join(deps.dataDir, REMOTE_CONFIG_CACHE_FILE);
  const endpoint = `${deps.origin.replace(/\/+$/, '')}/api/v1/config`;

  let lastGood: RemoteConfig | null = null;
  let etag: string | null = null;
  let lastFetchAt: number | null = null;
  let inFlight: Promise<RemoteConfig> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let lastLoggedError: string | null = null;

  const logOnce = (key: string, detail?: unknown) => {
    if (lastLoggedError === key) return;
    lastLoggedError = key;
    deps.log?.(key, detail);
  };

  const current = (): RemoteConfig => lastGood ?? defaults;

  const persistCache = async (nextEtag: string | null, config: RemoteConfig): Promise<void> => {
    try {
      await mkdir(deps.dataDir, { recursive: true });
      const payload: CachedDiskPayload = { etag: nextEtag, config };
      await writeFile(cachePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (err) {
      logOnce(`remote-config: write cache failed`, err);
    }
  };

  const init = async (): Promise<RemoteConfig> => {
    try {
      const raw = await readFile(cachePath, 'utf8');
      const parsedJson = JSON.parse(raw) as Partial<CachedDiskPayload>;
      const config = parseRemoteConfig(parsedJson.config ?? parsedJson);
      if (config) {
        lastGood = config;
        etag = typeof parsedJson.etag === 'string' ? parsedJson.etag : null;
      }
    } catch {
      // Missing or corrupt cache falls back silently to defaults.
    }
    return current();
  };

  const doRefresh = async (): Promise<RemoteConfig> => {
    lastFetchAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {};
      if (etag) headers['if-none-match'] = etag;
      const res = await deps.fetch(endpoint, { method: 'GET', headers, signal: controller.signal });
      if (res.status === 304) {
        lastLoggedError = null;
        return current();
      }
      if (!res.ok) {
        logOnce(`remote-config: http ${res.status}`);
        return current();
      }
      const json: unknown = await res.json();
      const parsed = parseRemoteConfig(json);
      if (!parsed) {
        logOnce('remote-config: malformed payload');
        return current();
      }
      const nextEtag = res.headers.get('etag') ?? etag;
      const changed = JSON.stringify(parsed) !== JSON.stringify(current());
      lastGood = parsed;
      etag = nextEtag;
      lastLoggedError = null;
      await persistCache(nextEtag, parsed);
      if (changed) deps.onChanged?.(parsed);
      return current();
    } catch (err) {
      logOnce('remote-config: fetch failed', err);
      return current();
    } finally {
      clearTimeout(timer);
    }
  };

  const refresh = async (): Promise<RemoteConfig> => {
    if (inFlight) return inFlight;
    inFlight = doRefresh().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  const onWindowFocus = async (): Promise<RemoteConfig | null> => {
    if (lastFetchAt !== null && now() - lastFetchAt < REMOTE_CONFIG_FOCUS_THROTTLE_MS) {
      return null;
    }
    return refresh();
  };

  const start = async (): Promise<RemoteConfig> => {
    await init();
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        if (deps.isWindowFocused && !deps.isWindowFocused()) return;
        void refresh();
      }, REMOTE_CONFIG_POLL_INTERVAL_MS);
      pollTimer.unref?.();
    }
    return refresh();
  };

  const stop = (): void => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  return { init, start, refresh, onWindowFocus, current, stop };
}
