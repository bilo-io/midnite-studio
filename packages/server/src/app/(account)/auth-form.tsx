'use client';

import { MidniteLogo } from '@bilo-io/ui';
import { useId, useState, type FormEvent } from 'react';

import { afterSignIn, authErrorMessage, type AuthMode } from './auth-messages';

type Provider = 'github' | 'google';

const PROVIDER_LABEL: Record<Provider, string> = { github: 'GitHub', google: 'Google' };

export interface AuthFormProps {
  mode: AuthMode;
  desktop: string | null;
  providers: Provider[];
}

async function readError(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { code?: unknown };
    return typeof body.code === 'string' ? body.code : null;
  } catch {
    return null;
  }
}

export function AuthForm({ mode, desktop, providers }: AuthFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), email: useId(), password: useId(), error: useId() };
  const next = afterSignIn(desktop);
  const other = mode === 'login' ? 'signup' : 'login';
  const otherHref = `/${other}${desktop ? `?desktop=${desktop}` : ''}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(mode === 'login' ? '/api/auth/sign-in/email' : '/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          email: form.get('email'),
          password: form.get('password'),
          ...(mode === 'signup' ? { name: form.get('name') ?? '' } : {}),
        }),
      });
      if (!response.ok) {
        setError(authErrorMessage(mode, response.status, await readError(response)));
        return;
      }
      window.location.assign(next);
    } catch {
      setError(authErrorMessage(mode, 0));
    } finally {
      setBusy(false);
    }
  }

  async function social(provider: Provider) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ provider, callbackURL: next }),
      });
      const body = (await response.json().catch(() => ({}))) as { url?: unknown; code?: unknown };
      if (!response.ok || typeof body.url !== 'string') {
        setError(authErrorMessage(mode, response.status, typeof body.code === 'string' ? body.code : null));
        setBusy(false);
        return;
      }
      window.location.assign(body.url);
    } catch {
      setError(authErrorMessage(mode, 0));
      setBusy(false);
    }
  }

  return (
    <main className="account-card">
      <div className="account-card-brand">
        <MidniteLogo size={26} product="Account" />
      </div>
      <h1>{mode === 'login' ? 'Sign in to Midnyte' : 'Create your Midnyte account'}</h1>
      {desktop ? (
        <p className="muted" style={{ textAlign: 'center', marginTop: 0 }}>
          You will be sent back to the app once you are signed in.
        </p>
      ) : null}

      <form onSubmit={submit} aria-describedby={error ? ids.error : undefined} className="stack">
        {mode === 'signup' ? (
          <label htmlFor={ids.name}>
            Name
            <input id={ids.name} name="name" type="text" autoComplete="name" required />
          </label>
        ) : null}
        <label htmlFor={ids.email}>
          Email
          <input id={ids.email} name="email" type="email" autoComplete="email" required />
        </label>
        <label htmlFor={ids.password}>
          Password
          <input
            id={ids.password}
            name="password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={10}
            required
          />
        </label>
        {error ? (
          <p id={ids.error} role="alert" aria-live="assertive" className="error">
            {error}
          </p>
        ) : null}
        <button type="submit" className="primary" disabled={busy}>
          {mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
      </form>

      {providers.length > 0 ? (
        <section aria-label="Other ways to continue">
          <div className="divider">or</div>
          <div className="stack">
            {providers.map((provider) => (
              <button key={provider} type="button" disabled={busy} onClick={() => void social(provider)}>
                Continue with {PROVIDER_LABEL[provider]}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <p className="muted" style={{ marginTop: 20, marginBottom: 0, textAlign: 'center', fontSize: '0.85rem' }}>
        {mode === 'login' ? 'No account yet? ' : 'Already have an account? '}
        <a href={otherHref}>{mode === 'login' ? 'Create one' : 'Sign in'}</a>
      </p>
    </main>
  );
}
