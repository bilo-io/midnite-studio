import { createServer } from 'node:https';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeExec, out } from '../container/fake-exec.test-helper';
import { exposureResolve, lanTlsHealthFetch } from './expose-plan';
import { lanTlsEnsure } from './lan-tls';
import { lanTlsClientFetch } from './local-trust';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'expose-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const ready = JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'mac.tail1.ts.net.' } });
const deps = (exec: ReturnType<typeof fakeExec>['exec']) => ({ exec, port: 3939, tlsDir: join(dir, 'tls'), hostname: () => 'Bilos-Mac' });

describe('exposureResolve', () => {
  it('off and absent resolve to no plan and run nothing', async () => {
    const { exec, calls } = fakeExec({});
    expect(await exposureResolve(undefined, deps(exec))).toEqual({ plan: null });
    expect(await exposureResolve({ mode: 'off', lanAddress: '192.168.1.20' }, deps(exec))).toEqual({ plan: null });
    expect(calls).toHaveLength(0);
  });

  it('tailscale: ROOT_URL is the MagicDNS name, serve is up on activate and off on deactivate', async () => {
    const { exec, calls } = fakeExec({ 'tailscale status --json': out(ready), 'tailscale serve': out('') });
    const { plan } = await exposureResolve({ mode: 'tailscale', ssh: false }, deps(exec));
    expect(plan?.url).toBe('https://mac.tail1.ts.net:3939/');
    expect(plan?.sshUrl).toBeNull();
    expect(plan?.exposure).not.toHaveProperty('ssh');
    expect(plan?.exposure).toMatchObject({ kind: 'tailscale', rootUrl: 'https://mac.tail1.ts.net:3939/', domain: 'mac.tail1.ts.net' });
    await plan!.activate();
    await plan!.deactivate();
    expect(calls.filter((c) => c.args[0] === 'serve').map((c) => c.args)).toEqual([
      ['serve', '--bg', '--https=3939', 'http://127.0.0.1:3939'],
      ['serve', '--https=3939', 'off'],
    ]);
  });

  it('tailscale with SSH on (the default when exposed): a TCP serve on port+1, off again on deactivate', async () => {
    const { exec, calls } = fakeExec({ 'tailscale status --json': out(ready), 'tailscale serve': out('') });
    const { plan } = await exposureResolve({ mode: 'tailscale' }, deps(exec));
    expect(plan?.sshUrl).toBe('ssh://git@mac.tail1.ts.net:3940/');
    expect(plan?.exposure).toMatchObject({ ssh: { hostPort: 3940 } });
    expect((await plan!.activate()).ok).toBe(true);
    await plan!.deactivate();
    expect(calls.filter((c) => c.args[0] === 'serve').map((c) => c.args)).toEqual([
      ['serve', '--bg', '--https=3939', 'http://127.0.0.1:3939'],
      ['serve', '--bg', '--tcp=3940', 'tcp://127.0.0.1:3940'],
      ['serve', '--https=3939', 'off'],
      ['serve', '--tcp=3940', 'off'],
    ]);
  });

  it('an exposed forge carries lockout and two-factor advice', async () => {
    const { plan } = await exposureResolve({ mode: 'lan', lanAddress: '192.168.1.20' }, deps(fakeExec({}).exec));
    expect(plan?.advice.join(' ')).toMatch(/two-factor/i);
    expect(plan?.advice.join(' ')).toMatch(/lock/i);
  });

  it('tailscale missing or logged out degrades to loopback with a warning', async () => {
    const none = await exposureResolve({ mode: 'tailscale' }, deps(fakeExec({}).exec));
    expect(none.plan).toBeNull();
    expect(none.warning).toContain('not installed');
    const out1 = await exposureResolve({ mode: 'tailscale' }, deps(fakeExec({ 'tailscale status --json': out(JSON.stringify({ BackendState: 'NeedsLogin' })) }).exec));
    expect(out1.plan).toBeNull();
    expect(out1.warning).toContain('not ready');
  });

  it('lan: refuses a wildcard or missing address, never exposing', async () => {
    const { exec } = fakeExec({});
    for (const lanAddress of [undefined, '0.0.0.0', '127.0.0.1']) {
      const r = await exposureResolve({ mode: 'lan', lanAddress }, deps(exec));
      expect(r.plan).toBeNull();
      expect(r.warning).toBeDefined();
    }
  });

  it('lan: issues the CA and certificate, serves HTTPS on the .local name', async () => {
    const { plan } = await exposureResolve({ mode: 'lan', lanAddress: '192.168.1.20' }, deps(fakeExec({}).exec));
    expect(plan).toMatchObject({ mode: 'lan', url: 'https://bilos-mac.local:3939/' });
    expect(plan?.exposure).toMatchObject({ kind: 'lan', address: '192.168.1.20', domain: 'bilos-mac.local' });
    expect(plan?.health?.url).toBe('https://bilos-mac.local:3939/api/healthz');
    expect(plan?.tls?.caFingerprint).toMatch(/^[0-9A-F:]+$/);
    expect(plan?.sshUrl).toBe('ssh://git@bilos-mac.local:3940/');
    expect(plan?.trustSteps?.length).toBeGreaterThan(0);
    expect(plan?.local).toMatchObject({ baseUrl: 'https://bilos-mac.local:3939/', runnerUrl: 'https://host.docker.internal:3939/' });
  });

  it('lan: this Mac\'s own client verifies the local CA over loopback (the self-trust gap)', async () => {
    const { plan } = await exposureResolve({ mode: 'lan', lanAddress: '192.168.1.20' }, deps(fakeExec({}).exec));
    const server = createServer({ cert: await readFile(plan!.tls!.certPath), key: await readFile(plan!.tls!.keyPath) }, (_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end('{"hello":"forge"}');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    try {
      const fetch = lanTlsClientFetch(plan!.tls!.caPem, 'bilos-mac.local', port);
      const res = await fetch('https://bilos-mac.local/api/v1/x', { method: 'GET', headers: {}, signal: AbortSignal.timeout(5000) });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ hello: 'forge' });
      // Without the CA, verification fails: nothing here skips it.
      await expect(lanTlsClientFetch('', 'bilos-mac.local', port)('https://x/', { method: 'GET', headers: {}, signal: AbortSignal.timeout(5000) })).rejects.toThrow();
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe('lanTlsHealthFetch', () => {
  it('reaches a loopback TLS server presenting the .local certificate, trusting only the local CA', async () => {
    const m = await lanTlsEnsure({ dir: join(dir, 'tls'), hostName: 'bilos-mac.local', addresses: ['192.168.1.20'] });
    const server = createServer({ cert: await readFile(m.certPath), key: await readFile(m.keyPath) }, (_req, res) => {
      res.statusCode = 200;
      res.end('ok');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    try {
      const fetch = lanTlsHealthFetch(m.caPem, 'bilos-mac.local', port);
      expect(await fetch('https://bilos-mac.local/api/healthz', { signal: AbortSignal.timeout(5000) })).toEqual({ status: 200 });
      const wrongCa = await lanTlsEnsure({ dir: join(dir, 'other'), hostName: 'bilos-mac.local', addresses: [] });
      await expect(lanTlsHealthFetch(wrongCa.caPem, 'bilos-mac.local', port)('https://x/api/healthz', { signal: AbortSignal.timeout(5000) })).rejects.toThrow();
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
