import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEFAULT_REMOTE_CONFIG, type RemoteConfig } from '@midnite/studio-shared/remote-config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createRemoteConfigService,
  REMOTE_CONFIG_CACHE_FILE,
  REMOTE_CONFIG_FOCUS_THROTTLE_MS,
} from './remote-config-service';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'midnite-remote-config-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('createRemoteConfigService', () => {
  it('returns defaults when offline and no disk cache exists', async () => {
    const dataDir = await makeTempDir();
    const log = vi.fn();
    const service = createRemoteConfigService({
      origin: 'https://accounts.example.com',
      dataDir,
      fetch: async () => {
        throw new Error('offline');
      },
      log,
    });

    const cfg = await service.start();
    service.stop();
    expect(cfg).toEqual(DEFAULT_REMOTE_CONFIG);
    expect(service.current()).toEqual(DEFAULT_REMOTE_CONFIG);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('persists valid config + ETag, sends If-None-Match, and keeps current on 304', async () => {
    const dataDir = await makeTempDir();
    const updated: RemoteConfig = { ...DEFAULT_REMOTE_CONFIG, version: 3 };
    const onChanged = vi.fn();
    const fetchMock = vi
      .fn<(url: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(updated), {
          status: 200,
          headers: { etag: '"v3"', 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 304, headers: { etag: '"v3"' } }));

    const service = createRemoteConfigService({
      origin: 'https://accounts.example.com',
      dataDir,
      fetch: fetchMock,
      onChanged,
    });

    const first = await service.refresh();
    expect(first).toEqual(updated);
    expect(onChanged).toHaveBeenCalledTimes(1);

    const second = await service.refresh();
    expect(second).toEqual(updated);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondInit = fetchMock.mock.calls[1]?.[1] as RequestInit | undefined;
    expect((secondInit?.headers as Record<string, string>)['if-none-match']).toBe('"v3"');

    const disk = JSON.parse(await readFile(join(dataDir, REMOTE_CONFIG_CACHE_FILE), 'utf8'));
    expect(disk).toEqual({ etag: '"v3"', config: updated });
  });

  it('keeps last-good config when server returns malformed payload', async () => {
    const dataDir = await makeTempDir();
    const good: RemoteConfig = { ...DEFAULT_REMOTE_CONFIG, version: 5 };
    await writeFile(join(dataDir, REMOTE_CONFIG_CACHE_FILE), JSON.stringify({ etag: '"v5"', config: good }), 'utf8');

    const log = vi.fn();
    const service = createRemoteConfigService({
      origin: 'https://accounts.example.com',
      dataDir,
      fetch: async () => new Response(JSON.stringify({ schemaVersion: 99 }), { status: 200 }),
      log,
    });

    await service.init();
    expect(service.current()).toEqual(good);

    const after = await service.refresh();
    expect(after).toEqual(good);
    expect(log).toHaveBeenCalledWith('remote-config: malformed payload', undefined);
  });

  it('throttles onWindowFocus to at most once every 15 minutes', async () => {
    const dataDir = await makeTempDir();
    let clock = 1_000_000;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(DEFAULT_REMOTE_CONFIG), { status: 200 }));

    const service = createRemoteConfigService({
      origin: 'https://accounts.example.com',
      dataDir,
      fetch: fetchMock,
      now: () => clock,
    });

    await service.refresh();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    clock += REMOTE_CONFIG_FOCUS_THROTTLE_MS - 1;
    expect(await service.onWindowFocus()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    clock += 1;
    expect(await service.onWindowFocus()).toEqual(DEFAULT_REMOTE_CONFIG);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
