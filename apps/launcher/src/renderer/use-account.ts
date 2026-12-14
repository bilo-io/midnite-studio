import { useCallback, useEffect, useRef, useState } from 'react';

import type { AccountSummary, PlanId } from '@midnite/studio-shared/account';

import type { LauncherBridge } from '../common/bridge';

/** `loading` until the first `get`; `pending` while the browser sign-in is open. */
export type AccountState =
  | { status: 'loading' }
  | { status: 'signed-out'; error: string | null }
  | { status: 'pending'; screen: 'login' | 'signup' }
  | { status: 'signed-in'; account: AccountSummary; plan: PlanId | null };

/**
 * The launcher's Midnyte Account (Phase 156 Theme D): the account bridge's state plus the plan badge.
 * Cancel abandons a pending browser sign-in (`account.cancel`, which touches no session). Each sign-in
 * run carries a token, so a run that was cancelled or superseded never writes its outcome over a newer one.
 */
export function useAccount(bridge: Pick<LauncherBridge, 'account' | 'accountExtras'>) {
  const [state, setState] = useState<AccountState>({ status: 'loading' });
  const run = useRef(0);

  const settle = useCallback(
    async (account: AccountSummary | null, error: string | null = null) => {
      if (account === null) {
        setState({ status: 'signed-out', error });
        return;
      }
      setState({ status: 'signed-in', account, plan: null });
      const plan = await bridge.accountExtras.plan().catch(() => null);
      setState((current) =>
        current.status === 'signed-in' && current.account.userId === account.userId ? { ...current, plan } : current,
      );
    },
    [bridge],
  );

  useEffect(() => {
    let live = true;
    void bridge.account.get().then((result) => {
      if (!live) return;
      void settle(result.ok ? result.value : null, result.ok ? null : result.message);
    });
    const off = bridge.account.onChanged((account) => {
      if (live) void settle(account);
    });
    return () => {
      live = false;
      off();
    };
  }, [bridge, settle]);

  const start = useCallback(
    async (screen: 'login' | 'signup') => {
      const token = ++run.current;
      setState({ status: 'pending', screen });
      const result = await (screen === 'login' ? bridge.account.signIn() : bridge.account.signUp()).catch(
        (error: unknown) => ({ ok: false as const, kind: 'error' as const, message: error instanceof Error ? error.message : 'Sign-in failed' }),
      );
      if (token !== run.current) return;
      if (result.ok) await settle(result.value);
      else setState({ status: 'signed-out', error: result.message });
    },
    [bridge, settle],
  );

  return {
    state,
    signIn: () => start('login'),
    signUp: () => start('signup'),
    cancel: async () => {
      run.current += 1;
      setState({ status: 'signed-out', error: null });
      await bridge.account.cancel();
    },
    signOut: async () => {
      await bridge.account.signOut();
      setState({ status: 'signed-out', error: null });
    },
    manage: () => void bridge.accountExtras.manage(),
  };
}

export type AccountControls = ReturnType<typeof useAccount>;
