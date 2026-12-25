// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EgressBlockedError } from '@midnite/studio-runtime';

import { CYBER_THREATS_CACHE_REL } from './disk-cache';
import { createCyberThreatsService } from './service';

const NOW_MS = Date.parse('2026-12-24T12:00:00Z');

const RW_FIXTURE = JSON.stringify([
  {
    post_title: 'Berlin Hospital',
    group_name: 'LockBit',
    country: 'DE',
    discovered: '2026-12-23 10:00:00',
    activity: 'Healthcare',
    post_url: 'https://www.ransomware.live/id/berlin',
  },
]);

const GDELT_FIXTURE = JSON.stringify({
  articles: [
    {
      title: 'Japanese telecom hit by DDoS attack',
      url: 'https://example.com/jp-ddos',
      seendate: '20261223T110000Z',
    },
    // Duplicate URL of an RSS item to prove dedupe keeps one record
    {
      title: 'Ukraine CERT-UA warns of new wiper',
      url: 'https://therecord.media/ua-wiper',
      seendate: '20261223T120000Z',
    },
  ],
});

const RECORD_FIXTURE = `<rss><channel><item>
  <title>Ukraine CERT-UA warns of new wiper</title>
  <link>https://therecord.media/ua-wiper</link>
  <pubDate>Wed, 23 Dec 2026 12:00:00 GMT</pubDate>
  <description>Detailed technical analysis of destructive malware in Ukraine.</description>
</item></channel></rss>`;

const EMPTY_RSS = '<rss><channel></channel></rss>';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'cyber-threats-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

function makeMockFetch(overrides?: Partial<Record<string, () => Promise<Response>>>) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    for (const [host, handler] of Object.entries(overrides ?? {})) {
      if (url.includes(host) && handler) return handler();
    }
    if (url.includes('api.ransomware.live')) return new Response(RW_FIXTURE, { status: 200 });
    if (url.includes('api.gdeltproject.org')) return new Response(GDELT_FIXTURE, { status: 200 });
    if (url.includes('therecord.media')) return new Response(RECORD_FIXTURE, { status: 200 });
    return new Response(EMPTY_RSS, { status: 200 });
  });
}

describe('createCyberThreatsService', () => {
  it('aggregates multiple feeds, deduplicates by URL, persists disk cache, and coalesces concurrent calls', async () => {
    const userData = await makeTempDir();
    const fetchImpl = makeMockFetch();
    const onChanged = vi.fn();

    const service = createCyberThreatsService({
      userData,
      fetchImpl,
      now: () => NOW_MS,
      onChanged,
    });

    // Single-flight coalescing: two concurrent get() calls share one set of 6 fetches.
    const [res1, res2] = await Promise.all([service.get(), service.get()]);
    expect(res1.ok).toBe(true);
    expect(res2.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(6);
    expect(onChanged).toHaveBeenCalledTimes(1);

    if (res1.ok) {
      expect(res1.snapshot.fromCache).toBe(false);
      // 3 distinct incidents (DE, JP, UA deduped from GDELT + The Record)
      expect(res1.snapshot.incidents).toHaveLength(3);
      const ua = res1.snapshot.incidents.find((i) => i.countryIso2 === 'UA');
      // Richer metadata (The Record had summary) wins dedupe
      expect(ua?.summary).toContain('destructive malware');
    }

    // Second service instance reads fresh disk cache without hitting network.
    const fetchImpl2 = makeMockFetch();
    const service2 = createCyberThreatsService({
      userData,
      fetchImpl: fetchImpl2,
      now: () => NOW_MS + 60_000,
    });
    const cachedRes = await service2.get();
    expect(cachedRes.ok).toBe(true);
    if (cachedRes.ok) {
      expect(cachedRes.snapshot.fromCache).toBe(true);
      expect(cachedRes.snapshot.stale).toBe(false);
      expect(cachedRes.snapshot.incidents).toHaveLength(3);
    }
    expect(fetchImpl2).not.toHaveBeenCalled();
  });

  it('applies 429 cooldown backoff and falls back to stale disk cache when all live feeds fail', async () => {
    const userData = await makeTempDir();
    let clock = NOW_MS;

    // Seed cache first
    const seedService = createCyberThreatsService({
      userData,
      fetchImpl: makeMockFetch(),
      now: () => clock,
    });
    await seedService.refresh();

    // Advance past 20-min TTL; simulate 429 on ransomware.live and 503 on others
    clock += 25 * 60 * 1000;
    const failingFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('api.ransomware.live')) return new Response('rate limit', { status: 429 });
      return new Response('unavailable', { status: 503 });
    });

    const service = createCyberThreatsService({
      userData,
      fetchImpl: failingFetch,
      now: () => clock,
    });

    const res = await service.get();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.snapshot.fromCache).toBe(true);
      expect(res.snapshot.stale).toBe(true);
      expect(res.snapshot.incidents).toHaveLength(3);
      expect(res.snapshot.sources.find((s) => s.id === 'ransomware-live')?.status).toBe(
        'rate-limited',
      );
    }

    // Refresh again inside 30-min cooldown: ransomware.live should NOT be fetched again.
    failingFetch.mockClear();
    await service.refresh();
    const calledUrls = failingFetch.mock.calls.map((c) => String(c[0]));
    expect(calledUrls.some((u) => u.includes('api.ransomware.live'))).toBe(false);
  });

  it('returns kind: blocked when EgressBlockedError blocks all feeds', async () => {
    const userData = await makeTempDir();
    const blockedFetch = vi.fn(async () => {
      throw new EgressBlockedError('api.ransomware.live', 'cyber-threat-feeds');
    });

    const service = createCyberThreatsService({
      userData,
      fetchImpl: blockedFetch,
      now: () => NOW_MS,
    });

    const res = await service.get();
    expect(res).toEqual({
      ok: false,
      kind: 'blocked',
      message: 'Cyber threat feeds are paused in Settings ▸ Privacy.',
    });
  });

  it('recovers cleanly from a corrupt disk cache file', async () => {
    const userData = await makeTempDir();
    const cachePath = join(userData, CYBER_THREATS_CACHE_REL);
    await createCyberThreatsService({
      userData,
      fetchImpl: makeMockFetch(),
      now: () => NOW_MS,
    }).refresh();

    await writeFile(cachePath, '{corrupt json', 'utf8');

    const service = createCyberThreatsService({
      userData,
      fetchImpl: makeMockFetch(),
      now: () => NOW_MS,
    });
    const res = await service.get();
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.snapshot.incidents).toHaveLength(3);
  });

  it('drops stale titleKey when a richer URL duplicate replaces an item with a different headline', async () => {
    const userData = await makeTempDir();
    const fetchImpl = makeMockFetch({
      'api.gdeltproject.org': async () =>
        new Response(
          JSON.stringify({
            articles: [
              {
                title: 'Short headline about Ukraine wiper',
                url: 'https://therecord.media/ua-wiper',
                seendate: '20261223T120000Z',
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const service = createCyberThreatsService({
      userData,
      fetchImpl,
      now: () => NOW_MS,
    });
    const res = await service.get();
    expect(res.ok).toBe(true);
    if (res.ok) {
      const uaItems = res.snapshot.incidents.filter((i) => i.countryIso2 === 'UA');
      expect(uaItems).toHaveLength(1);
      expect(uaItems[0]?.title).toBe('Ukraine CERT-UA warns of new wiper');
    }
  });

  it('rejects oversized Content-Length and cancels oversized streamed feed bodies without unbounded buffering', async () => {
    const userData = await makeTempDir();
    let streamCancelled = false;
    const fetchImpl = makeMockFetch({
      'api.gdeltproject.org': async () =>
        new Response('[]', {
          status: 200,
          headers: { 'content-length': '999999999' },
        }),
      'therecord.media': async () => {
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.enqueue(new Uint8Array(1_500_000));
          },
          cancel() {
            streamCancelled = true;
          },
        });
        return new Response(stream, { status: 200 });
      },
    });

    const service = createCyberThreatsService({
      userData,
      fetchImpl,
      now: () => NOW_MS,
    });
    const res = await service.get();
    expect(res.ok).toBe(true);
    expect(streamCancelled).toBe(true);
    if (res.ok) {
      expect(res.snapshot.sources.find((s) => s.id === 'gdelt')?.status).toBe('error');
      expect(res.snapshot.sources.find((s) => s.id === 'the-record')?.status).toBe('error');
    }
  });
});
