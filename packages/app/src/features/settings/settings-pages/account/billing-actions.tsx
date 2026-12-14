import { useEffect, useState } from 'react';
import { LuCreditCard } from 'react-icons/lu';

import { can, type BillingOpenResponse, type MidniteStudioBridge, type PlanId, type Role } from '@midnite/studio-shared';

import { BUTTON, PRIMARY_BUTTON } from './account-styles';

type BillingOpenResult = BillingOpenResponse;

/** Studio's bridge, read optionally: a plain browser (or an older preload) has neither billing nor entitlements. */
const studio = (): Partial<Pick<MidniteStudioBridge, 'billing' | 'entitlements'>> | undefined =>
  typeof window === 'undefined' ? undefined : window.midniteStudio;

/** Bumps on every entitlements push, so the Plan section re-reads after a checkout or a portal change. */
export function useEntitlementsTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => studio()?.entitlements?.onChanged(() => setTick((t) => t + 1)), []);
  return tick;
}

/**
 * The Plan section's buttons (Phase 156 Theme E's checkout and portal): **Upgrade** on the free plan,
 * **Manage billing** on a paid one — both only for a role that may manage billing (`billing.manage`,
 * Admin), since either changes billing for the whole workspace; hidden otherwise. Main opens Stripe in the browser; a refusal comes back as a line of text.
 */
export function BillingActions({ planId, role }: { planId: PlanId; role: Role }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const billing = studio()?.billing;
  if (!billing) return null;

  const open = async (run: () => Promise<BillingOpenResult>) => {
    setBusy(true);
    setError(null);
    try {
      const result = await run();
      if (!result.ok) setError(result.message);
    } catch {
      setError('Could not open billing');
    } finally {
      setBusy(false);
    }
  };

  const admin = can(role, 'billing.manage');
  const upgrade = planId === 'free' && admin;
  const manage = planId !== 'free' && admin;
  if (!upgrade && !manage) return null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        {upgrade && (
          <button type="button" className={PRIMARY_BUTTON} disabled={busy} onClick={() => void open(() => billing.checkout({ planId: 'pro' }))}>
            Upgrade
          </button>
        )}
        {manage && (
          <button type="button" className={BUTTON} disabled={busy} onClick={() => void open(() => billing.portal())}>
            <LuCreditCard className="h-3.5 w-3.5" aria-hidden="true" /> Manage billing
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
