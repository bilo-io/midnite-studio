'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { getAdminEnv } from '../../env';
import { serverApi } from '../../lib/session';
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
