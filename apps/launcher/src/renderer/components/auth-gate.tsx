import { LuLogIn } from 'react-icons/lu';

import type { AccountControls } from '../use-account';
import { LauncherWordmark } from './wordmark';

/**
 * Blocking sign-in screen shown when the remote `auth.required` flag is
 * enabled and the user is signed out (Phase 157 Theme B). Reuses Phase 156
 * Theme D's sign-in / create-account browser flow.
 */
export function AuthGate({ account }: { account: AccountControls }) {
  const { state } = account;
  if (state.status === 'loading') {
    return (
      <div className="shell auth-gate-shell">
        <main className="auth-gate" aria-busy="true">
          <LauncherWordmark />
          <p className="auth-gate-copy">Checking your Midnyte Account…</p>
        </main>
      </div>
    );
  }

  const pending = state.status === 'pending';
  return (
    <div className="shell auth-gate-shell">
      <main className="auth-gate" aria-labelledby="auth-gate-title">
        <LauncherWordmark />
        <h1 id="auth-gate-title" className="auth-gate-title">
          Sign in to continue
        </h1>
        <p className="auth-gate-copy">
          A Midnyte Account is required to open Midnyte Apps right now.
        </p>
        <div className="auth-gate-actions">
          <button type="button" className="btn btn-primary" onClick={() => void account.signIn()} disabled={pending}>
            <LuLogIn size={14} aria-hidden="true" /> Sign in
          </button>
          <button type="button" className="btn" onClick={() => void account.signUp()} disabled={pending}>
            Create account
          </button>
        </div>
        {pending && (
          <div className="auth-gate-pending">
            <p role="status" className="auth-gate-copy">
              Finish signing in in your browser…
            </p>
            <button type="button" className="btn btn-compact" onClick={() => void account.cancel()}>
              Cancel
            </button>
          </div>
        )}
        {state.status === 'signed-out' && state.error && (
          <p role="alert" className="auth-gate-error">
            {state.error}
          </p>
        )}
      </main>
    </div>
  );
}
