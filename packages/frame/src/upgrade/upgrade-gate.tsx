import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LuCheck, LuLock } from 'react-icons/lu';
import { create } from 'zustand';

import {
  FEATURE_FLAGS,
  UPGRADE_BENEFITS,
  type AccountSummary,
  type Entitlements,
  type FeatureFlagId,
  type RemoteConfig,
  type Tier,
} from '@midnite/studio-shared';

import { bridge } from '../bridge';
import { useFocusTrap } from '../lib/use-focus-trap';
import { useEntitlements, useEntitlementsStore } from '../prefs/entitlements-store';
import { useRemoteConfig, useRemoteConfigStore } from '../prefs/remote-config-store';

/**
 * Whether `key` is locked behind a paid tier for these entitlements, and which tier unlocks it.
 *
 * A deliberately private copy of the "locked" branch of Theme B's `resolveAccess`, so the gate can
 * land before B does. Once both are on main, replace this with `resolveAccess`/`useAccess`.
 * Unknown keys, disabled (hidden) flags and `free` flags are never locked.
 */
const TIER_ORDER: Readonly<Record<Tier, number>> = { free: 0, pro: 1, team: 2 };

export function lockedTier(
  key: string,
  config: Pick<RemoteConfig, 'flags'>,
  entitlements: Pick<Entitlements, 'planId' | 'status'>,
): Tier | null {
  if (!Object.hasOwn(config.flags, key)) return null;
  const flag = config.flags[key]!;
  if (!flag.enabled || flag.minTier === 'free') return null;
  const active = entitlements.status === 'active' || entitlements.status === 'trialing';
  if (active && TIER_ORDER[entitlements.planId] >= TIER_ORDER[flag.minTier]) return null;
  return flag.minTier;
}

function useLockedTier(key: string): Tier | null {
  return lockedTier(key, useRemoteConfig(), useEntitlements());
}

export interface UpgradeGateSurface {
  key: string;
  name?: string;
  description?: string;
}

interface UpgradeGateStoreState {
  active: UpgradeGateSurface | null;
  open: (surface: UpgradeGateSurface) => void;
  close: () => void;
}

export const useUpgradeGateStore = create<UpgradeGateStoreState>()((set) => ({
  active: null,
  open: (surface) => set((state) => (state.active ? state : { active: surface })),
  close: () => set({ active: null }),
}));

const MODULE_DESCRIPTIONS: Readonly<Record<string, { name: string; description: string }>> = {
  agents: { name: 'Agents', description: 'AI agents, councils, workflows, and prompt libraries.' },
  coder: { name: 'Coder', description: 'Tasks, actions, code reviews, tests, database, and API client.' },
  creator: { name: 'Creator', description: 'Docs, images, audio, and video creation.' },
  media: { name: 'Media', description: 'Browse and organize your media library.' },
  gamedev: { name: 'GameDev', description: 'Assets, environments, and the game engine.' },
  vanguard: { name: 'Guardian', description: 'Security scanning, vault, cleaner, and system monitor.' },
  vault: { name: 'Vault', description: 'Encrypted secrets and credential storage.' },
  cleaner: { name: 'Optimizer', description: 'Disk cleanup and workspace optimization.' },
  monitor: { name: 'Monitor', description: 'Live system and process telemetry.' },
  mind: { name: 'Mind', description: 'Notes, knowledge graph, and capture.' },
  capture: { name: 'Capture', description: 'Quick capture for notes, clips, and tasks.' },
  money: { name: 'Books', description: 'Accounting, invoices, and financial tracking.' },
  accountant: { name: 'Accountant', description: 'Automated bookkeeping and tax summaries.' },
  science: { name: 'Science', description: 'Experiments, notebooks, and simulations.' },
  simulator: { name: 'Simulator', description: 'Interactive physics and system simulations.' },
  health: { name: 'Health', description: 'Personal health metrics and logs.' },
  browser: { name: 'Browser', description: 'Embedded workspace browser.' },
  startup: { name: 'Startup', description: 'Runway, milestones, and investor updates.' },
};

export function describeUpgradeSurface(surface: UpgradeGateSurface): { name: string; description: string } {
  if (surface.name && surface.description) {
    return { name: surface.name, description: surface.description };
  }
  const { key } = surface;
  if (key.startsWith('feature:')) {
    const id = key.slice('feature:'.length) as FeatureFlagId;
    const entry = FEATURE_FLAGS[id];
    if (entry) {
      return {
        name: surface.name ?? entry.label,
        description: surface.description ?? entry.description,
      };
    }
  }
  if (key.startsWith('module:')) {
    const id = key.slice('module:'.length);
    const entry = MODULE_DESCRIPTIONS[id];
    if (entry) {
      return {
        name: surface.name ?? entry.name,
        description: surface.description ?? entry.description,
      };
    }
  }
  return {
    name: surface.name ?? key,
    description: surface.description ?? 'Upgrade your Midnyte plan to unlock this feature.',
  };
}

/**
 * Open the global upgrade gate for a locked surface (`feature:*` or `module:*`).
 * Enforces one gate at a time and never opens when access is already `open`.
 */
export function useUpgradeGate() {
  const active = useUpgradeGateStore((s) => s.active);
  const open = useUpgradeGateStore((s) => s.open);
  const closeGate = useUpgradeGateStore((s) => s.close);

  const openGate = useCallback(
    (key: string, meta?: { name?: string; description?: string }) => {
      const config = useRemoteConfigStore.getState().config;
      const entitlements = useEntitlementsStore.getState().entitlements;
      if (lockedTier(key, config, entitlements) === null) return;
      open({ key, name: meta?.name, description: meta?.description });
    },
    [open],
  );

  return {
    openGate,
    closeGate,
    activeKey: active?.key ?? null,
  };
}

export interface UpgradeGateProps {
  flagKey: string;
  minTier: Tier;
  name?: string;
  description?: string;
  onClose: () => void;
}

/**
 * Full-screen upgrade gate modal (Phase 157 Theme C).
 * Focus-trapped, Escape closes, auto-closes once `flagKey` is no longer locked.
 */
export function UpgradeGate({ flagKey, minTier, name, description, onClose }: UpgradeGateProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(containerRef, true);

  const titleId = useId();
  const descId = useId();

  const locked = useLockedTier(flagKey) !== null;
  useEffect(() => {
    if (!locked) {
      onClose();
    }
  }, [locked, onClose]);

  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const accountApi = bridge()?.account;
    if (!accountApi) return;
    let live = true;
    void accountApi
      .get()
      .then((res) => {
        if (live && res.ok) setAccount(res.value);
      })
      .catch(() => undefined);
    const off = accountApi.onChanged((next) => {
      if (live) setAccount(next);
    });
    return () => {
      live = false;
      off();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const effectiveTier: 'pro' | 'team' = minTier === 'team' ? 'team' : 'pro';
  const tierLabel = effectiveTier === 'team' ? 'Team' : 'Pro';
  const benefits = UPGRADE_BENEFITS[effectiveTier].slice(0, 3);
  const surface = describeUpgradeSurface({ key: flagKey, name, description });
  const isNonAdminMember = account !== null && account.role !== 'admin';

  const handleUpgrade = async () => {
    if (busy || isNonAdminMember) return;
    const api = bridge();
    if (!api) return;
    setBusy(true);
    setError(null);
    try {
      let currentAccount = account;
      if (currentAccount === null) {
        const signUpRes = await api.account.signUp();
        if (!signUpRes.ok) {
          setError(signUpRes.message);
          return;
        }
        currentAccount = signUpRes.value;
        setAccount(currentAccount);
        if (currentAccount.role !== 'admin') {
          return;
        }
      }
      const checkoutRes = await api.billing.checkout({ planId: effectiveTier });
      if (!checkoutRes.ok) {
        setError(checkoutRes.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start upgrade.');
    } finally {
      setBusy(false);
    }
  };

  const content = (
    <div
      data-testid="upgrade-gate-overlay"
      className="fixed inset-0 z-dialog flex items-center justify-center bg-background/80 p-6 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="w-full max-w-md rounded-xl border border-border bg-popover p-6 shadow-2xl outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <LuLock aria-hidden className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 id={titleId} className="text-base font-semibold text-foreground">
                  {surface.name}
                </h2>
                <span
                  data-testid="upgrade-tier-chip"
                  className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                >
                  {tierLabel}
                </span>
              </div>
            </div>
          </div>
        </div>

        <p id={descId} className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {surface.description}
        </p>

        {benefits.length > 0 && (
          <ul className="mt-4 space-y-2 border-t border-border pt-4">
            {benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2 text-xs text-foreground/90">
                <LuCheck aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="mt-3 text-xs text-destructive">
            {error}
          </p>
        )}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-md border border-border px-3 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            Not now
          </button>
          <button
            type="button"
            autoFocus={!isNonAdminMember}
            disabled={busy || isNonAdminMember}
            onClick={() => void handleUpgrade()}
            className="h-8 rounded-md bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isNonAdminMember ? 'Ask a team admin to upgrade' : `Upgrade to ${tierLabel}`}
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}

/**
 * Global host that renders at most one {@link UpgradeGate} when opened via {@link useUpgradeGate}.
 */
export function UpgradeGateHost() {
  const active = useUpgradeGateStore((s) => s.active);
  const close = useUpgradeGateStore((s) => s.close);
  const minTier = useLockedTier(active?.key ?? '');

  if (!active || minTier === null) return null;

  return (
    <UpgradeGate
      flagKey={active.key}
      minTier={minTier}
      name={active.name}
      description={active.description}
      onClose={close}
    />
  );
}
