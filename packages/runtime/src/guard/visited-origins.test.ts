import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sitesCheck } from './checks/sites';
import { createGuardResolvers } from './resolvers';
import {
  VISITED_ORIGINS_CAP,
  VISITED_ORIGINS_FILE,
  VISITED_ORIGINS_RETENTION_MS,
  createVisitedOriginsStore,
  visitedOriginOf,
} from './visited-origins';

const DAY = 24 * 60 * 60 * 1000;
let dir: string;
let clock: number;
let on: boolean;
const make = () => createVisitedOriginsStore({ directory: dir, enabled: () => on, now: () => clock, writeDelayMs: 1 });
const file = () => join(dir, VISITED_ORIGINS_FILE);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'visited-origins-'));
  clock = Date.UTC(2026, 11, 1);
  on = true;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('visitedOriginOf', () => {
  it('keeps scheme, host and port only', () => {
    expect(visitedOriginOf('https://user:pw@Example.COM:8443/a/b?token=x#frag')).toBe('https://example.com:8443');
    expect(visitedOriginOf('https://example.com:443/login')).toBe('https://example.com');
    expect(visitedOriginOf('http://localhost:3000/?q=1')).toBe('http://localhost:3000');
  });

  it('drops anything that is not http or https', () => {
    for (const url of ['about:blank', 'file:///etc/passwd', 'data:text/html,hi', 'javascript:alert(1)', 'not a url', 'chrome://settings']) {
      expect(visitedOriginOf(url)).toBeNull();
    }
  });
});

describe('createVisitedOriginsStore', () => {
  it('records nothing, and writes nothing, while the switch is off', async () => {
    on = false;
    const store = make();
    store.record({ url: 'https://example.com/a', tabId: 't1' });
    await store.flush();
    expect(store.read(0)).toEqual([]);
    expect(existsSync(file())).toBe(false);
  });

  it('keeps one entry per origin with no path, query or credentials on disk', async () => {
    const store = make();
    store.record({ url: 'https://a.example/secret/path?token=abc', tabId: 't1' });
    clock += 1000;
    store.record({ url: 'https://a.example/other' });
    store.record({ url: 'http://b.example:8080/login', loginForm: true });
    await store.flush();
    const text = readFileSync(file(), 'utf8');
    expect(text).not.toMatch(/secret|token|\/path|\/other|\/login|"t1"|tabId/);
    expect(statSync(file()).mode & 0o777).toBe(0o600);
    expect(store.read(0).map((v) => v.origin)).toEqual(['http://b.example:8080', 'https://a.example']);
    expect(make().read(0)).toEqual([
      { origin: 'http://b.example:8080', visitedAt: clock, loginForm: true },
      { origin: 'https://a.example', visitedAt: clock },
    ]);
  });

  it('reports the tab only while it is still open, and never persists it', async () => {
    const store = make();
    store.record({ url: 'https://a.example/', tabId: 't1' });
    expect(store.read(0, (id) => id === 't1')[0]?.tabId).toBe('t1');
    expect(store.read(0, () => false)[0]?.tabId).toBeUndefined();
    await store.flush();
    expect(make().read(0, () => true)[0]?.tabId).toBeUndefined();
  });

  it('drops origins past the 30-day retention and filters by the window asked for', () => {
    const store = make();
    store.record({ url: 'https://old.example/' });
    clock += 10 * DAY;
    store.record({ url: 'https://new.example/' });
    expect(store.read(clock - DAY).map((v) => v.origin)).toEqual(['https://new.example']);
    clock += VISITED_ORIGINS_RETENTION_MS - 5 * DAY;
    expect(store.read(0).map((v) => v.origin)).toEqual(['https://new.example']);
  });

  it(`keeps at most ${VISITED_ORIGINS_CAP} origins, least recent dropped first`, () => {
    const store = make();
    for (let i = 0; i < VISITED_ORIGINS_CAP + 5; i += 1) {
      clock += 1;
      store.record({ url: `https://h${i}.example/` });
    }
    const all = store.read(0);
    expect(all).toHaveLength(VISITED_ORIGINS_CAP);
    expect(all.some((v) => v.origin === 'https://h0.example')).toBe(false);
    expect(all[0]?.origin).toBe(`https://h${VISITED_ORIGINS_CAP + 4}.example`);
  });

  it('clear forgets everything and removes the file, even with a write pending', async () => {
    const store = make();
    store.record({ url: 'https://a.example/' });
    await store.flush();
    expect(existsSync(file())).toBe(true);
    store.record({ url: 'https://b.example/' });
    await store.clear();
    await store.flush();
    expect(store.read(0)).toEqual([]);
    expect(existsSync(file())).toBe(false);
    expect(make().read(0)).toEqual([]);
  });

  it('forget drops one origin and keeps the rest', async () => {
    const store = make();
    store.record({ url: 'https://a.example/' });
    store.record({ url: 'https://b.example/' });
    store.forget('https://a.example/anything');
    await store.flush();
    expect(make().read(0).map((v) => v.origin)).toEqual(['https://b.example']);
  });

  it('ignores a tampered file entry that is not a bare origin', async () => {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(file(), JSON.stringify({ version: 1, origins: [{ origin: 'https://a.example/path?x=1', visitedAt: clock }, { origin: 'https://ok.example', visitedAt: clock }] }));
    expect(make().read(0).map((v) => v.origin)).toEqual(['https://ok.example']);
  });
});

describe('the sites check consumes the store', () => {
  it('feeds `history` through createGuardResolvers and flags a ClickFix origin', async () => {
    const store = make();
    store.record({ url: 'https://captcha-verify.example/step?id=9', tabId: 'tab-3' });
    const resolvers = createGuardResolvers({
      userData: dir,
      home: dir,
      repos: () => [],
      fetch: async () => {
        throw new Error('offline');
      },
      readBrowserHistory: (since) => store.read(since, () => true),
      now: () => clock,
    });
    const history = await resolvers.history!({} as never);
    const findings = sitesCheck.run({ history, threatFeed: { clickfixDomains: ['captcha-verify.example'] } }) as { fingerprint: string }[];
    expect(findings.map((f) => f.fingerprint)).toEqual(['sites:clickfix:captcha-verify.example']);
  });

  it('has no history resolver without a reader, so the check is skipped as before', () => {
    const resolvers = createGuardResolvers({ userData: dir, home: dir, repos: () => [], fetch: async () => { throw new Error('offline'); } });
    expect(resolvers.history).toBeUndefined();
  });
});

describe('server headers and the URLhaus feed (Phase 122 Theme E)', () => {
  const sweepResolvers = (fetch: Parameters<typeof createGuardResolvers>[0]['fetch'], store: ReturnType<typeof make>) =>
    createGuardResolvers({ userData: dir, home: dir, repos: () => [], fetch, readBrowserHistory: (since) => store.read(since), now: () => clock });
  const reply = (body: string, ok = true) => async () => ({ ok, status: ok ? 200 : 503, headers: { get: () => null }, json: async () => null, text: async () => body });
  const offline = async (): Promise<never> => {
    throw new Error('offline');
  };

  it('keeps the announced headers, cleaned, across a later report without them and a reload', async () => {
    const store = make();
    store.record({ url: 'https://old.example/', serverHeaders: ['Apache/2.2.15\r\nx', 'x'.repeat(500), ''] });
    store.record({ url: 'https://old.example/login', loginForm: true });
    await store.flush();
    const [visit] = make().read(0);
    expect(visit!.serverHeaders).toEqual(['Apache/2.2.15  x', 'x'.repeat(120)]);
    const findings = sitesCheck.run({ history: [visit] }) as { fingerprint: string }[];
    expect(findings.map((f) => f.fingerprint)).toContain('sites:eol:old.example:Apache 2.2 or older');
  });

  it('feeds `phishingHosts` from URLhaus, keeps the hosts for when the download fails, and flags a visit', async () => {
    const store = make();
    store.record({ url: 'https://bad.example/' });
    const hosts = await sweepResolvers(reply('# URLhaus\nhttp://bad.example/payload.sh\n'), store).phishingHosts!({} as never);
    expect(hosts).toEqual(['bad.example']);
    const findings = sitesCheck.run({ history: store.read(0), phishingHosts: hosts }) as { fingerprint: string }[];
    expect(findings.map((f) => f.fingerprint)).toEqual(['sites:phishing:bad.example']);

    await expect(sweepResolvers(offline, store).phishingHosts!({} as never)).resolves.toEqual(['bad.example']);
    await expect(sweepResolvers(reply('<html>blocked</html>'), store).phishingHosts!({} as never)).resolves.toEqual(['bad.example']);
  });

  it('throws with neither a download nor a cache, so the input is recorded as skipped', async () => {
    await expect(sweepResolvers(offline, make()).phishingHosts!({} as never)).rejects.toThrow('URLhaus');
    await expect(sweepResolvers(reply('', false), make()).phishingHosts!({} as never)).rejects.toThrow('URLhaus');
  });
});
