import { describe, expect, it } from 'vitest';

import { fakeExec, out } from '../container/fake-exec.test-helper';
import { parseTailnetStatus, tailnetDetect, tailnetServe, tailnetServeOff, tailnetUrl } from './tailnet';

const status = (state: string, dns = 'bilos-mac.tail1234.ts.net.') => JSON.stringify({ BackendState: state, Self: { DNSName: dns } });

describe('parseTailnetStatus', () => {
  it('reads a running node and strips the trailing dot', () => {
    expect(parseTailnetStatus(status('Running'))).toMatchObject({ running: true, dnsName: 'bilos-mac.tail1234.ts.net' });
  });
  it('refuses a malformed or hostile name', () => {
    expect(parseTailnetStatus(status('Running', 'a b;rm -rf.')).dnsName).toBeNull();
    expect(parseTailnetStatus('nope')).toMatchObject({ running: false, dnsName: null });
  });
});

const BUNDLE = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';

describe('tailnetDetect', () => {
  it('is not-installed when neither binary exists', async () => {
    expect(await tailnetDetect(fakeExec({}).exec)).toEqual({ state: 'not-installed' });
  });
  it('falls back to the app-bundle binary', async () => {
    const { exec } = fakeExec({ [`${BUNDLE} status --json`]: out(status('Running')) });
    expect(await tailnetDetect(exec)).toMatchObject({ state: 'ready', binary: BUNDLE, dnsName: 'bilos-mac.tail1234.ts.net' });
  });
  it('is logged-out when the backend is not running', async () => {
    const { exec } = fakeExec({ 'tailscale status --json': out(status('NeedsLogin'), 1) });
    expect(await tailnetDetect(exec)).toMatchObject({ state: 'logged-out' });
  });
  it('is logged-out with a hint when MagicDNS is off', async () => {
    const { exec } = fakeExec({ 'tailscale status --json': out(status('Running', '')) });
    expect(await tailnetDetect(exec)).toMatchObject({ state: 'logged-out', reason: expect.stringContaining('MagicDNS') });
  });
});

describe('serve', () => {
  it('publishes the loopback forge over HTTPS and takes it off again', async () => {
    const { exec, calls } = fakeExec({ 'tailscale serve': out('') });
    expect((await tailnetServe(exec, 'tailscale', { httpsPort: 3939, targetPort: 3939 })).ok).toBe(true);
    expect((await tailnetServeOff(exec, 'tailscale', 3939)).ok).toBe(true);
    expect(calls.map((c) => c.args)).toEqual([['serve', '--bg', '--https=3939', 'http://127.0.0.1:3939'], ['serve', '--https=3939', 'off']]);
  });
  it('reports a failure without the stdout', async () => {
    const { exec } = fakeExec({ 'tailscale serve': out('secret', 1, 'serve is not enabled') });
    const r = await tailnetServe(exec, 'tailscale', { httpsPort: 443, targetPort: 3939 });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain('secret');
  });
  it('refuses an invalid port before any call', async () => {
    const { exec, calls } = fakeExec({});
    expect((await tailnetServe(exec, 'tailscale', { httpsPort: 0, targetPort: 3939 })).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
  it('formats the URL', () => {
    expect(tailnetUrl('m.ts.net', 443)).toBe('https://m.ts.net/');
    expect(tailnetUrl('m.ts.net', 3939)).toBe('https://m.ts.net:3939/');
  });
});
