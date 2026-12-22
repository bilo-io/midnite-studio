import { useEffect } from 'react';
import { LuBan, LuLock, LuLogIn } from 'react-icons/lu';

import { useUpgradeGate } from '@midnite/studio-frame';
import type { Tier } from '@midnite/studio-shared';

import type { useMidnyteAccount } from '../features/settings/settings-pages/account/use-midnyte-account';
import { useUiStore } from '../store/ui-store';

/**
 * Empty state shown when a `hidden` module is reached via `midnite-studio://`
 * or a persisted `activeView` (Phase 157 Theme B).
 */
export function ModuleUnavailableState() {
  return (
    <div
      data-testid="module-unavailable-state"
      className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <LuBan aria-hidden className="h-8 w-8 text-muted-foreground" />
      <h2 className="text-base font-semibold text-foreground">Not available</h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        This module is not available right now.
      </p>
      <button
        type="button"
        onClick={() => useUiStore.getState().setActiveView('dashboard')}
        className="h-7 rounded-md border border-border px-3 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        Back to Dashboard
      </button>
    </div>
  );
}

/**
 * What a `locked` module's view shows (Phase 157 Theme B): it opens Theme C's full-screen upgrade
 * gate on arrival, and stays behind it as the pane's empty state so closing the gate leaves the
 * user somewhere — with a way to reopen it or go back.
 */
export function ModuleUpgradeGate({ flagKey, minTier, label }: { flagKey: string; minTier: Tier; label: string }) {
  const { openGate } = useUpgradeGate();
  const tierLabel = minTier === 'team' ? 'Team' : 'Pro';
  useEffect(() => {
    openGate(flagKey, { name: label });
  }, [openGate, flagKey, label]);
  return (
    <div
      data-testid="module-upgrade-gate"
      className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <LuLock aria-hidden className="h-8 w-8 text-muted-foreground" />
      <h2 className="text-base font-semibold text-foreground">
        {label} requires {tierLabel}
      </h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        Upgrade your Midnyte plan to unlock {label}.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => openGate(flagKey, { name: label })}
          className="h-7 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Upgrade
        </button>
        <button
          type="button"
          onClick={() => useUiStore.getState().setActiveView('dashboard')}
          className="h-7 rounded-md border border-border px-3 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          Not now
        </button>
      </div>
    </div>
  );
}

/**
 * Blocking sign-in screen shown on start when `auth.required` is enabled and
 * the user is signed out (Phase 157 Theme B).
 */
export function StudioAuthGate({ account }: { account: ReturnType<typeof useMidnyteAccount> }) {
  const { state, signIn, signUp, cancel } = account;
  if (state.status === 'loading') {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background p-8 text-center">
        <p className="text-sm text-muted-foreground">Checking your Midnyte Account…</p>
      </div>
    );
  }
  const pending = state.status === 'pending';
  return (
    <div
      data-testid="studio-auth-gate"
      className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-background p-8 text-center"
    >
      <div className="flex max-w-sm flex-col items-center gap-3 rounded-lg border border-border bg-card p-6">
        <h1 className="text-base font-semibold text-foreground">Sign in to continue</h1>
        <p className="text-xs text-muted-foreground">
          A Midnyte Account is required to open Midnyte Studio right now.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            onClick={() => void signIn()}
            disabled={pending}
          >
            <LuLogIn className="h-3.5 w-3.5" aria-hidden="true" /> Sign in
          </button>
          <button
            type="button"
            className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs text-foreground transition-colors hover:bg-accent disabled:opacity-50"
            onClick={() => void signUp()}
            disabled={pending}
          >
            Create account
          </button>
        </div>
        {pending && (
          <div className="flex items-center gap-2">
            <p role="status" className="text-xs text-muted-foreground">
              Finish signing in in your browser…
            </p>
            <button
              type="button"
              className="inline-flex h-7 items-center rounded-md border border-border px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => void cancel()}
            >
              Cancel
            </button>
          </div>
        )}
        {state.status === 'signed-out' && state.error && (
          <p role="alert" className="text-xs text-destructive">
            {state.error}
          </p>
        )}
      </div>
    </div>
  );
}
