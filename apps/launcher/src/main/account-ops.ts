import type { AccountService } from '@midnite/studio-runtime/account/account-service';
import { ApiResultSchema, EntitlementsSchema, type PlanId } from '@midnite/studio-shared/account';
import { studioAccountLink } from '@midnite/studio-shared/studio-link';

/**
 * The launcher's account extras (Phase 156 Theme D), over the account service and kept free of
 * `electron` so they test under bare vitest:
 *
 * - **plan** — the plan badge in the account menu, from `GET /api/v1/me/entitlements` (bearer). Any
 *   failure is `null` and the badge is simply not drawn: the menu never waits on billing.
 * - **manageUrl** — `${origin}/account`, opened in the browser by "Manage account".
 * - **studioHandoffLink** — the launcher → Studio handoff. A sign-in here marks a handoff due; the next
 *   Open that lands in Studio mints a code (`POST /api/v1/auth/desktop/handoff`) and gets
 *   `midnite-studio://account?handoff=<code>` to open after the app's own link. The code is minted at open
 *   time, not at sign-in, because it lives 60 s, and it is bound to a verifier that goes to Studio through
 *   a user-only temp file (`writeVerifier`), never the link — so a link alone signs nobody in. One handoff
 *   per sign-in: due is cleared whatever the outcome. If Studio already holds a session it refuses the
 *   code (harmless: single-use, 60 s).
 */
export interface LauncherAccountOps {
  signedIn(): void;
  signedOut(): void;
  plan(): Promise<PlanId | null>;
  manageUrl(): string;
  studioHandoffLink(): Promise<string | null>;
}

export interface LauncherAccountOpsDeps {
  service: Pick<AccountService, 'authHeader' | 'createHandoff'>;
  origin: string;
  /** Leaves the verifier for Studio (`writeHandoffVerifier(tmpdir(), …)`). */
  writeVerifier: (code: string, verifier: string) => Promise<void>;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  log?: (line: string) => void;
}

const PLAN_TIMEOUT_MS = 10_000;
const EntitlementsResponseSchema = ApiResultSchema(EntitlementsSchema);

export function createLauncherAccountOps({ service, origin, fetch, writeVerifier, log = () => {} }: LauncherAccountOpsDeps): LauncherAccountOps {
  let handoffDue = false;
  return {
    signedIn() {
      handoffDue = true;
    },
    signedOut() {
      handoffDue = false;
    },
    async plan() {
      const auth = await service.authHeader();
      if (!auth) return null;
      try {
        const response = await fetch(`${origin}/api/v1/me/entitlements`, {
          headers: auth,
          signal: AbortSignal.timeout(PLAN_TIMEOUT_MS),
        });
        const parsed = EntitlementsResponseSchema.safeParse(await response.json());
        if (!parsed.success || !parsed.data.ok || parsed.data.data.anonymous) return null;
        return parsed.data.data.planId;
      } catch {
        return null;
      }
    },
    manageUrl: () => `${origin}/account`,
    async studioHandoffLink() {
      if (!handoffDue) return null;
      handoffDue = false;
      const minted = await service.createHandoff();
      if (!minted.ok) {
        log(`[account] Studio handoff skipped: ${minted.message}`);
        return null;
      }
      try {
        await writeVerifier(minted.value.code, minted.value.verifier);
      } catch {
        log('[account] Studio handoff skipped: could not leave the verifier');
        return null;
      }
      return studioAccountLink(minted.value.code);
    },
  };
}
