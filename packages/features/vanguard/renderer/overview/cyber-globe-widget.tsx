/**
 * Flagship Layer-2 Global Cyberattack Map grid tile (`CyberattackGlobeWidget`).
 *
 * Thin shell that lazy-loads `CyberGlobeInner` (`@midnite/studio-frame/globe`,
 * `three`, and Natural Earth 1:110m TopoJSON) so the 3D globe never enters the
 * entry chunk when composed by Vanguard Overview or Studio Dashboard.
 */

import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { LuGlobe } from 'react-icons/lu';
import { bridge } from '@midnite/studio-frame';
import type { CyberThreatSnapshotResult } from '@midnite/studio-shared';

import type { Live } from './use-overview-data';

const LazyCyberGlobeInner = lazy(() => import('./cyber-globe-inner'));

export type CyberattackGlobeWidgetProps = {
  /** Provided by Vanguard Overview (`useOverviewData().cyberThreats`). When omitted (Studio Dashboard), self-fetches. */
  live?: Live<CyberThreatSnapshotResult>;
  /** Controlled expanded modal state (when driven from an outer header button). */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** Triggered when an outer header button requests a live refresh. */
  refreshSignal?: number;
  /** Show inline refresh/expand controls in the footer (used in Studio Dashboard). */
  standalone?: boolean;
};

export function CyberattackGlobeWidget({
  live,
  expanded: controlledExpanded,
  onExpandedChange,
  refreshSignal = 0,
  standalone = false,
}: CyberattackGlobeWidgetProps) {
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = controlledExpanded ?? ownExpanded;
  const setExpanded = (next: boolean) => {
    if (controlledExpanded === undefined) setOwnExpanded(next);
    onExpandedChange?.(next);
  };

  const [ownResult, setOwnResult] = useState<CyberThreatSnapshotResult | null>(null);
  const [ownLoading, setOwnLoading] = useState(live === undefined);
  const [refreshing, setRefreshing] = useState(false);

  const loadStandalone = useCallback(async () => {
    const api = bridge()?.vanguard?.cyberThreats;
    if (!api) {
      setOwnLoading(false);
      return;
    }
    try {
      const res = await api.get();
      setOwnResult(res);
    } catch (error: unknown) {
      setOwnResult({
        ok: false,
        kind: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setOwnLoading(false);
    }
  }, []);

  useEffect(() => {
    if (live !== undefined) return undefined;
    void loadStandalone();
    const off = bridge()?.vanguard?.cyberThreats?.onChanged(() => {
      void loadStandalone();
    });
    return () => off?.();
  }, [live, loadStandalone]);

  const handleRefresh = useCallback(async () => {
    const api = bridge()?.vanguard?.cyberThreats;
    if (!api) {
      live?.retry();
      return;
    }
    setRefreshing(true);
    try {
      const res = await api.refresh();
      if (live === undefined) {
        setOwnResult(res);
      } else {
        live.retry();
      }
    } catch {
      live?.retry();
    } finally {
      setRefreshing(false);
    }
  }, [live]);

  useEffect(() => {
    if (refreshSignal > 0) {
      void handleRefresh();
    }
  }, [refreshSignal, handleRefresh]);

  const effectiveResult = live !== undefined ? live.data : ownResult;
  const loading = live !== undefined ? live.data === null && !live.error : ownLoading;

  return (
    <div data-globe-interactive className="h-full min-h-[260px] w-full overflow-hidden">
      <Suspense
        fallback={
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
            <LuGlobe aria-hidden className="h-6 w-6 text-primary/70" />
            <span>Initializing 3D hologram globe…</span>
          </div>
        }
      >
        <LazyCyberGlobeInner
          result={effectiveResult}
          loading={loading}
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          expanded={expanded}
          onExpandedChange={setExpanded}
          showInlineControls={standalone}
        />
      </Suspense>
    </div>
  );
}
