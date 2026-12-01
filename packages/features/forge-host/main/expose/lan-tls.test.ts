import { X509Certificate } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { lanTlsEnsure, lanTlsHostName, lanTlsTrustSteps } from './lan-tls';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'lan-tls-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const opts = (extra: object = {}) => ({ dir: join(dir, 'tls'), hostName: 'bilos-mac.local', addresses: ['192.168.1.20'], ...extra });

describe('lanTlsHostName', () => {
  it('takes the first label, DNS-safe, under .local', () => {
    expect(lanTlsHostName('Bilos-MacBook-Pro.local')).toBe('bilos-macbook-pro.local');
    expect(lanTlsHostName("Bilo's Mac")).toBe('bilo-s-mac.local');
    expect(lanTlsHostName('')).toBe('midnite-git.local');
  });
});

describe('lanTlsEnsure', () => {
  it('issues a CA and a server certificate the CA verifies, for the .local name and the address', async () => {
    const m = await lanTlsEnsure(opts());
    const ca = new X509Certificate(m.caPem);
    const leaf = new X509Certificate(await readFile(m.certPath, 'utf8'));
    expect(ca.ca).toBe(true);
    expect(ca.subject).toContain('Midnite Git local CA');
    expect(leaf.ca).toBe(false);
    expect(leaf.issuer).toContain('Midnite Git local CA');
    expect(leaf.verify(ca.publicKey)).toBe(true);
    expect(leaf.checkHost('bilos-mac.local')).toBe('bilos-mac.local');
    expect(leaf.checkHost('evil.example')).toBeUndefined();
    expect(leaf.checkIP('192.168.1.20')).toBe('192.168.1.20');
    expect(leaf.checkIP('192.168.1.21')).toBeUndefined();
    expect(leaf.keyUsage).toContain('1.3.6.1.5.5.7.3.1');
    expect(m.issued).toBe(true);
    expect(m.caFingerprint).toBe(ca.fingerprint256);
  });

  it('keeps the CA and the server certificate on a second call with the same names', async () => {
    const first = await lanTlsEnsure(opts());
    const second = await lanTlsEnsure(opts());
    expect(second.caPem).toBe(first.caPem);
    expect(second.issued).toBe(false);
    expect(await readFile(second.certPath, 'utf8')).toBe(await readFile(first.certPath, 'utf8'));
  });

  it('re-issues the server certificate under the same CA when the address changes', async () => {
    const first = await lanTlsEnsure(opts());
    const second = await lanTlsEnsure(opts({ addresses: ['10.0.0.7'] }));
    expect(second.caPem).toBe(first.caPem);
    expect(second.issued).toBe(true);
    const leaf = new X509Certificate(await readFile(second.certPath, 'utf8'));
    expect(leaf.checkIP('10.0.0.7')).toBe('10.0.0.7');
    expect(leaf.verify(new X509Certificate(second.caPem).publicKey)).toBe(true);
  });

  it('re-issues a server certificate that is near expiry', async () => {
    await lanTlsEnsure(opts());
    const later = await lanTlsEnsure(opts({ now: () => new Date(Date.now() + 340 * 86_400_000) }));
    expect(later.issued).toBe(true);
  });

  it('keeps the CA key private and never mounts it beside the server files', async () => {
    const m = await lanTlsEnsure(opts());
    expect((await stat(join(m.dir, 'ca.key'))).mode & 0o777).toBe(0o600);
    expect((await stat(m.dir)).mode & 0o777).toBe(0o700);
  });
});

describe('lanTlsTrustSteps', () => {
  it('names the CA file and its fingerprint', () => {
    const steps = lanTlsTrustSteps({ caCertPath: '/x/ca.pem', caFingerprint: 'AB:CD' }).join('\n');
    expect(steps).toContain('/x/ca.pem');
    expect(steps).toContain('AB:CD');
  });
});
