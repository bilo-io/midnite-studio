'use client';

import { useActionState } from 'react';

import { mockSignInAction, signInAction } from './actions';
import type { SignInState } from './sign-in';

export function LoginForm({ allowMockLogin = false }: { allowMockLogin?: boolean }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signInAction, { error: null });
  return (
    <div className="stack">
      <form action={action} className="stack">
        <label>
          Email
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {state.error ? (
          <p role="alert" className="error">
            {state.error}
          </p>
        ) : null}
        <button type="submit" className="primary" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      {allowMockLogin ? (
        <>
          <div className="login-divider">or</div>
          <form action={mockSignInAction}>
            <button type="submit" className="secondary" style={{ width: '100%' }}>
              Test login (dev only)
            </button>
          </form>
        </>
      ) : null}
    </div>
  );
}
