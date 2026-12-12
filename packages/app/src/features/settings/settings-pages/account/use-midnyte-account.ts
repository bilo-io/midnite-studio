import { useCallback, useEffect, useRef, useState } from 'react';

import type { AccountSummary } from '@midnite/studio-shared';

/** `loading` until the first `get`; `pending` while the browser sign-in is open. */
export type MidnyteAccountState =
  | { status: 'loading' }
  | { status: 'signed-out'; error: string | null }
  | { status: 'pending' }
  | { status: 'signed-in'; account: AccountSummary };

const bridge = () => (typeof window === 'undefined' ? undefined : window.midniteStudio?.account);

/**
 * Studio's Midnyte Account (Phase 156 Theme D), over `window.midniteStudio.account`. Signed out is a
 * value, not a failure; with no bridge at all (a plain browser) the page reads as signed out.
 */
export function useMidnyteAccount() {
  const [state, setState] = useState<MidnyteAccountState>({ status: 'loading' });
  /** Each sign-in run's token: a cancelled or superseded run never writes its outcome. */
  const run = useRef(0);

  useEffect(() => {
    const account = bridge();
    if (!account) {
      setState({ status: 'signed-out', error: null });
      return;
    }
    let live = true;
    void account
      .get()
      .then((result) => {
        if (!live) return;
        setState(
          result.ok && result.value
            ? { status: 'signed-in', account: result.value }
            : { status: 'signed-out', error: result.ok ? null : result.message },
        );
      })
      .catch(() => live && setState({ status: 'signed-out', error: null }));
    const off = account.onChanged((next) => {
      if (live) setState(next ? { status: 'signed-in', account: next } : { status: 'signed-out', error: null });
    });
    return () => {
      live = false;
      off();
    };
  }, []);

  const start = useCallback(async (screen: 'login' | 'signup') => {
    const account = bridge();
    if (!account) return;
    const token = ++run.current;
    setState({ status: 'pending' });
    const result = await (screen === 'login' ? account.signIn() : account.signUp()).catch(
      (error: unknown) => ({ ok: false as const, kind: 'error' as const, message: error instanceof Error ? error.message : 'Sign-in failed' }),
    );
    if (token !== run.current) return;
    setState(result.ok ? { status: 'signed-in', account: result.value } : { status: 'signed-out', error: result.message });
  }, []);

  const cancel = useCallback(async () => {
    run.current += 1;
    setState({ status: 'signed-out', error: null });
    await bridge()?.cancel?.();
  }, []);

  const signOut = useCallback(async () => {
    const account = bridge();
    if (!account) return;
    const result = await account.signOut();
    setState(result.ok ? { status: 'signed-out', error: null } : (current) => current);
  }, []);

  return { state, signIn: () => start('login'), signUp: () => start('signup'), signOut, cancel };
}
