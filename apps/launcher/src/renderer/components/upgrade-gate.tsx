import { useEffect, useId, useRef, useState } from 'react';
import { LuCheck, LuLock } from 'react-icons/lu';

import type { AccountSignInResponse, AccountSummary } from '@midnite/studio-shared/account';
import { UPGRADE_BENEFITS } from '@midnite/studio-shared/remote-config';

import type { LauncherApp } from '../../common/catalog';

export interface LauncherUpgradeGateProps {
  app: LauncherApp;
  minTier: 'pro' | 'team';
  accessState: 'open' | 'locked' | 'hidden';
  account: AccountSummary | null;
  onSignUp: () => Promise<AccountSignInResponse>;
  onManage: () => Promise<{ ok: boolean; message?: string }>;
  onClose: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function LauncherUpgradeGate({
  app,
  minTier,
  accessState,
  account,
  onSignUp,
  onManage,
  onClose,
}: LauncherUpgradeGateProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedInAccount, setSignedInAccount] = useState<AccountSummary | null>(account);

  useEffect(() => {
    setSignedInAccount(account);
  }, [account]);

  useEffect(() => {
    // Open (upgraded) or hidden (flag switched off) both mean there is nothing left to sell.
    if (accessState !== 'locked') {
      onClose();
    }
  }, [accessState, onClose]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const nodes = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (nodes.length === 0) return;
      const first = nodes[0]!;
      const last = nodes[nodes.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const tierLabel = minTier === 'team' ? 'Team' : 'Pro';
  const benefits = UPGRADE_BENEFITS[minTier].slice(0, 3);
  const isNonAdminMember = signedInAccount !== null && signedInAccount.role !== 'admin';

  const handleUpgrade = async () => {
    if (busy || isNonAdminMember) return;
    setBusy(true);
    setError(null);
    try {
      let current = signedInAccount;
      if (current === null) {
        const res = await onSignUp();
        if (!res.ok) {
          setError(res.message);
          return;
        }
        current = res.value;
        setSignedInAccount(current);
        if (current.role !== 'admin') {
          return;
        }
      }
      const manageRes = await onManage();
      if (!manageRes.ok) {
        setError(manageRes.message ?? 'Could not open upgrade page.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start upgrade.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="sheet-backdrop sheet-backdrop-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="upgrade-gate-header">
          <span className="upgrade-gate-icon" aria-hidden="true">
            <LuLock size={15} />
          </span>
          <h2 id={titleId} className="dialog-title">
            Midnyte {app.name}
          </h2>
          <span className="upgrade-tier-chip" data-testid="launcher-upgrade-tier-chip">
            {tierLabel}
          </span>
        </div>

        <p id={descId} className="dialog-body">
          {app.tagline}
        </p>

        {benefits.length > 0 && (
          <ul className="upgrade-benefits">
            {benefits.map((benefit) => (
              <li key={benefit} className="upgrade-benefit-item">
                <LuCheck size={14} aria-hidden="true" />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="upgrade-gate-error">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Not now
          </button>
          <button
            type="button"
            className="btn btn-primary"
            autoFocus={!isNonAdminMember}
            disabled={busy || isNonAdminMember}
            onClick={() => void handleUpgrade()}
          >
            {isNonAdminMember ? 'Ask a team admin to upgrade' : `Upgrade to ${tierLabel}`}
          </button>
        </div>
      </div>
    </div>
  );
}
