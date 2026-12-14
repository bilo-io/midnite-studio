import { useEffect, useId, useRef, useState } from 'react';
import { LuCreditCard, LuLogIn, LuLogOut, LuUserRound } from 'react-icons/lu';

import type { PlanId } from '@midnite/studio-shared/account';

import type { AccountControls } from '../use-account';

const PLAN_LABEL: Record<PlanId, string> = { free: 'Free', pro: 'Pro', team: 'Team' };

/** Up to two initials from the name, else the email's first letter. */
export function initialsOf(name: string | null, email: string): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 0 ? words.slice(0, 2).map((w) => w[0]!) : [email[0] ?? '?'];
  return letters.join('').toUpperCase();
}

/**
 * The account button at the top-right (Phase 156 Theme D). Signed out: a placeholder avatar whose panel
 * offers Sign in and Create a Midnyte Account. Signed in: the initials, and a panel with the email, the
 * plan badge, Manage account and Sign out. While the browser flow is open the panel says so, with Cancel.
 *
 * A disclosure (button + panel of buttons), not an ARIA menu: the panel also carries a status line and the
 * identity row, which a `role="menu"` may not hold. Opening moves focus to the first button, Escape closes
 * it and returns focus to the avatar, and focus leaving the panel closes it.
 */
export function AccountMenu({ account }: { account: AccountControls }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const { state } = account;

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    const onFocus = (event: FocusEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
    };
  }, [open, state.status]);

  const signedIn = state.status === 'signed-in' ? state : null;
  const label = signedIn ? `Midnyte Account: ${signedIn.account.email}` : 'Midnyte Account';
  const run = (action: () => unknown) => () => {
    if (state.status !== 'pending') setOpen(false);
    void action();
  };

  return (
    <div className="menu-root account-menu" ref={root}>
      <button
        ref={trigger}
        type="button"
        className={`btn btn-icon account-avatar${signedIn ? ' account-avatar-signed-in' : ''}`}
        aria-label={label}
        title={label}
        aria-controls={panelId}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {signedIn ? (
          <span aria-hidden="true">{initialsOf(signedIn.account.name, signedIn.account.email)}</span>
        ) : (
          <LuUserRound size={15} aria-hidden="true" />
        )}
      </button>
      {open && (
        <div className="menu menu-down" id={panelId} ref={panel} role="group" aria-label="Midnyte Account">
          {state.status === 'pending' && (
            <>
              <p className="menu-note" role="status">
                Finish signing in in your browser…
              </p>
              <button type="button" className="menu-item" onClick={() => void account.cancel()}>
                Cancel
              </button>
            </>
          )}
          {state.status === 'loading' && <p className="menu-note">Checking your account…</p>}
          {state.status === 'signed-out' && (
            <>
              {state.error !== null && (
                <p className="menu-note menu-note-error" role="alert">
                  {state.error}
                </p>
              )}
              <button type="button" className="menu-item menu-item-icon" onClick={run(account.signIn)}>
                <LuLogIn size={14} aria-hidden="true" /> Sign in
              </button>
              <button type="button" className="menu-item menu-item-icon" onClick={run(account.signUp)}>
                <LuUserRound size={14} aria-hidden="true" /> Create a Midnyte Account
              </button>
            </>
          )}
          {signedIn && (
            <>
              <div className="menu-note account-identity">
                <span className="account-email">{signedIn.account.email}</span>
                {signedIn.plan !== null && (
                  <span className="pill" data-plan={signedIn.plan}>
                    {PLAN_LABEL[signedIn.plan]}
                  </span>
                )}
              </div>
              <button type="button" className="menu-item menu-item-icon" onClick={run(account.manage)}>
                <LuCreditCard size={14} aria-hidden="true" /> Manage account
              </button>
              <button type="button" className="menu-item menu-item-icon" onClick={run(account.signOut)}>
                <LuLogOut size={14} aria-hidden="true" /> Sign out
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
