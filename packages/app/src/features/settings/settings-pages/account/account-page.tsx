import { useState } from 'react';
import { LuLogIn, LuLogOut, LuUserRound } from 'react-icons/lu';

import type { Role, TenantSummary } from '@midnite/studio-shared';

import { SettingsAccordion } from '../../settings-section';
import { BUTTON, PRIMARY_BUTTON } from './account-styles';
import { BillingActions, useEntitlementsTick } from './billing-actions';
import { PlanSection } from './plan-section';
import { TeamSection } from './team-section';
import { useMidnyteAccount } from './use-midnyte-account';

const ROLE_LABEL: Record<Role, string> = { viewer: 'Viewer', editor: 'Editor', admin: 'Admin' };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-3">
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate text-foreground">{children}</dd>
    </div>
  );
}

/**
 * Settings ▸ Account (Phase 156 Theme D): the Midnyte Account. Signed out, it explains that signing in is
 * optional during the alpha and offers Sign in and Create account (the system browser flow). Signed in,
 * it shows who and where — email, workspace, role — with Sign out, then the Plan and Team sections.
 */
export function AccountPage() {
  const { state, signIn, signUp, signOut, cancel } = useMidnyteAccount();
  /** The workspace the Team section has switched to; until then, the account's own. */
  const [workspace, setWorkspace] = useState<Pick<TenantSummary, 'id' | 'role'> | null>(null);
  const entitlementsTick = useEntitlementsTick();

  if (state.status === 'loading') return null;

  if (state.status !== 'signed-in') {
    const pending = state.status === 'pending';
    return (
      <div className="flex flex-col gap-3">
        <SettingsAccordion title="Midnyte Account" icon={<LuUserRound className="h-4 w-4" />} defaultOpen>
          <div className="flex flex-col gap-3 p-3 text-xs">
            <p className="text-muted-foreground">
              Optional during the alpha. Signing in shows your plan here and in every Midnite app.
            </p>
            <div className="flex items-center gap-2">
              <button type="button" className={PRIMARY_BUTTON} onClick={() => void signIn()} disabled={pending}>
                <LuLogIn className="h-3.5 w-3.5" aria-hidden="true" /> Sign in
              </button>
              <button type="button" className={BUTTON} onClick={() => void signUp()} disabled={pending}>
                Create account
              </button>
            </div>
            {pending && (
              <div className="flex items-center gap-2">
                <p role="status" className="text-muted-foreground">
                  Finish signing in in your browser…
                </p>
                <button type="button" className={BUTTON} onClick={() => void cancel()}>
                  Cancel
                </button>
              </div>
            )}
            {state.status === 'signed-out' && state.error && (
              <p role="alert" className="text-destructive">
                {state.error}
              </p>
            )}
          </div>
        </SettingsAccordion>
      </div>
    );
  }

  const { account } = state;
  // A switch in the Team section changes the default tenant: Plan and the billing role follow it.
  const tenantId = workspace?.id ?? account.tenantId;
  const role = workspace?.role ?? account.role;
  return (
    <div className="flex flex-col gap-3">
      <SettingsAccordion title="Midnyte Account" icon={<LuUserRound className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-3 p-3 text-xs">
          <dl className="flex flex-col gap-1.5">
            <Row label="Email">{account.email}</Row>
            <Row label="Workspace">{account.tenantName}</Row>
            <Row label="Role">{ROLE_LABEL[account.role]}</Row>
          </dl>
          <div className="flex items-center gap-2">
            <button type="button" className={BUTTON} onClick={() => void signOut()}>
              <LuLogOut className="h-3.5 w-3.5" aria-hidden="true" /> Sign out
            </button>
          </div>
        </div>
      </SettingsAccordion>
      <PlanSection
        reloadKey={`${account.userId}:${tenantId}:${entitlementsTick}`}
        actions={(planId) => <BillingActions planId={planId} role={role} />}
      />
      <TeamSection key={account.userId} userId={account.userId} onWorkspaceChange={setWorkspace} />
    </div>
  );
}
