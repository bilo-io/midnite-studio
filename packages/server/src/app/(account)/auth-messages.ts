// What the hosted sign-in and sign-up pages say when Better Auth refuses.
// Pure, so the copy for each refusal is a unit test.

export type AuthMode = 'login' | 'signup';

export function authErrorMessage(mode: AuthMode, status: number, code?: string | null): string {
  if (status === 429) return 'Too many attempts. Wait a minute, then try again.';
  if (code?.startsWith('USER_ALREADY_EXISTS') || (mode === 'signup' && status === 422)) {
    return 'An account with that email already exists. Sign in instead.';
  }
  if (code === 'PASSWORD_TOO_SHORT') return 'Use a password of at least 10 characters.';
  if (code === 'INVALID_EMAIL_OR_PASSWORD' || (mode === 'login' && status === 401)) return 'Wrong email or password.';
  if (code === 'INVALID_EMAIL') return 'Enter a valid email address.';
  return 'Something went wrong. Try again.';
}

/** A desktop request id as `/desktop/authorize` mints it; anything else is dropped, never echoed into a URL. */
export function desktopRequestId(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

/**
 * Where a successful sign-in goes: back to the desktop app (through its consent
 * page), or home. Theme D's `/account` page replaces `/` once it exists.
 */
export function afterSignIn(desktop: string | null): string {
  return desktop ? `/desktop/complete?request=${desktop}` : '/';
}
