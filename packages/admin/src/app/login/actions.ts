'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { getAdminEnv } from '../../env';
import { serverApi } from '../../lib/session';
import { SESSION_COOKIE, sealSession } from '../../lib/session-cookie';
import { performSignIn, type SignInState } from './sign-in';

/** The login form's server action: `{ error }` back to the form, or a redirect home. */
export async function signInAction(_previous: SignInState, form: FormData): Promise<SignInState> {
  const jar = await cookies();
  const state = await performSignIn(form, {
    signIn: serverApi().signIn,
    sessionSecret: getAdminEnv().ADMIN_SESSION_SECRET,
    setCookie: (name, value, options) => jar.set(name, value, options),
  });
  if (state.error) return { error: state.error };
  redirect('/');
}

/** Dev-only mock login so the admin UI can be inspected locally without a Neon database. */
export async function mockSignInAction(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test login is disabled in production.');
  }
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
  const sealed = await sealSession(
    {
      token: 'dev-mock-token',
      expiresAt: expiresAt.toISOString(),
      admin: { userId: 'dev-local-admin', email: 'admin@local.dev', name: 'Dev Admin' },
    },
    getAdminEnv().ADMIN_SESSION_SECRET,
  );
  const jar = await cookies();
  jar.set(SESSION_COOKIE, sealed, {
    httpOnly: true,
    secure: false,
    sameSite: 'strict',
    path: '/',
    expires: expiresAt,
  });
  redirect('/');
}
