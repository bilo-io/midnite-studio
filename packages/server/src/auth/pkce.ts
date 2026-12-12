import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// The checks the desktop sign-in flow (RFC 8252 loopback + RFC 7636 PKCE S256)
// rests on. Pure, so every rejection is a unit test.

/** The only redirect a desktop app may ask for: `http://127.0.0.1:<port>/callback`, nothing else. */
const LOOPBACK_REDIRECT = /^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})\/callback$/;

/**
 * `uri` when it is exactly `http://127.0.0.1:<port>/callback` with a port in
 * 1024–65535, else null. A string match, not a URL parse, so `localhost`,
 * `https`, `[::1]`, a userinfo part, a query, a fragment, a trailing slash or a
 * leading-zero port all fail rather than being normalised into a pass.
 */
export function validLoopbackRedirect(uri: string | null | undefined): string | null {
  if (!uri) return null;
  const match = LOOPBACK_REDIRECT.exec(uri);
  if (!match) return null;
  const port = Number(match[1]);
  return port >= 1024 && port <= 65535 ? uri : null;
}

/** A base64url S256 challenge: sha-256 is 32 bytes, so exactly 43 characters. */
export const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
/** RFC 7636 §4.1: 43–128 unreserved characters. */
export const CODE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
/** The app's `state`: opaque, URL-safe, long enough to be unguessable. */
export const STATE = /^[A-Za-z0-9._~-]{16,512}$/;
/** A desktop request id or one-time code: 32 random bytes, base64url. */
export const OPAQUE_ID = /^[A-Za-z0-9_-]{43}$/;

export const base64url = (bytes: Buffer) => bytes.toString('base64url');

/** 32 random bytes, base64url (43 characters). */
export const randomOpaqueId = () => base64url(randomBytes(32));

/** `BASE64URL(SHA256(ASCII(verifier)))`. */
export const s256 = (verifier: string) => base64url(createHash('sha256').update(verifier, 'ascii').digest());

/** Hex sha-256: how a one-time code is stored. */
export const sha256Hex = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

/** Constant-time string equality (length is not secret here: both sides are fixed-length encodings). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Whether `verifier` is the one `challenge` was made from. */
export function verifierMatches(verifier: string, challenge: string): boolean {
  return CODE_VERIFIER.test(verifier) && safeEqual(s256(verifier), challenge);
}
