import { useCallback, useEffect, useState } from 'react';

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
 * Cancel ends a pending browser sign-in through `signOut`, which supersedes it in main (there is no
 * session yet to revoke). A failure the user caused by cancelling is not shown as an error.
 */
export function useAccount(bridge: Pick<LauncherBridge, 'account' | 'accountExtras'>) {
  const [state, setState] = useState<AccountState>({ status: 'loading' });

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
      setState({ status: 'pending', screen });
      const result = await (screen === 'login' ? bridge.account.signIn() : bridge.account.signUp());
      if (result.ok) await settle(result.value);
      else setState((current) => (current.status === 'pending' ? { status: 'signed-out', error: result.message } : current));
    },
    [bridge, settle],
  );

  return {
    state,
    signIn: () => start('login'),
    signUp: () => start('signup'),
    cancel: async () => {
      setState({ status: 'signed-out', error: null });
      await bridge.account.signOut();
    },
    signOut: async () => {
      await bridge.account.signOut();
      setState({ status: 'signed-out', error: null });
    },
    manage: () => void bridge.accountExtras.manage(),
  };
}

export type AccountControls = ReturnType<typeof useAccount>;
