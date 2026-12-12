import { createHash, randomBytes } from 'node:crypto';

import { INVITE_TTL_MS } from '@midnite/studio-shared/tenants';

// An invite token: 32 random bytes, base64url, handed to the inviter inside the
// link and never stored — `invites.token_hash` holds its hex sha-256, so a leaked
// row cannot be replayed. Email sending is deferred (#1932): the inviter copies
// the link.

export { INVITE_TTL_MS };

export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function createInviteToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashInviteToken(token) };
}

/** `<origin>/invite/<token>` — the server page that accepts it once signed in. */
export function inviteLink(origin: string, token: string): string {
  return new URL(`/invite/${encodeURIComponent(token)}`, origin).toString();
}

export function inviteExpiry(now: Date): Date {
  return new Date(now.getTime() + INVITE_TTL_MS);
}
