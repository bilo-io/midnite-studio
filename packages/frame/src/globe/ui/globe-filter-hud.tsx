/**
 * Search combobox + 4-dimension multi-select filter popover (Countries,
 * Continents, Hemispheres, Political Groupings) + removable active chip strip.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuCheck,
  LuGlobe,
  LuSearch,
  LuSlidersHorizontal,
  LuX,
} from 'react-icons/lu';
import {
  CONTINENT_IDS,
  HEMISPHERE_IDS,
  POLITICAL_BLOC_IDS,
  type ContinentId,
  type HemisphereId,
  type Iso2Code,
  type PoliticalBlocId,
} from '@midnite/studio-shared';

import { useFocusTrap } from '../../lib/use-focus-trap';
import {
  BLOC_LABELS,
  CONTINENT_LABELS,
  COUNTRY_BY_ISO2,
  COUNTRY_CATALOG,
  HEMISPHERE_LABELS,
  type CountryMeta,
} from '../core/country-catalog';
import {
  EMPTY_GLOBE_FILTERS,
  searchGlobeEntities,
  toggleInList,
  type GlobeFilterResult,
  type GlobeFilterState,
  type GlobeSearchMatch,
} from '../core/filter-engine';

type FilterTab = 'countries' | 'continents' | 'hemispheres' | 'blocs';

export type GlobeFilterHudProps = {
  filters: GlobeFilterState;
  filterResult: GlobeFilterResult;
  onChange: (next: GlobeFilterState) => void;
  onFocusCountry?: (country: CountryMeta) => void;
  compact?: boolean;
};

export function GlobeFilterHud({
  filters,
  filterResult,
  onChange,
  onFocusCountry,
  compact = false,
}: GlobeFilterHudProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<FilterTab>('blocs');
  const [countryQuery, setCountryQuery] = useState('');

  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useFocusTrap(popoverRef, popoverOpen);

  // Capture-phase LIFO Escape handler so closing a filter popover or search
  // dropdown inside an expanded GlobeTile modal never dismisses the modal too.
  useEffect(() => {
    if (!searchOpen && !popoverOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (searchOpen) setSearchOpen(false);
      else if (popoverOpen) setPopoverOpen(false);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [searchOpen, popoverOpen]);

  useEffect(() => {
    if (!searchOpen && !popoverOpen) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setSearchOpen(false);
        setPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [searchOpen, popoverOpen]);

  const searchMatches = useMemo(
    () => searchGlobeEntities(COUNTRY_CATALOG, filters.search, 10),
    [filters.search],
  );

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    const sorted = [...COUNTRY_CATALOG].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.iso2.toLowerCase().includes(q) ||
        c.aliases.some((alias) => alias.toLowerCase().includes(q)),
    );
  }, [countryQuery]);

  const handleSelectSearch = (match: GlobeSearchMatch) => {
    if (match.kind === 'country') {
      const meta = COUNTRY_BY_ISO2.get(match.iso2);
      const nextCountries = filters.countries.includes(match.iso2)
        ? filters.countries
        : [...filters.countries, match.iso2];
      onChange({ ...filters, search: '', countries: nextCountries });
      if (meta) onFocusCountry?.(meta);
    } else if (match.kind === 'continent') {
      onChange({
        ...filters,
        search: '',
        continents: toggleInList(filters.continents, match.id),
      });
    } else if (match.kind === 'hemisphere') {
      onChange({
        ...filters,
        search: '',
        hemispheres: toggleInList(filters.hemispheres, match.id),
      });
    } else if (match.kind === 'bloc') {
      onChange({
        ...filters,
        search: '',
        blocs: toggleInList(filters.blocs, match.id),
      });
    }
    setSearchOpen(false);
  };

  const toggleContinent = (id: ContinentId) =>
    onChange({ ...filters, continents: toggleInList(filters.continents, id) });
  const toggleHemisphere = (id: HemisphereId) =>
    onChange({ ...filters, hemispheres: toggleInList(filters.hemispheres, id) });
  const toggleBloc = (id: PoliticalBlocId) =>
    onChange({ ...filters, blocs: toggleInList(filters.blocs, id) });
  const toggleCountry = (iso2: Iso2Code) => {
    const nextCountries = toggleInList(filters.countries, iso2);
    onChange({ ...filters, countries: nextCountries });
    if (nextCountries.includes(iso2)) {
      const meta = COUNTRY_BY_ISO2.get(iso2);
      if (meta) onFocusCountry?.(meta);
    }
  };

  return (
    <div
      ref={rootRef}
      data-globe-interactive
      className="pointer-events-auto absolute left-2 right-2 top-2 z-popover flex flex-col gap-1.5"
    >
      <div className="flex items-center gap-1.5">
        {/* Search combobox */}
        <div className="relative min-w-0 flex-1 max-w-[230px]">
          <LuSearch
            aria-hidden
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            value={filters.search}
            aria-label="Search countries, continents, or blocs"
            data-testid="globe-search-input"
            placeholder={compact ? 'Search country, NATO, EU…' : 'Search countries, continents, blocs…'}
            onFocus={() => setSearchOpen(true)}
            onChange={(event) => {
              onChange({ ...filters, search: event.target.value });
              setSearchOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && searchMatches[0]) {
                event.preventDefault();
                handleSelectSearch(searchMatches[0]);
              }
            }}
            className="h-7 w-full rounded-md border border-border/80 bg-background/80 pl-7 pr-6 text-xs text-foreground placeholder:text-muted-foreground/80 shadow-sm backdrop-blur-md focus:border-primary focus:outline-none"
          />
          {filters.search ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onChange({ ...filters, search: '' })}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <LuX className="h-3 w-3" />
            </button>
          ) : null}

          {searchOpen && searchMatches.length > 0 ? (
            <div
              role="listbox"
              aria-label="Globe search results"
              className="absolute left-0 top-full z-popover mt-1 max-h-56 w-64 overflow-y-auto rounded-lg border border-border bg-popover/95 p-1 text-popover-foreground shadow-xl backdrop-blur-md"
            >
              {searchMatches.map((match) => (
                <button
                  key={`${match.kind}:${match.kind === 'country' ? match.iso2 : match.id}`}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => handleSelectSearch(match)}
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs transition-colors duration-150 hover:bg-accent"
                >
                  <span className="truncate font-medium text-foreground">{match.label}</span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">{match.subtitle}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Multi-select 4D Filter button */}
        <div className="relative">
          <button
            type="button"
            data-testid="globe-filter-button"
            aria-expanded={popoverOpen}
            aria-haspopup="dialog"
            onClick={() => {
              setPopoverOpen((prev) => !prev);
              setSearchOpen(false);
            }}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium shadow-sm backdrop-blur-md transition-colors duration-150 ${
              filterResult.activeCount > 0
                ? 'border-primary/70 bg-primary/15 text-foreground'
                : 'border-border/80 bg-background/80 text-foreground/90 hover:bg-accent/80'
            }`}
          >
            <LuSlidersHorizontal aria-hidden className="h-3.5 w-3.5" />
            <span>Filters</span>
            {filterResult.activeCount > 0 ? (
              <span
                data-testid="globe-filter-count"
                className="rounded-full bg-primary px-1.5 py-px font-mono text-[10px] leading-none text-primary-foreground"
              >
                {filterResult.activeCount}
              </span>
            ) : null}
          </button>

          {popoverOpen ? (
            <div
              ref={popoverRef}
              tabIndex={-1}
              role="dialog"
              aria-label="Globe region filters"
              data-testid="globe-filter-popover"
              className="absolute left-0 top-full z-popover mt-1 w-72 rounded-lg border border-border bg-popover/95 p-2 text-popover-foreground shadow-xl backdrop-blur-md focus:outline-none"
            >
              <div className="flex items-center justify-between gap-1 border-b border-border/70 pb-1.5">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-foreground">
                  <LuGlobe aria-hidden className="h-3.5 w-3.5 text-primary" />
                  <span>Filter regions</span>
                </div>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {filterResult.matched.size} matched
                </span>
              </div>

              {/* 4-dimension tabs */}
              <div className="mt-1.5 grid grid-cols-4 gap-1 rounded-md bg-muted/60 p-0.5 text-[10px]">
                {(
                  [
                    ['blocs', 'Blocs', filters.blocs.length],
                    ['continents', 'Continents', filters.continents.length],
                    ['hemispheres', 'Hemis', filters.hemispheres.length],
                    ['countries', 'Countries', filters.countries.length],
                  ] as const
                ).map(([tab, label, count]) => (
                  <button
                    key={tab}
                    type="button"
                    data-testid={`globe-filter-tab-${tab}`}
                    onClick={() => setActiveTab(tab)}
                    className={`rounded px-1.5 py-1 font-medium transition-colors duration-150 ${
                      activeTab === tab
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {label}
                    {count > 0 ? ` (${count})` : ''}
                  </button>
                ))}
              </div>

              {/* Tab body */}
              <div className="mt-2 max-h-48 overflow-y-auto pr-0.5">
                {activeTab === 'blocs' ? (
                  <div className="grid grid-cols-2 gap-1">
                    {POLITICAL_BLOC_IDS.map((id) => {
                      const active = filters.blocs.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          data-testid={`globe-filter-bloc-${id}`}
                          onClick={() => toggleBloc(id)}
                          className={`flex items-center justify-between rounded border px-2 py-1 text-left text-[11px] transition-colors duration-150 ${
                            active
                              ? 'border-primary/70 bg-primary/15 text-foreground'
                              : 'border-border/60 bg-background/50 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <span className="truncate">{BLOC_LABELS[id]}</span>
                          {active ? <LuCheck aria-hidden className="h-3 w-3 shrink-0 text-primary" /> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {activeTab === 'continents' ? (
                  <div className="space-y-1">
                    {CONTINENT_IDS.map((id) => {
                      const active = filters.continents.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          data-testid={`globe-filter-continent-${id}`}
                          onClick={() => toggleContinent(id)}
                          className={`flex w-full items-center justify-between rounded border px-2 py-1 text-left text-[11px] transition-colors duration-150 ${
                            active
                              ? 'border-primary/70 bg-primary/15 text-foreground'
                              : 'border-border/60 bg-background/50 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <span>{CONTINENT_LABELS[id]}</span>
                          {active ? <LuCheck aria-hidden className="h-3 w-3 shrink-0 text-primary" /> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {activeTab === 'hemispheres' ? (
                  <div className="grid grid-cols-2 gap-1">
                    {HEMISPHERE_IDS.map((id) => {
                      const active = filters.hemispheres.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          data-testid={`globe-filter-hemisphere-${id}`}
                          onClick={() => toggleHemisphere(id)}
                          className={`flex items-center justify-between rounded border px-2 py-1 text-left text-[11px] transition-colors duration-150 ${
                            active
                              ? 'border-primary/70 bg-primary/15 text-foreground'
                              : 'border-border/60 bg-background/50 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <span>{HEMISPHERE_LABELS[id]}</span>
                          {active ? <LuCheck aria-hidden className="h-3 w-3 shrink-0 text-primary" /> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {activeTab === 'countries' ? (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={countryQuery}
                      onChange={(e) => setCountryQuery(e.target.value)}
                      placeholder="Filter countries…"
                      aria-label="Filter country checkboxes"
                      className="h-6 w-full rounded border border-border bg-background px-2 text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                    />
                    <div className="space-y-0.5">
                      {filteredCountries.slice(0, 60).map((country) => {
                        const active = filters.countries.includes(country.iso2);
                        return (
                          <button
                            key={country.iso2}
                            type="button"
                            onClick={() => toggleCountry(country.iso2)}
                            className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors duration-150 ${
                              active
                                ? 'bg-primary/15 text-foreground'
                                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                            }`}
                          >
                            <span className="truncate">
                              {country.name}{' '}
                              <span className="font-mono text-[9px] text-muted-foreground">
                                {country.iso2}
                              </span>
                            </span>
                            {active ? <LuCheck aria-hidden className="h-3 w-3 shrink-0 text-primary" /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>

              {filterResult.activeCount > 0 ? (
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/70 pt-1.5">
                  <span className="text-[10px] text-muted-foreground">
                    Groups intersect (AND); pinned countries union
                  </span>
                  <button
                    type="button"
                    onClick={() => onChange(EMPTY_GLOBE_FILTERS)}
                    className="shrink-0 text-[10px] font-medium text-primary hover:underline"
                  >
                    Clear all
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Removable active filter chips strip */}
      {filterResult.activeCount > 0 ? (
        <div
          data-testid="globe-active-chips"
          className="flex flex-wrap items-center gap-1"
        >
          {filters.blocs.map((id) => (
            <FilterChip key={`b:${id}`} label={BLOC_LABELS[id]} onRemove={() => toggleBloc(id)} />
          ))}
          {filters.continents.map((id) => (
            <FilterChip
              key={`k:${id}`}
              label={CONTINENT_LABELS[id]}
              onRemove={() => toggleContinent(id)}
            />
          ))}
          {filters.hemispheres.map((id) => (
            <FilterChip
              key={`h:${id}`}
              label={`${HEMISPHERE_LABELS[id]} Hemi`}
              onRemove={() => toggleHemisphere(id)}
            />
          ))}
          {filters.countries.map((iso2) => (
            <FilterChip
              key={`c:${iso2}`}
              label={COUNTRY_BY_ISO2.get(iso2)?.name ?? iso2}
              onRemove={() => toggleCountry(iso2)}
            />
          ))}
          <span
            data-testid="globe-match-count"
            className="rounded-full bg-background/75 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground backdrop-blur-sm"
          >
            {filterResult.matched.size} countries
          </span>
          <button
            type="button"
            onClick={() => onChange(EMPTY_GLOBE_FILTERS)}
            className="rounded-full bg-background/75 px-1.5 py-0.5 text-[10px] font-medium text-primary backdrop-blur-sm hover:underline"
          >
            Clear all
          </button>
        </div>
      ) : null}
    </div>
  );
}

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-primary/50 bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground shadow-xs backdrop-blur-sm">
      <span>{label}</span>
      <button
        type="button"
        aria-label={`Remove ${label} filter`}
        onClick={onRemove}
        className="rounded-full p-px text-muted-foreground hover:text-foreground"
      >
        <LuX className="h-2.5 w-2.5" />
      </button>
    </span>
  );
}
