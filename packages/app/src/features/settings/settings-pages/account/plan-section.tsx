import { useEffect, useState } from 'react';
import { LuCreditCard } from 'react-icons/lu';

import type { PlanId, SubscriptionSummary } from '@midnite/studio-shared';

import { SettingsAccordion } from '../../settings-section';

export const PLAN_LABEL: Record<PlanId, string> = { free: 'Free', pro: 'Pro', team: 'Team' };

const DATE = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** A subscription date as the page prints it (UTC: a period ends on the same day everywhere). */
export const formatPlanDate = (iso: string): string => DATE.format(new Date(iso));

/** `Active` / `Cancels on <date>` / `Past due`, and the rarer states spelled plainly. */
export function statusLabel(sub: SubscriptionSummary): string {
  if (sub.status === 'past_due') return 'Past due';
  if (sub.cancelAtPeriodEnd && sub.endDate) return `Cancels on ${formatPlanDate(sub.endDate)}`;
  if (sub.status === 'active') return 'Active';
  if (sub.status === 'trialing') return 'Trial';
  if (sub.status === 'canceled') return 'Canceled';
  return 'Inactive';
}

/** The next renewal, when there is one to show: a live, renewing subscription with a period end. */
export function renewalDate(sub: SubscriptionSummary): string | null {
  const renewing = (sub.status === 'active' || sub.status === 'trialing') && !sub.cancelAtPeriodEnd;
  return renewing && sub.endDate ? formatPlanDate(sub.endDate) : null;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-3">
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate text-foreground">{children}</dd>
    </div>
  );
}

const tenantsBridge = () => (typeof window === 'undefined' ? undefined : window.midniteStudio?.tenants);

/**
 * Settings ▸ Account ▸ Plan (Phase 156 Theme D): the workspace's plan, its status and the renewal date,
 * from `tenants.subscription()`. A workspace with no subscription row reads as Free. `actions` is where
 * the billing buttons go; `reloadKey` re-reads (a sign-in, a new workspace, an entitlements change).
 */
export function PlanSection({ reloadKey, actions }: { reloadKey: string; actions?: (planId: PlanId) => React.ReactNode }) {
  const [sub, setSub] = useState<SubscriptionSummary | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const bridge = tenantsBridge();
    if (!bridge?.subscription) {
      setSub(null);
      return;
    }
    let live = true;
    void bridge
      .subscription()
      .then((result) => {
        if (!live) return;
        if (result.ok) {
          setSub(result.value);
          setError(null);
        } else {
          setSub(null);
          setError(result.message);
        }
      })
      .catch(() => {
        if (!live) return;
        setSub(null);
        setError('Could not read the plan');
      });
    return () => {
      live = false;
    };
  }, [reloadKey]);

  if (sub === undefined) return null;
  if (error) {
    // Never a guess: an unreadable plan is not shown as Free (with an Upgrade button) — just the reason.
    return (
      <SettingsAccordion title="Plan" icon={<LuCreditCard className="h-4 w-4" />} defaultOpen>
        <p role="alert" className="p-3 text-xs text-destructive">
          {error}
        </p>
      </SettingsAccordion>
    );
  }
  const planId: PlanId = sub?.planId ?? 'free';
  const renewal = sub ? renewalDate(sub) : null;

  return (
    <SettingsAccordion title="Plan" icon={<LuCreditCard className="h-4 w-4" />} defaultOpen>
      <div className="flex flex-col gap-3 p-3 text-xs">
        <dl className="flex flex-col gap-1.5">
          <Row label="Plan">{PLAN_LABEL[planId]}</Row>
          <Row label="Status">{sub ? statusLabel(sub) : 'Active'}</Row>
          {renewal && <Row label="Renews">{renewal}</Row>}
        </dl>
        {actions?.(planId)}
      </div>
    </SettingsAccordion>
  );
}
