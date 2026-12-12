import { describe, expect, it } from 'vitest';

import { createInviteToken, hashInviteToken, INVITE_TTL_MS, inviteExpiry, inviteLink } from './invite-token';

describe('invite tokens', () => {
  it('stores only the sha-256 of a random token', () => {
    const { token, tokenHash } = createInviteToken();
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(token)).toBe(tokenHash);
    expect(createInviteToken().token).not.toBe(token);
  });

  it('links to <origin>/invite/<token> and lapses in seven days', () => {
    expect(inviteLink('https://account.example.test', 'abc')).toBe('https://account.example.test/invite/abc');
    expect(INVITE_TTL_MS).toBe(7 * 24 * 3600 * 1000);
    expect(inviteExpiry(new Date(0)).getTime()).toBe(INVITE_TTL_MS);
  });
});
