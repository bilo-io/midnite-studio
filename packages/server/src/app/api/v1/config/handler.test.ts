import { DEFAULT_REMOTE_CONFIG, parseRemoteConfig } from '@midnite/studio-shared/remote-config';
import { describe, expect, it } from 'vitest';

import { CONFIG_CACHE_CONTROL, makeGetConfigHandler } from './handler';

const ctx = { params: Promise.resolve({}) };

describe('GET /api/v1/config', () => {
  it('falls back to DEFAULT_REMOTE_CONFIG with cache headers and ETag when nothing is published', async () => {
    const handler = makeGetConfigHandler({ latestPublished: async () => null });
    const res = await handler(new Request('https://accounts.example.com/api/v1/config'), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CONFIG_CACHE_CONTROL);
    expect(res.headers.get('etag')).toBe('"v0"');
    const json = await res.json();
    expect(parseRemoteConfig(json)).toEqual(DEFAULT_REMOTE_CONFIG);
  });

  it('serves the latest published config with its version ETag', async () => {
    const published = { ...DEFAULT_REMOTE_CONFIG, version: 7 };
    const handler = makeGetConfigHandler({
      latestPublished: async () => ({ version: 7, body: published }),
    });
    const res = await handler(new Request('https://accounts.example.com/api/v1/config'), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CONFIG_CACHE_CONTROL);
    expect(res.headers.get('etag')).toBe('"v7"');
    expect(await res.json()).toEqual(published);
  });

  it('honours If-None-Match and returns 304 without a body', async () => {
    const published = { ...DEFAULT_REMOTE_CONFIG, version: 7 };
    const handler = makeGetConfigHandler({
      latestPublished: async () => ({ version: 7, body: published }),
    });
    const res = await handler(
      new Request('https://accounts.example.com/api/v1/config', {
        headers: { 'if-none-match': '"v7"' },
      }),
      ctx,
    );
    expect(res.status).toBe(304);
    expect(res.headers.get('etag')).toBe('"v7"');
    expect(res.headers.get('cache-control')).toBe(CONFIG_CACHE_CONTROL);
    expect(await res.text()).toBe('');
  });

  it('returns 200 when If-None-Match does not match the current ETag', async () => {
    const published = { ...DEFAULT_REMOTE_CONFIG, version: 8 };
    const handler = makeGetConfigHandler({
      latestPublished: async () => ({ version: 8, body: published }),
    });
    const res = await handler(
      new Request('https://accounts.example.com/api/v1/config', {
        headers: { 'if-none-match': '"v7"' },
      }),
      ctx,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toBe('"v8"');
  });
});
