import type { ServerApi } from '../../lib/server-api';
import { cookieOptions, SESSION_COOKIE, sealSession } from '../../lib/session-cookie';

// The login action's work, free of Next so it is tested directly. It posts the
// credentials to the server from the admin app's server side, seals the token
// it gets back into the cookie, and answers the form with an error message or
// nothing — never the token, which no client component ever receives.

/** The only thing the login form is ever told. */
export interface SignInState {
  error: string | null;
}

export interface SignInDeps {
  signIn: ServerApi['signIn'];
  sessionSecret: string;
  setCookie: (name: string, value: string, options: ReturnType<typeof cookieOptions>) => void;
}

export async function performSignIn(form: FormData, deps: SignInDeps): Promise<SignInState> {
  const email = String(form.get('email') ?? '').trim();
  const password = String(form.get('password') ?? '');
  if (!email || !password) return { error: 'Enter your email and password.' };

  const result = await deps.signIn(email, password);
  if (!result.ok) {
    if (result.kind === 'rate-limited') return { error: result.message };
    if (result.kind === 'unauthorized') return { error: 'Wrong email or password, or not a platform admin.' };
    return { error: 'Sign-in is unavailable right now.' };
  }
  const expiresAt = new Date(result.data.expiresAt);
  const sealed = await sealSession(
    { token: result.data.token, expiresAt: result.data.expiresAt, admin: result.data.admin },
    deps.sessionSecret,
  );
  deps.setCookie(SESSION_COOKIE, sealed, cookieOptions(expiresAt));
  return { error: null };
}
