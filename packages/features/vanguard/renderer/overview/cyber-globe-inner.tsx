/**
 * Lazy-loaded inner body of `CyberattackGlobeWidget`.
 *
 * Isolating all value imports from `@midnite/studio-frame/globe` (and therefore
 * `three` and `countries-110m.json`) inside this module keeps them strictly
 * out of `packages/app`'s entry chunk!
 */

import { useMemo, useState } from 'react';
import {
  LuMaximize2,
  LuRefreshCw,
  LuShieldAlert,
} from 'react-icons/lu';
import {
  BLOC_LABELS,
  CONTINENT_LABELS,
  COUNTRY_BY_ISO2,
  COUNTRY_CATALOG,
  EMPTY_GLOBE_FILTERS,
  GlobeTile,
  HEMISPHERE_LABELS,
  evaluateGlobeFilters,
  type CountryMeta,
  type GlobeFilterState,
} from '@midnite/studio-frame/globe';
import type {
  CyberSourceStatus,
  CyberThreatSnapshot,
  CyberThreatSnapshotResult,
  GlobeAnnotation,
  Iso2Code,
} from '@midnite/studio-shared';

import {
  deriveCyberGlobeData,
  type CyberTimeWindow,
} from './cyber-globe-derive';
import { CyberGlobeDrawer } from './cyber-globe-drawer';
import { useCyberGlobeNotesStore } from './cyber-globe-store';
import { CyberGlobeTimeline } from './cyber-globe-timeline';
import { Ago, HOLD_WHEN_BLURRED } from './parts';

export type CyberGlobeInnerProps = {
  result: CyberThreatSnapshotResult | null;
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /** Render inline header controls when mounted standalone (e.g., Studio Dashboard). */
  showInlineControls?: boolean;
};

const SOURCE_DOT_CLASS: Record<CyberSourceStatus['status'], string> = {
  ok: 'bg-emerald-500',
  cached: 'bg-amber-400',
  'rate-limited': 'bg-amber-400',
  error: 'bg-rose-500/70',
  blocked: 'bg-muted-foreground/50',
};

export function CyberGlobeInner({
  result,
  loading,
  refreshing,
  onRefresh,
  expanded,
  onExpandedChange,
  showInlineControls = false,
}: CyberGlobeInnerProps) {
  const [filters, setFilters] = useState<GlobeFilterState>(EMPTY_GLOBE_FILTERS);
  const [window, setWindow] = useState<CyberTimeWindow>('14d');
  const [pinnedDate, setPinnedDate] = useState<string | null>(null);
  const [activeCountry, setActiveCountry] = useState<Iso2Code | null>(null);

  const userNotes = useCyberGlobeNotesStore((s) => s.notes);

  const snapshot: CyberThreatSnapshot | null = result
    ? result.ok
      ? result.snapshot
      : (result.cached ?? null)
    : null;

  const filterResult = useMemo(
    () => evaluateGlobeFilters(COUNTRY_CATALOG, filters),
    [filters],
  );

  const referenceNowMs = snapshot?.fetchedAt && snapshot.fetchedAt > 0 ? snapshot.fetchedAt : Date.now();

  const derived = useMemo(
    () =>
      deriveCyberGlobeData(
        snapshot?.incidents ?? [],
        window,
        pinnedDate,
        filterResult.filterActive ? filterResult.matched : null,
        referenceNowMs,
        expanded ? 16 : 8,
      ),
    [snapshot?.incidents, window, pinnedDate, filterResult, referenceNowMs, expanded],
  );

  // Merge hotspot annotations + persisted user annotations
  const annotations = useMemo<GlobeAnnotation[]>(() => {
    const userPins: GlobeAnnotation[] = userNotes.map((note) => ({
      id: note.id,
      countryIso2: note.countryIso2,
      label: note.text.slice(0, 28),
      detail: note.text,
      tone: 'user',
      priority: 10_000,
    }));
    return [...userPins, ...derived.hotspotAnnotations];
  }, [userNotes, derived.hotspotAnnotations]);

  const activeMeta: CountryMeta | null = activeCountry
    ? (COUNTRY_BY_ISO2.get(activeCountry) ?? null)
    : null;

  const banner = useMemo(() => {
    if (result && !result.ok && result.kind === 'blocked') {
      return (
        <div
          role="status"
          data-testid="cyber-blocked-banner"
          className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/60 px-2.5 py-1 text-[11px] text-muted-foreground"
        >
          <span>Threat-intel feeds are paused in Settings ▸ Privacy. Globe &amp; notes remain interactive.</span>
        </div>
      );
    }
    if (result && !result.ok && result.kind === 'error' && !snapshot) {
      return (
        <div
          role="status"
          data-testid="cyber-offline-banner"
          className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-foreground"
        >
          <span>Live threat feeds unavailable.</span>
          <button
            type="button"
            onClick={onRefresh}
            className="font-medium text-primary hover:underline"
          >
            Retry
          </button>
        </div>
      );
    }
    if (snapshot?.stale) {
      return (
        <div
          role="status"
          data-testid="cyber-stale-banner"
          className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-foreground"
        >
          <span>
            Offline · showing cached data from <Ago at={snapshot.fetchedAt} />
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="font-medium text-primary hover:underline"
          >
            Retry
          </button>
        </div>
      );
    }
    if (loading && !snapshot) {
      return (
        <div
          role="status"
          className="flex items-center gap-1.5 border-b border-border/60 bg-background/60 px-2.5 py-1 text-[11px] text-muted-foreground"
        >
          <LuRefreshCw aria-hidden className={`h-3 w-3 animate-spin ${HOLD_WHEN_BLURRED}`} />
          <span>Loading global threat feeds…</span>
        </div>
      );
    }
    return null;
  }, [result, snapshot, loading, onRefresh]);

  const legend = (
    <div className="flex items-center gap-1.5 rounded-md border border-border/70 bg-background/75 px-2 py-1 text-[10px] text-muted-foreground shadow-xs backdrop-blur-md">
      <span className="tabular-nums">0</span>
      <span
        aria-hidden
        className="h-1.5 w-16 rounded-full bg-gradient-to-r from-cyan-500 via-amber-500 via-65% to-rose-500"
      />
      <span className="tabular-nums font-medium text-foreground">{derived.maxCountryCount}</span>
      <span className="hidden sm:inline">· {window}</span>
    </div>
  );

  const modalHeaderExtra = (
    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
      {snapshot && snapshot.fetchedAt > 0 ? (
        <span>
          {snapshot.stale ? 'Cached ' : 'Updated '}
          <Ago at={snapshot.fetchedAt} />
        </span>
      ) : null}
      <button
        type="button"
        onClick={onRefresh}
        disabled={refreshing}
        aria-label="Refresh cyberattack feeds"
        className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-xs text-foreground transition-colors duration-150 hover:bg-accent disabled:opacity-50"
      >
        <LuRefreshCw
          aria-hidden
          className={`h-3 w-3 ${refreshing ? `animate-spin ${HOLD_WHEN_BLURRED}` : ''}`}
        />
        <span>Refresh</span>
      </button>
    </div>
  );

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        {(snapshot?.sources ?? []).map((src) => (
          <span
            key={src.id}
            title={`${src.name}: ${src.status} (${src.itemCount} items)${src.error ? ` — ${src.error}` : ''}`}
            className="inline-flex items-center gap-1"
          >
            <span
              aria-hidden
              className={`h-1.5 w-1.5 rounded-full ${SOURCE_DOT_CLASS[src.status]}`}
            />
            <span>{src.name}</span>
          </span>
        ))}
        {(snapshot?.sources.length ?? 0) === 0 ? (
          <span>Sources: Ransomware.live, GDELT, The Record, THN, BleepingComputer, CISA</span>
        ) : null}
      </div>

      {showInlineControls ? (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="Refresh cyberattack feeds"
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <LuRefreshCw
              className={`h-3 w-3 ${refreshing ? `animate-spin ${HOLD_WHEN_BLURRED}` : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={() => onExpandedChange(true)}
            aria-label="Expand Global Cyberattack Map"
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <LuMaximize2 className="h-3 w-3" />
          </button>
        </div>
      ) : null}
    </div>
  );

  return (
    <GlobeTile
      title="Global Cyberattack Map"
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      modalHeaderExtra={modalHeaderExtra}
      banner={banner}
      filters={filters}
      onFiltersChange={setFilters}
      countryStyles={derived.countryStyles}
      annotations={annotations}
      activeCountry={activeCountry}
      onSelectCountry={(meta) => setActiveCountry(meta?.iso2 ?? null)}
      legend={legend}
      renderTooltipExtra={(country) => {
        const stats = derived.byCountry.get(country.iso2);
        const count = stats?.count ?? 0;
        const topGroup = stats?.threatGroups[0]?.name;
        const headline = stats?.incidents[0]?.title;
        return (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                <LuShieldAlert
                  aria-hidden
                  className={`h-3 w-3 ${count > 0 ? 'text-rose-500' : 'text-muted-foreground'}`}
                />
                {count} {count === 1 ? 'cyberattack' : 'cyberattacks'}
              </span>
              <span className="text-[10px] text-muted-foreground">
                {pinnedDate ?? window}
              </span>
            </div>
            {topGroup ? (
              <div className="text-[10px] text-rose-600 dark:text-rose-400">
                Top group: {topGroup}
              </div>
            ) : null}
            {headline ? (
              <div className="line-clamp-2 text-[10px] text-muted-foreground">{headline}</div>
            ) : null}
          </div>
        );
      }}
      inspectorDrawer={
        activeMeta ? (
          <CyberGlobeDrawer
            country={activeMeta}
            continentLabel={CONTINENT_LABELS[activeMeta.continent]}
            hemisphereSummary={activeMeta.hemispheres.map((h) => HEMISPHERE_LABELS[h][0]).join(' · ')}
            blocLabels={activeMeta.blocs.map((b) => BLOC_LABELS[b])}
            stats={derived.byCountry.get(activeMeta.iso2) ?? null}
            pinnedDate={pinnedDate}
            onPinDate={setPinnedDate}
            onClose={() => setActiveCountry(null)}
          />
        ) : null
      }
      bottomDock={
        <CyberGlobeTimeline
          window={window}
          onWindowChange={setWindow}
          byDate={derived.byDate}
          maxDailyCount={derived.maxDailyCount}
          pinnedDate={pinnedDate}
          onPinDate={setPinnedDate}
          totalIncidents={derived.totalIncidents}
          activeCountryCount={derived.activeCountryCount}
        />
      }
      footer={footer}
    />
  );
}

export default CyberGlobeInner;
