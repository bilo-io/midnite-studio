import type { AccountSummary } from '@midnite/studio-shared/account';
import { z } from 'zod';

import { fail, ok, route } from '../lib/respond';
import { DESKTOP_CODE_TTL_MS, type IssuedSession } from './desktop';
import type { DesktopAuthStore } from './desktop-store';
import { OPAQUE_ID, randomOpaqueId, sha256Hex } from './pkce';
import type { ResolveSession } from './session';

// Launcher → Studio handoff (Phase 156 Theme D): a signed-in launcher signs Studio
// in without a second browser trip.
//
//   launcher ─▶ POST /api/v1/auth/desktop/handoff            (bearer)
//               mints a one-time code for Studio (60 s) ─▶ { code }
//   launcher opens midnite-studio://account?handoff=<code>
//   Studio   ─▶ POST /api/v1/auth/desktop/handoff/redeem { code, client: 'studio' }
//               deletes the code ─▶ { token, expiresAt, account }   (a fresh `app` session)
//
// The code rides in `desktop_auth_codes` beside the PKCE codes — no new table —
// marked by a code_challenge that no S256 challenge can equal (S256 output is 43
// base64url characters and never contains ':'). So a handoff code is refused by
// the PKCE token route (no verifier hashes to the marker), and a PKCE code is
// refused here (its challenge is not the marker): neither flow can spend the other's.

export const HANDOFF_CHALLENGE = 'handoff:studio';

const noStore = { 'cache-control': 'no-store' };
const INVALID_CODE = 'Invalid or expired code';

export interface HandoffDeps {
  store: DesktopAuthStore;
  resolveSession: ResolveSession;
  now?: () => Date;
}

/** `POST /api/v1/auth/desktop/handoff` — the bearer's user, as a one-time code Studio can redeem. */
export function makeHandoffHandler({ store, resolveSession, now = () => new Date() }: HandoffDeps) {
  return route(async (request) => {
    const signedIn = await resolveSession(request);
    if (!signedIn) return fail('unauthorized', 'Not signed in');
    const at = now();
    await store.prune(at);
    const code = randomOpaqueId();
    await store.createCode({
      codeHash: sha256Hex(code),
      userId: signedIn.userId,
      client: 'studio',
      codeChallenge: HANDOFF_CHALLENGE,
      expiresAt: new Date(at.getTime() + DESKTOP_CODE_TTL_MS),
    });
    return ok({ code }, { headers: noStore });
  });
}

export const HandoffRedeemRequestSchema = z.object({
  code: z.string().regex(OPAQUE_ID),
  client: z.literal('studio'),
});

export interface HandoffRedeemDeps {
  store: DesktopAuthStore;
  createSession: (userId: string) => Promise<IssuedSession>;
  loadSummary: (userId: string) => Promise<AccountSummary | null>;
  now?: () => Date;
}

/** `POST /api/v1/auth/desktop/handoff/redeem` — the code, once, for a fresh Studio session. */
export function makeHandoffRedeemHandler({ store, createSession, loadSummary, now = () => new Date() }: HandoffRedeemDeps) {
  return route(async (request) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fail('invalid', 'Expected a JSON body');
    }
    const parsed = HandoffRedeemRequestSchema.safeParse(body);
    if (!parsed.success) return fail('invalid', "Expected { code, client: 'studio' }");

    // Taken (deleted) before any check: a code dies on first use, whatever the outcome.
    const code = await store.takeCode(sha256Hex(parsed.data.code));
    if (!code || code.expiresAt <= now()) return fail('invalid', INVALID_CODE);
    if (code.codeChallenge !== HANDOFF_CHALLENGE || code.client !== 'studio') return fail('invalid', INVALID_CODE);

    const account = await loadSummary(code.userId);
    if (!account) return fail('not-found', 'Account not found');
    const issued = await createSession(code.userId);
    return ok({ token: issued.token, expiresAt: issued.expiresAt.toISOString(), account }, { headers: noStore });
  });
}
