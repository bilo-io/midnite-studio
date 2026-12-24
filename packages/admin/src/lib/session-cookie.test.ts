import { describe, expect, it } from 'vitest';

import { cookieOptions, sealSession, unsealSession, type AdminSession } from './session-cookie';

const SECRET = 'k'.repeat(40);
const session: AdminSession = {
  token: 'raw-admin-token-123',
  expiresAt: '2026-12-13T00:00:00.000Z',
  admin: { userId: 'admin-1', email: 'root@example.test', name: null },
};
const NOW = new Date('2026-12-12T12:00:00Z');

describe('session cookie', () => {
  it('round-trips, and the sealed value does not contain the token', async () => {
    const sealed = await sealSession(session, SECRET);
    expect(sealed).not.toContain('raw-admin-token');
    expect(Buffer.from(sealed.split('.')[2]!, 'base64url').toString('utf8')).not.toContain('raw-admin-token');
    expect(await unsealSession(sealed, SECRET, NOW)).toEqual(session);
  });

  it('refuses a tampered value, another key, junk and an expired session', async () => {
    const sealed = await sealSession(session, SECRET);
    // Swap the second-to-last character for a different one. Choosing by the character being
    // replaced (not the last one) guarantees the value really changes.
    const target = sealed.at(-2);
    const flipped = sealed.slice(0, -2) + (target === 'A' ? 'B' : 'A') + sealed.slice(-1);
    expect(flipped).not.toBe(sealed);
    expect(await unsealSession(flipped, SECRET, NOW)).toBeNull();
    expect(await unsealSession(sealed, 'x'.repeat(40), NOW)).toBeNull();
    expect(await unsealSession('v1.junk', SECRET, NOW)).toBeNull();
    expect(await unsealSession(undefined, SECRET, NOW)).toBeNull();
    expect(await unsealSession(sealed, SECRET, new Date('2026-12-13T00:00:01Z'))).toBeNull();
  });

  it('is httpOnly, secure and sameSite=strict', () => {
    expect(cookieOptions(NOW)).toMatchObject({ httpOnly: true, secure: true, sameSite: 'strict', expires: NOW });
  });
});
