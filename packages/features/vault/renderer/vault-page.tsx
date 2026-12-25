import { bridge, type IconComponent } from '@midnite/studio-frame';
import type { SecretKey } from '@midnite/studio-shared';
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  LuAppWindow,
  LuArchive,
  LuDatabase,
  LuFingerprint,
  LuGitBranch,
  LuKeyRound,
  LuLink,
  LuLock,
  LuLockOpen,
  LuScanSearch,
  LuScrollText,
  LuShieldCheck,
  LuTriangleAlert,
} from 'react-icons/lu';

import { AuditSection } from './audit-section';
import { DbLoginsSection } from './db-logins-section';
import { ExportSection } from './export-section';
import { ForgeAccountsSection } from './forge-accounts-section';
import { GrantsSection } from './grants-section';
import { PairingSection } from './pairing-section';
import { SecretScanSection } from './secret-scan-section';
import { SecretsSection } from './secrets-section';
import { BUTTON, FOCUS_RING, INPUT, PageDetachMark, useElementWidth } from './ui';
import { WebAppSignInsSection } from './web-app-sign-ins-section';

type Tab = 'secrets' | 'forge' | 'databases' | 'web-apps' | 'access' | 'pairing' | 'audit' | 'scan' | 'backup';

const TABS: { id: Tab; label: string; Icon: IconComponent }[] = [
  { id: 'secrets', label: 'Secrets', Icon: LuKeyRound },
  { id: 'forge', label: 'Forge', Icon: LuGitBranch },
  { id: 'databases', label: 'Databases', Icon: LuDatabase },
  { id: 'web-apps', label: 'Web apps', Icon: LuAppWindow },
  { id: 'access', label: 'Access', Icon: LuShieldCheck },
  { id: 'pairing', label: 'Pairing', Icon: LuLink },
  { id: 'audit', label: 'Audit', Icon: LuScrollText },
  { id: 'scan', label: 'Scan', Icon: LuScanSearch },
  { id: 'backup', label: 'Backup', Icon: LuArchive },
];

/** Below this only the open tab spells its name; the others are icons, so all nine still fit a 360px window. */
const TAB_LABELS_MIN_WIDTH = 860;

/**
 * Tabs that stay mounted, hidden, once opened: the scan's report is slow to make and holds only masked
 * findings. Every other tab unmounts when left, which is what drops a typed token or passphrase.
 */
const KEEP_MOUNTED: ReadonlySet<Tab> = new Set<Tab>(['scan']);

/** Tabs that lay out their own height and scroll inside it, below controls that stay put. */
const FILLS_PANEL: ReadonlySet<Tab> = new Set<Tab>(['secrets', 'audit']);

/**
 * The Vault view (Phase 113 Theme J, Phase 118 Security Hardening): what is stored — never what it is.
 * Secrets, forge accounts, database logins and web-app sign-ins are listed as
 * metadata; a value can be written or removed here, and is read back only by the
 * re-authenticated reveal and copy. A web app's sign-in is never in the vault at
 * all — it lives in the app's own browser partition, which the tab reads as a
 * cookie count and site names.
 *
 * A header (detach mark, title, lock state, lock controls), the alerts, a tab strip, then the open tab,
 * which alone scrolls. No tab or selection is persisted.
 */
export function VaultPage() {
  const [tab, setTab] = useState<Tab>('secrets');
  const [visited, setVisited] = useState<ReadonlySet<Tab>>(() => new Set<Tab>(['secrets']));
  const [selectedSecret, setSelectedSecret] = useState<SecretKey | null>(null);
  const [locked, setLocked] = useState<boolean>(false);
  const [hasPasscode, setHasPasscode] = useState<boolean>(false);
  const [canTouchId, setCanTouchId] = useState<boolean>(false);
  const [recentUnlockAt, setRecentUnlockAt] = useState<number | null>(null);
  const [tamperedFile, setTamperedFile] = useState<string | null>(null);
  const [passcodeDraft, setPasscodeDraft] = useState<string>('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  // Goes up on every lock. It keys whatever can hold a draft or a revealed value, so a lock remounts it empty.
  const [lockCount, setLockCount] = useState(0);
  const wasLocked = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const showLabels = useElementWidth(root) >= TAB_LABELS_MIN_WIDTH;

  const refreshLock = useCallback(async () => {
    const api = bridge()?.vaultLock;
    if (!api) return;
    try {
      const res = await api.status({});
      // The vault also locks on its own (idle, tamper) and from another window; the poll is how we hear.
      if (res.locked && !wasLocked.current) setLockCount((n) => n + 1);
      if (!res.locked) {
        setPasscodeDraft('');
        setUnlockError(null);
      }
      wasLocked.current = res.locked;
      setLocked(res.locked);
      setHasPasscode(res.hasPasscode);
      setCanTouchId(res.canPromptTouchId);
      setRecentUnlockAt(res.recentUnlockAt);
      setTamperedFile(res.tamperedFile ?? null);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    void refreshLock();
    const interval = setInterval(() => void refreshLock(), 5000);
    return () => clearInterval(interval);
  }, [refreshLock]);

  const handleLock = async () => {
    // Clear what is on screen first, not after the round trip.
    setLockCount((n) => n + 1);
    await bridge()?.vaultLock?.lock({});
    await refreshLock();
  };

  const handleUnlock = async (useTouchId = false) => {
    setUnlockError(null);
    try {
      const res = await bridge()?.vaultLock?.unlock({
        passcode: passcodeDraft || undefined,
        useTouchId,
      });
      if (res?.ok) {
        setPasscodeDraft('');
        await refreshLock();
      } else {
        setUnlockError(res?.error ?? 'Unlock failed');
      }
    } catch (e) {
      setUnlockError(e instanceof Error ? e.message : 'Unlock failed');
    }
  };

  const isReauthActive =
    !locked && recentUnlockAt !== null && Date.now() - recentUnlockAt <= 60_000;

  const switchTab = (target: Tab): void => {
    setTab(target);
    setVisited((seen) => (seen.has(target) ? seen : new Set(seen).add(target)));
  };

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    else return;
    event.preventDefault();
    const target = TABS[next]!.id;
    switchTab(target);
    tabRefs.current[target]?.focus();
  };

  const body: Record<Tab, () => ReactNode> = {
    secrets: () => <SecretsSection selected={selectedSecret} onSelect={setSelectedSecret} lockCount={lockCount} />,
    forge: () => <ForgeAccountsSection key={lockCount} />,
    databases: () => <DbLoginsSection />,
    'web-apps': () => <WebAppSignInsSection />,
    access: () => <GrantsSection />,
    pairing: () => <PairingSection />,
    audit: () => <AuditSection />,
    scan: () => <SecretScanSection />,
    backup: () => <ExportSection key={lockCount} />,
  };
  const isMounted = (id: Tab) => id === tab || (KEEP_MOUNTED.has(id) && visited.has(id));

  return (
    <div ref={root} data-testid="vault-page" className="flex h-full min-h-0 w-full flex-col">
      <header data-testid="vault-header" className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 px-4 pb-1 pt-2">
        <PageDetachMark role="vault" />
        <h1 className="text-sm font-semibold">Vault</h1>
        {locked ? (
          <span className="inline-flex items-center gap-1 rounded bg-rose-500/10 px-2 py-0.5 text-xs font-medium text-rose-500">
            <LuLock aria-hidden className="size-3" />
            Locked
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-500">
            <LuLockOpen aria-hidden className="size-3" />
            Unlocked
          </span>
        )}
        {isReauthActive ? (
          <span className="rounded bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-500">
            Re-auth active (&le;60s)
          </span>
        ) : null}

        <div data-testid="vault-actions" className="ml-auto flex items-center gap-2">
          {locked ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void handleUnlock(false);
              }}
            >
              {hasPasscode ? (
                <input
                  type="password"
                  autoComplete="off"
                  aria-label="Passcode"
                  placeholder="Passcode"
                  value={passcodeDraft}
                  onChange={(e) => setPasscodeDraft(e.target.value)}
                  className={`${INPUT} w-28`}
                />
              ) : null}
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1 text-xs transition-colors enabled:hover:border-primary enabled:hover:bg-primary enabled:hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50"
              >
                <LuLockOpen aria-hidden className="size-3" />
                Unlock
              </button>
              {canTouchId ? (
                <button type="button" onClick={() => void handleUnlock(true)} className={BUTTON}>
                  <LuFingerprint aria-hidden className="size-3" />
                  Touch ID
                </button>
              ) : null}
            </form>
          ) : (
            <button type="button" onClick={() => void handleLock()} className={BUTTON}>
              <LuLock aria-hidden className="size-3" />
              Lock Vault
            </button>
          )}
        </div>
      </header>

      <div role="tablist" aria-label="Vault" className={`flex shrink-0 items-center overflow-x-auto border-b border-border ${showLabels ? 'gap-1 px-4' : 'px-2'}`}>
        {TABS.map(({ id, label, Icon }, index) => {
          const isOpen = tab === id;
          const named = showLabels || isOpen;
          return (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              id={`vault-tab-${id}`}
              type="button"
              role="tab"
              aria-label={label}
              title={named ? undefined : label}
              aria-selected={isOpen}
              aria-controls={isMounted(id) ? `vault-panel-${id}` : undefined}
              tabIndex={isOpen ? 0 : -1}
              onClick={() => switchTab(id)}
              onKeyDown={(event) => onTabKey(event, index)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2 py-1.5 text-xs font-medium transition-colors ${FOCUS_RING} focus-visible:ring-inset focus-visible:ring-offset-0 ${
                isOpen ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
              {named ? label : null}
            </button>
          );
        })}
      </div>

      {tamperedFile || unlockError ? (
        <div className="flex shrink-0 flex-col gap-2 px-4 pt-3">
          {tamperedFile ? (
            <div
              role="alert"
              data-testid="tamper-alert"
              className="flex items-center gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300"
            >
              <LuTriangleAlert aria-hidden className="size-4 shrink-0 text-rose-500" />
              <span>
                Vault integrity violation: Tamper detected in <strong>{tamperedFile}</strong>. The
                vault has been locked.
              </span>
            </div>
          ) : null}
          {unlockError ? (
            <div role="alert" data-testid="unlock-error" className="rounded-md bg-rose-500/10 p-2 text-xs text-rose-500">
              {unlockError}
            </div>
          ) : null}
        </div>
      ) : null}

      {TABS.filter(({ id }) => isMounted(id)).map(({ id }) => (
        <div
          key={id}
          id={`vault-panel-${id}`}
          role="tabpanel"
          aria-labelledby={`vault-tab-${id}`}
          hidden={id !== tab}
          data-testid={id === tab ? 'vault-scroll' : undefined}
          className={`min-h-0 flex-1 ${FILLS_PANEL.has(id) ? 'overflow-hidden' : 'overflow-y-auto'}`}
        >
          {FILLS_PANEL.has(id) ? body[id]() : <div className="w-full max-w-5xl p-4">{body[id]()}</div>}
        </div>
      ))}
    </div>
  );
}
