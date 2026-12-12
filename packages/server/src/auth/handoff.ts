import type { AccountSummary } from '@midnite/studio-shared/account';
import { z } from 'zod';

import { fail, ok, route } from '../lib/respond';
import { DESKTOP_CODE_TTL_MS, type IssuedSession } from './desktop';
import type { DesktopAuthStore } from './desktop-store';
import { CODE_CHALLENGE, OPAQUE_ID, randomOpaqueId, sha256Hex, verifierMatches } from './pkce';
import type { ResolveSession } from './session';

// Launcher → Studio handoff (Phase 156 Theme D): a signed-in launcher signs Studio
// in without a second browser trip.
//
//   launcher ─▶ POST /api/v1/auth/desktop/handoff { code_challenge }   (bearer)
//               mints a one-time code for Studio (60 s) ─▶ { code }
//   launcher writes the verifier to a 0600 file in the user's temp dir, then
//   opens midnite-studio://account?handoff=<code>
//   Studio   ─▶ POST /api/v1/auth/desktop/handoff/redeem { code, code_verifier, client: 'studio' }
//               deletes the code, checks the verifier ─▶ { token, expiresAt, account }
//
// The verifier never travels in the link, so a web page that mints a code on its
// own account and serves the link cannot sign a victim's Studio in to it: it
// cannot put the matching verifier on the victim's disk (login CSRF).
//
// The code rides in `desktop_auth_codes` beside the PKCE codes — no new table —
// its code_challenge stored as `handoff:<S256 challenge>`. No S256 challenge
// contains ':', so a handoff code is refused by the PKCE token route, and a PKCE
// code is refused here (it lacks the prefix): neither flow can spend the other's.
//
// Any app-audience session may mint (sessions do not record which app holds them);
// the code is only ever redeemable by Studio.

export const HANDOFF_PREFIX = 'handoff:';

const noStore = { 'cache-control': 'no-store' };
const INVALID_CODE = 'Invalid or expired code';

export interface HandoffDeps {
  store: DesktopAuthStore;
  resolveSession: ResolveSession;
  now?: () => Date;
}

export const HandoffRequestSchema = z.object({ code_challenge: z.string().regex(CODE_CHALLENGE) });

/** `POST /api/v1/auth/desktop/handoff` — the bearer's user, as a one-time code Studio can redeem with the verifier. */
export function makeHandoffHandler({ store, resolveSession, now = () => new Date() }: HandoffDeps) {
  return route(async (request) => {
    const signedIn = await resolveSession(request);
    if (!signedIn) return fail('unauthorized', 'Not signed in');
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fail('invalid', 'Expected a JSON body');
    }
    const parsed = HandoffRequestSchema.safeParse(body);
    if (!parsed.success) return fail('invalid', 'Expected { code_challenge }');
    const at = now();
    await store.prune(at);
    const code = randomOpaqueId();
    await store.createCode({
      codeHash: sha256Hex(code),
      userId: signedIn.userId,
      client: 'studio',
      codeChallenge: `${HANDOFF_PREFIX}${parsed.data.code_challenge}`,
      expiresAt: new Date(at.getTime() + DESKTOP_CODE_TTL_MS),
    });
    return ok({ code }, { headers: noStore });
  });
}

export const HandoffRedeemRequestSchema = z.object({
  code: z.string().regex(OPAQUE_ID),
  code_verifier: z.string().min(1).max(256),
  client: z.literal('studio'),
});

export interface HandoffRedeemDeps {
  store: DesktopAuthStore;
  createSession: (userId: string) => Promise<IssuedSession>;
  loadSummary: (userId: string) => Promise<AccountSummary | null>;
  now?: () => Date;
}

/** `POST /api/v1/auth/desktop/handoff/redeem` — the code and its verifier, once, for a fresh Studio session. */
export function makeHandoffRedeemHandler({ store, createSession, loadSummary, now = () => new Date() }: HandoffRedeemDeps) {
  return route(async (request) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fail('invalid', 'Expected a JSON body');
    }
    const parsed = HandoffRedeemRequestSchema.safeParse(body);
    if (!parsed.success) return fail('invalid', "Expected { code, code_verifier, client: 'studio' }");

    // Taken (deleted) before any check: a code dies on first use, whatever the outcome.
    const code = await store.takeCode(sha256Hex(parsed.data.code));
    if (!code || code.expiresAt <= now()) return fail('invalid', INVALID_CODE);
    if (!code.codeChallenge.startsWith(HANDOFF_PREFIX) || code.client !== 'studio') return fail('invalid', INVALID_CODE);
    if (!verifierMatches(parsed.data.code_verifier, code.codeChallenge.slice(HANDOFF_PREFIX.length))) {
      return fail('invalid', INVALID_CODE);
    }

    const account = await loadSummary(code.userId);
    if (!account) return fail('not-found', 'Account not found');
    const issued = await createSession(code.userId);
    return ok({ token: issued.token, expiresAt: issued.expiresAt.toISOString(), account }, { headers: noStore });
  });
}
