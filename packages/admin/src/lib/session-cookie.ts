import { AdminIdentitySchema, type AdminIdentity } from '@midnite/studio-shared/admin';
import { z } from 'zod';

// The admin session cookie: the server's `admin`-audience token, sealed with
// AES-256-GCM (Web Crypto; the key is SHA-256 of ADMIN_SESSION_SECRET) so the
// browser holds only ciphertext it can neither read nor forge. Set httpOnly,
// secure, sameSite=strict, and expiring with the session (12 hours) — see
// `COOKIE_OPTIONS`. Chosen over `iron-session` to add no dependency.

export const SESSION_COOKIE = 'midnite_admin_session';

export const SealedSessionSchema = z.object({
  token: z.string().min(1),
  expiresAt: z.iso.datetime({ offset: true }),
  admin: AdminIdentitySchema,
});
export type AdminSession = z.infer<typeof SealedSessionSchema>;

export function cookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'strict' as const,
    path: '/',
    expires: expiresAt,
  };
}

const encoder = new TextEncoder();

async function keyFor(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

const toB64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const fromB64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));

/** `v1.<iv>.<ciphertext+tag>`, all base64url. */
export async function sealSession(session: AdminSession, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = encoder.encode(JSON.stringify(session));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(secret), plain));
  return `v1.${toB64(iv)}.${toB64(sealed)}`;
}

/** The session, or null for anything tampered, foreign, malformed or expired. */
export async function unsealSession(value: string | undefined, secret: string, now = new Date()): Promise<AdminSession | null> {
  if (!value) return null;
  const [version, iv, data] = value.split('.');
  if (version !== 'v1' || !iv || !data) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, await keyFor(secret), fromB64(data));
    const parsed = SealedSessionSchema.safeParse(JSON.parse(new TextDecoder().decode(plain)));
    if (!parsed.success) return null;
    if (new Date(parsed.data.expiresAt).getTime() <= now.getTime()) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export type { AdminIdentity };
