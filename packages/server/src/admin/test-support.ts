import type { SessionUser } from '../auth/session';

export const ADMIN_TOKEN = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6';

// Fixtures for the admin tests (never imported by a route).

export const SECRET = 'a'.repeat(48);

export function sessionUser(over: Partial<SessionUser> = {}): SessionUser {
  return {
    userId: 'admin-1',
    email: 'root@example.test',
    name: 'Root',
    isPlatformAdmin: true,
    defaultTenantId: null,
    audience: 'admin',
    sessionToken: 'tok',
    expiresAt: new Date('2027-01-01T00:00:00Z'),
    sessionCreatedAt: new Date('2026-12-12T00:00:00Z'),
    ...over,
  };
}

export function adminHeaders(over: Record<string, string | undefined> = {}): Headers {
  const h = new Headers();
  const all: Record<string, string | undefined> = {
    authorization: `Admin-App ${SECRET}`,
    'x-midnite-client': 'admin',
    'x-midnite-admin-session': ADMIN_TOKEN,
    ...over,
  };
  for (const [k, v] of Object.entries(all)) if (v !== undefined) h.set(k, v);
  return h;
}

