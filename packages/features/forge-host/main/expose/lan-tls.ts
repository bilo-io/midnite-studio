import { X509Certificate, createPrivateKey, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ensurePrivateDir } from '@midnite/studio-runtime';

/**
 * TLS for the LAN fallback (Phase 119 Theme K.3): a certificate authority generated on this Mac, and one
 * server certificate it signs for the host's `.local` name and the bound address. The forge serves HTTPS with
 * that certificate, so nothing crosses the network in plain HTTP; another machine trusts the CA once.
 *
 * Node can parse X.509 but not issue it, so the two certificates are DER-encoded here (a small, fixed shape:
 * ECDSA P-256, SHA-256) and signed with `node:crypto`. No dependency, no `openssl` process.
 */

// ---- DER ------------------------------------------------------------------------------------------------

const der = (tag: number, body: Buffer): Buffer => {
  const n = body.length;
  const len = n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 0xff]);
  return Buffer.concat([Buffer.from([tag]), len, body]);
};
const seq = (...parts: Buffer[]): Buffer => der(0x30, Buffer.concat(parts));
const set = (...parts: Buffer[]): Buffer => der(0x31, Buffer.concat(parts));
const oid = (dotted: string): Buffer => {
  const [a = 0, b = 0, ...rest] = dotted.split('.').map(Number);
  const bytes: number[] = [a * 40 + b];
  for (const n of rest) {
    const chunk = [n & 0x7f];
    for (let v = n >>> 7; v > 0; v >>>= 7) chunk.unshift((v & 0x7f) | 0x80);
    bytes.push(...chunk);
  }
  return der(0x06, Buffer.from(bytes));
};
const integer = (bytes: Buffer): Buffer => {
  let b = bytes;
  while (b.length > 1 && b[0] === 0 && (b[1] ?? 0) < 0x80) b = b.subarray(1);
  return der(0x02, (b[0] ?? 0) & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
};
const utf8 = (s: string): Buffer => der(0x0c, Buffer.from(s, 'utf8'));
const bool = (v: boolean): Buffer => der(0x01, Buffer.from([v ? 0xff : 0x00]));
const octets = (b: Buffer): Buffer => der(0x04, b);
const bitString = (b: Buffer, unused = 0): Buffer => der(0x03, Buffer.concat([Buffer.from([unused]), b]));
const utcTime = (d: Date): Buffer => {
  const p = (n: number): string => String(n).padStart(2, '0');
  return der(0x17, Buffer.from(`${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`, 'ascii'));
};

const ECDSA_SHA256 = '1.2.840.10045.4.3.2';
const name = (commonName: string): Buffer => seq(set(seq(oid('2.5.4.3'), utf8(commonName))));
const extension = (id: string, critical: boolean, value: Buffer): Buffer => seq(oid(id), ...(critical ? [bool(true)] : []), octets(value));

const ipBytes = (address: string): Buffer => Buffer.from(address.split('.').map(Number));

type CertInput = {
  subject: string;
  issuer: string;
  publicKey: KeyObject;
  signingKey: KeyObject;
  notBefore: Date;
  notAfter: Date;
  ca: boolean;
  dnsNames?: readonly string[];
  addresses?: readonly string[];
};

function issueCertificate(input: CertInput): string {
  const extensions: Buffer[] = [
    extension('2.5.29.19', true, seq(...(input.ca ? [bool(true)] : []))),
    // keyCertSign + cRLSign (a CA) / digitalSignature (a server leaf).
    extension('2.5.29.15', true, input.ca ? bitString(Buffer.from([0x06]), 1) : bitString(Buffer.from([0x80]), 7)),
  ];
  if (!input.ca) {
    extensions.push(extension('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))));
    const names = [
      ...(input.dnsNames ?? []).map((d) => der(0x82, Buffer.from(d, 'ascii'))),
      ...(input.addresses ?? []).map((a) => der(0x87, ipBytes(a))),
    ];
    extensions.push(extension('2.5.29.17', false, seq(...names)));
  }
  const serial = randomBytes(16);
  serial[0] = (serial[0] ?? 1) & 0x7f || 1;
  const sigAlg = seq(oid(ECDSA_SHA256));
  const tbs = seq(
    der(0xa0, integer(Buffer.from([2]))),
    integer(serial),
    sigAlg,
    name(input.issuer),
    seq(utcTime(input.notBefore), utcTime(input.notAfter)),
    name(input.subject),
    Buffer.from(input.publicKey.export({ type: 'spki', format: 'der' })),
    der(0xa3, seq(...extensions)),
  );
  const signature = sign('sha256', tbs, { key: input.signingKey, dsaEncoding: 'der' });
  const certificate = seq(tbs, sigAlg, bitString(signature));
  const b64 = certificate.toString('base64').match(/.{1,64}/g)?.join('\n') ?? '';
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
}

// ---- names ------------------------------------------------------------------------------------------------

/** `Bilos-MacBook-Pro` / `bilos-macbook-pro.local` → `bilos-macbook-pro.local` (a hostname's first label, DNS-safe). */
export function lanTlsHostName(hostname: string): string {
  const label = hostname.split('.')[0]?.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') ?? '';
  return `${label || 'midnite-git'}.local`;
}

// ---- the CA and the leaf ----------------------------------------------------------------------------------

const DAY_MS = 86_400_000;
export const LAN_TLS_CA_DAYS = 3650;
/** Under Apple's 825-day ceiling for a certificate a user trusts, with room to spare. */
export const LAN_TLS_LEAF_DAYS = 365;
/** A leaf this close to expiry is re-issued on the next start. */
export const LAN_TLS_RENEW_WITHIN_DAYS = 30;

export type LanTlsMaterial = {
  dir: string;
  caCertPath: string;
  certPath: string;
  keyPath: string;
  caPem: string;
  /** SHA-256 of the CA, `AB:CD:…` — what a person compares on the other machine before trusting it. */
  caFingerprint: string;
  hostName: string;
  addresses: readonly string[];
  /** The server certificate was (re-)issued by this call. */
  issued: boolean;
};

export type LanTlsOptions = {
  /** Holds `ca.pem`, `ca.key`, `server.pem`, `server.key` (created 0700). */
  dir: string;
  hostName: string;
  /** The interface address(es) the certificate covers, besides the `.local` name. */
  addresses: readonly string[];
  /** Further DNS names the certificate covers (`host.docker.internal`, so the local runner container can verify it). */
  extraNames?: readonly string[];
  now?: () => Date;
};

const pemKey = (key: KeyObject): string => key.export({ type: 'pkcs8', format: 'pem' }).toString();

async function readIfPresent(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function writeKeyFile(file: string, content: string, mode: number): Promise<void> {
  await writeFile(file, content, { mode });
  await chmod(file, mode);
}

/**
 * The CA is created once and kept (the other machines trust *it*, so it must not change when the address does);
 * the server certificate is re-issued whenever its names change or it is near expiry. The server key is group-
 * and world-readable inside the 0700 directory because the forge's container user is not this Mac's user; the
 * CA's key never leaves 0600 and is never mounted anywhere.
 */
export async function lanTlsEnsure(options: LanTlsOptions): Promise<LanTlsMaterial> {
  const now = options.now ?? (() => new Date());
  const { dir } = options;
  await ensurePrivateDir(dir);
  const caCertPath = join(dir, 'ca.pem');
  const caKeyPath = join(dir, 'ca.key');
  const certPath = join(dir, 'server.pem');
  const keyPath = join(dir, 'server.key');

  let caPem = await readIfPresent(caCertPath);
  let caKeyPem = await readIfPresent(caKeyPath);
  if (!caPem || !caKeyPem) {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    caKeyPem = pemKey(privateKey);
    caPem = issueCertificate({
      subject: 'Midnite Git local CA',
      issuer: 'Midnite Git local CA',
      publicKey,
      signingKey: privateKey,
      notBefore: new Date(now().getTime() - DAY_MS),
      notAfter: new Date(now().getTime() + LAN_TLS_CA_DAYS * DAY_MS),
      ca: true,
    });
    await writeKeyFile(caKeyPath, caKeyPem, 0o600);
    await writeKeyFile(caCertPath, caPem, 0o644);
  }
  const ca = new X509Certificate(caPem);
  const caKey = createPrivateKey(caKeyPem);

  let leaf = await readIfPresent(certPath);
  let reusable = false;
  if (leaf && (await readIfPresent(keyPath))) {
    try {
      const existing = new X509Certificate(leaf);
      const renewAt = now().getTime() + LAN_TLS_RENEW_WITHIN_DAYS * DAY_MS;
      const sameNames =
        [options.hostName, ...(options.extraNames ?? [])].every((n) => existing.checkHost(n) !== undefined) &&
        options.addresses.every((a) => existing.checkIP(a) !== undefined);
      reusable = sameNames && existing.verify(ca.publicKey) && new Date(existing.validTo).getTime() > renewAt;
    } catch {
      reusable = false;
    }
  }
  let issued = false;
  if (!reusable) {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    leaf = issueCertificate({
      subject: options.hostName,
      issuer: 'Midnite Git local CA',
      publicKey,
      signingKey: caKey,
      notBefore: new Date(now().getTime() - DAY_MS),
      notAfter: new Date(now().getTime() + LAN_TLS_LEAF_DAYS * DAY_MS),
      ca: false,
      dnsNames: [options.hostName, ...(options.extraNames ?? [])],
      addresses: options.addresses,
    });
    await writeKeyFile(keyPath, pemKey(privateKey), 0o644);
    await writeKeyFile(certPath, leaf, 0o644);
    issued = true;
  }
  return {
    dir,
    caCertPath,
    certPath,
    keyPath,
    caPem,
    caFingerprint: ca.fingerprint256,
    hostName: options.hostName,
    addresses: options.addresses,
    issued,
  };
}

/** How to trust the CA on another machine — shown on the dashboard beside the CA's fingerprint. */
export function lanTlsTrustSteps(material: Pick<LanTlsMaterial, 'caCertPath' | 'caFingerprint'>): readonly string[] {
  return [
    `Copy ${material.caCertPath} to the other machine (AirDrop, or scp).`,
    `Check its SHA-256 fingerprint reads ${material.caFingerprint}.`,
    'macOS: double-click it, add it to the login keychain, then set Trust ▸ When using this certificate ▸ Always Trust.',
    'Or in a terminal: sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ca.pem',
    'Linux: copy it to /usr/local/share/ca-certificates/midnite-git.crt and run sudo update-ca-certificates.',
    'git on that machine then trusts the forge with no http.sslVerify change.',
  ];
}
