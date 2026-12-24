import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import {
  AccountSessionSchema,
  DesktopHandoffResponseSchema,
  DesktopTokenResponseSchema,
  type AccountOpFailure,
  type AccountSession,
  type AccountSignInResponse,
  type AccountSignOutResponse,
  type AccountSummary,
  type DesktopAuthClient,
} from '@midnite/studio-shared/account';

/**
 * Phase 156 Theme C — a desktop app's Midnyte Account session.
 *
 * Sign-in is RFC 8252 loopback + RFC 7636 PKCE through the system browser: a
 * one-shot `http` server on `127.0.0.1:0`, a 64-byte verifier with its S256
 * challenge and a 32-byte `state`, `/desktop/authorize` opened in the browser,
 * then the code from the callback exchanged at `/api/v1/auth/desktop/token`.
 * The session (`{ token, expiresAt, account }`) is kept by the injected store —
 * Studio's is the runtime vault's `midnite-account` namespace, key `session`.
 *
 * **Self-contained by design.** It imports node builtins and one `shared` file
 * and nothing else from the runtime, and the host injects everything with a side
 * effect (`openExternal`, `fetch`, the store), so the launcher — which is off the
 * graph and has no runtime vault or `guardedFetch` — bundles this one file by
 * path (`account-service.test.ts` pins the import list). No `electron` import.
 *
 * Nothing here throws to the caller: every outcome is a `GitOpResult`-style envelope.
 */

export const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
/** How long one request to the server may take. */
export const REQUEST_TIMEOUT_MS = 15_000;

/** Where the session JSON lives. Studio: the vault's `midnite-account` namespace, key `session`. */
export interface AccountSessionStore {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  clear(): Promise<void>;
}

export interface AccountServiceDeps {
  client: DesktopAuthClient;
  /** The server origin (`resolveServerOrigin(process.env.MIDNITE_SERVER_ORIGIN)`). */
  origin: string;
  /** Opens a URL in the system browser (Electron's `shell.openExternal`). */
  openExternal: (url: string) => Promise<void>;
  /** Studio binds `guardedFetch('account', …)`; the launcher its own fetch. */
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  store: AccountSessionStore;
  /** Called with the new account (or null) after every sign-in, sign-out and expiry. */
  onChanged?: (account: AccountSummary | null) => void;
  timeoutMs?: number;
  now?: () => Date;
}

export interface AccountService {
  signIn(): Promise<AccountSignInResponse>;
  /** The same flow, landing on `/signup`. */
  signUp(): Promise<AccountSignInResponse>;
  /** Best-effort server revoke, then the stored session is deleted. */
  signOut(): Promise<AccountSignOutResponse>;
  /** Abandons an in-flight browser sign-in (its `signIn`/`signUp` resolves `cancelled`); touches no session. */
  cancel(): void;
  /** The signed-in account, or null when there is none or it has expired. */
  current(): Promise<AccountSummary | null>;
  /** `{ Authorization: 'Bearer …' }` for a call to the server, or null when signed out. */
  authHeader(): Promise<{ Authorization: string } | null>;
  /**
   * Phase 156 Theme D, launcher side: a one-time code (60 s) that signs Studio in as this account
   * (`POST /api/v1/auth/desktop/handoff`), bound to a fresh PKCE verifier the caller hands Studio out of
   * band ({@link writeHandoffVerifier}) — never in the link. Fails when signed out.
   */
  createHandoff(): Promise<{ ok: true; value: { code: string; verifier: string } } | AccountOpFailure>;
  /**
   * Studio side: redeems a launcher's code and its verifier for this app's own session. Refused without
   * a request when a session is already held, so a stray link can never swap the signed-in account.
   */
  redeemHandoff(code: string, verifier: string): Promise<AccountSignInResponse>;
}

const failure = (message: string): AccountOpFailure => ({ ok: false, kind: 'error', message });

const base64url = (bytes: Buffer) => bytes.toString('base64url');

/** A fresh PKCE pair and state. Exported for the tests. */
export function createPkce(): { verifier: string; challenge: string; state: string } {
  const verifier = base64url(randomBytes(64));
  const challenge = base64url(createHash('sha256').update(verifier, 'ascii').digest());
  return { verifier, challenge, state: base64url(randomBytes(32)) };
}

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const PAGE = (title: string, body: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title>` +
  `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem">` +
  `<h1>${title}</h1><p>${body}</p></body></html>`;

type Callback = { code: string } | { error: string };

/**
 * A loopback server that settles on the first `GET /callback?code&state` whose
 * `state` matches. A callback with the wrong state is answered 400 and ignored —
 * it does not end the sign-in, or any page that found the port could cancel it
 * with one request. Anything else gets a 404.
 */
async function listenForCallback(expectedState: string): Promise<{ server: Server; port: number; result: Promise<Callback> }> {
  let settle!: (value: Callback) => void;
  const result = new Promise<Callback>((resolve) => {
    settle = resolve;
  });
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method !== 'GET' || url.pathname !== '/callback') {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    const state = url.searchParams.get('state') ?? '';
    const code = url.searchParams.get('code') ?? '';
    const ok = sameString(state, expectedState) && code.length > 0;
    res
      .writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      .end(
        ok
          ? PAGE('Signed in', 'You can close this tab and return to the app.')
          : PAGE('Sign-in failed', 'This sign-in did not match the one the app started. Close this tab and try again from the app.'),
      );
    if (ok) settle({ code });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  return { server, port: (server.address() as AddressInfo).port, result };
}

export function createAccountService(deps: AccountServiceDeps): AccountService {
  const now = deps.now ?? (() => new Date());
  const timeoutMs = deps.timeoutMs ?? SIGN_IN_TIMEOUT_MS;
  /** Cancels the in-flight sign-in, if any (a second click supersedes the first). */
  let cancelPending: (() => void) | null = null;

  async function readSession(): Promise<AccountSession | null> {
    let raw: string | null;
    try {
      raw = await deps.store.read();
    } catch {
      return null;
    }
    if (!raw) return null;
    let parsed: AccountSession;
    try {
      parsed = AccountSessionSchema.parse(JSON.parse(raw));
    } catch {
      await deps.store.clear().catch(() => {});
      return null;
    }
    if (new Date(parsed.expiresAt).getTime() <= now().getTime()) {
      await deps.store.clear().catch(() => {});
      deps.onChanged?.(null);
      return null;
    }
    return parsed;
  }

  /** POSTs `body` to `path` and reads a `{ token, expiresAt, account }` session out of the answer. */
  async function postForSession(path: string, body: unknown): Promise<AccountSession | AccountOpFailure> {
    let response: Response;
    try {
      response = await deps.fetch(`${deps.origin}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      return failure('Could not reach the Midnyte Account server');
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      return failure(`The server answered ${response.status}`);
    }
    const parsed = DesktopTokenResponseSchema.safeParse(json);
    if (!parsed.success) return failure('The server sent an unexpected answer');
    if (!parsed.data.ok) return failure(parsed.data.message);
    return parsed.data.data;
  }

  const exchange = (code: string, verifier: string) =>
    postForSession('/api/v1/auth/desktop/token', { code, code_verifier: verifier, client: deps.client });

  /** Stores a new session and announces it. */
  async function keep(session: AccountSession): Promise<AccountSignInResponse> {
    try {
      await deps.store.write(JSON.stringify(session));
    } catch {
      return failure('Could not save the session');
    }
    deps.onChanged?.(session.account);
    return { ok: true, value: session.account };
  }

  async function run(screen: 'login' | 'signup'): Promise<AccountSignInResponse> {
    cancelPending?.();
    const { verifier, challenge, state } = createPkce();
    let listening: Awaited<ReturnType<typeof listenForCallback>>;
    try {
      listening = await listenForCallback(state);
    } catch {
      return failure('Could not start the sign-in listener');
    }
    const { server, port, result } = listening;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel!: () => void;
    const outcome = new Promise<Callback>((resolve) => {
      timer = setTimeout(() => resolve({ error: 'timed out' }), timeoutMs);
      cancel = () => resolve({ error: 'cancelled' });
      void result.then(resolve);
    });
    cancelPending = cancel;
    try {
      const url = new URL('/desktop/authorize', deps.origin);
      url.searchParams.set('redirect_uri', `http://127.0.0.1:${port}/callback`);
      url.searchParams.set('state', state);
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('client', deps.client);
      if (screen === 'signup') url.searchParams.set('screen', 'signup');
      try {
        await deps.openExternal(url.toString());
      } catch {
        return failure('Could not open the browser');
      }
      const callback = await outcome;
      if ('error' in callback) return failure(callback.error);
      const session = await exchange(callback.code, verifier);
      if ('ok' in session) return session;
      return keep(session);
    } finally {
      clearTimeout(timer);
      // Only our own canceller: a newer run may already have replaced it.
      if (cancelPending === cancel) cancelPending = null;
      server.close();
      server.closeAllConnections?.();
    }
  }

  return {
    signIn: () => run('login'),
    signUp: () => run('signup'),
    cancel() {
      cancelPending?.();
    },
    async signOut() {
      cancelPending?.();
      const session = await readSession();
      if (session) {
        try {
          await deps.fetch(`${deps.origin}/api/v1/auth/desktop/revoke`, {
            method: 'POST',
            headers: { authorization: `Bearer ${session.token}` },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
        } catch {
          // Best effort: the session still ends here, and expires on the server in 30 days at most.
        }
      }
      try {
        await deps.store.clear();
      } catch {
        return failure('Could not delete the stored session');
      }
      deps.onChanged?.(null);
      return { ok: true };
    },
    async current() {
      return (await readSession())?.account ?? null;
    },
    async authHeader() {
      const session = await readSession();
      return session ? { Authorization: `Bearer ${session.token}` } : null;
    },
    async createHandoff() {
      const session = await readSession();
      if (!session) return failure('Not signed in');
      const { verifier, challenge } = createPkce();
      let response: Response;
      try {
        response = await deps.fetch(`${deps.origin}/api/v1/auth/desktop/handoff`, {
          method: 'POST',
          headers: { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ code_challenge: challenge }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch {
        return failure('Could not reach the Midnyte Account server');
      }
      let json: unknown;
      try {
        json = await response.json();
      } catch {
        return failure(`The server answered ${response.status}`);
      }
      const parsed = DesktopHandoffResponseSchema.safeParse(json);
      if (!parsed.success) return failure('The server sent an unexpected answer');
      if (!parsed.data.ok) return failure(parsed.data.message);
      return { ok: true, value: { code: parsed.data.data.code, verifier } };
    },
    async redeemHandoff(code, verifier) {
      if (await readSession()) return failure('Already signed in');
      const session = await postForSession('/api/v1/auth/desktop/handoff/redeem', {
        code,
        code_verifier: verifier,
        client: deps.client,
      });
      if ('ok' in session) return session;
      return keep(session);
    },
  };
}

/** The runtime vault key the session lives under, in the `midnite-account` namespace. */
export const ACCOUNT_VAULT_NAMESPACE = 'midnite-account';
export const ACCOUNT_VAULT_KEY = 'session';

// ── The handoff verifier's side channel (Phase 156 Theme D) ─────────────────

/**
 * Where a handoff verifier waits for Studio: one file per code in the user's temp directory (`$TMPDIR` on
 * macOS is per-user and 0700), named by the code's hash so the code itself is not on disk.
 */
export function handoffVerifierPath(dir: string, code: string): string {
  return join(dir, `midnyte-handoff-${createHash('sha256').update(code).digest('hex').slice(0, 32)}`);
}

/** Launcher side: leaves the verifier for Studio, readable by this user only. */
export async function writeHandoffVerifier(dir: string, code: string, verifier: string): Promise<void> {
  await writeFile(handoffVerifierPath(dir, code), verifier, { mode: 0o600 });
}

/** Studio side: reads and deletes the verifier left for `code`, or null when there is none. */
export async function takeHandoffVerifier(dir: string, code: string): Promise<string | null> {
  const path = handoffVerifierPath(dir, code);
  try {
    const verifier = (await readFile(path, 'utf8')).trim();
    return verifier || null;
  } catch {
    return null;
  } finally {
    await rm(path, { force: true }).catch(() => {});
  }
}
