/**
 * Pure derivations for the Global Cyberattack Map tile:
 * - Date-window slicing (`24h`, `7d`, `14d`, `30d`) and single-day UTC pinning
 * - Geo-filter-scoped daily buckets for the interactive timeline scrubber
 * - Per-country incident aggregation, log-scaled heat intensities, and hotspot pins
 */

import type {
  CyberIncident,
  CyberIncidentCategory,
  GlobeAnnotation,
  Iso2Code,
} from '@midnite/studio-shared';
import type { CountryHighlightStyle } from '@midnite/studio-frame/globe';

export const TIME_WINDOWS = ['24h', '7d', '14d', '30d'] as const;
export type CyberTimeWindow = (typeof TIME_WINDOWS)[number];

export const TIME_WINDOW_DAYS: Readonly<Record<CyberTimeWindow, number>> = {
  '24h': 1,
  '7d': 7,
  '14d': 14,
  '30d': 30,
};

export const CATEGORY_LABELS: Readonly<Record<CyberIncidentCategory, string>> = {
  ransomware: 'Ransomware',
  breach: 'Data Breach',
  apt: 'APT / Espionage',
  ddos: 'DDoS',
  vulnerability: 'Vulnerability',
  other: 'Incident',
};

export type DailyBucket = {
  /** UTC date `YYYY-MM-DD`. */
  date: string;
  /** Short readable label e.g. `Dec 22`. */
  label: string;
  count: number;
  countryCount: number;
};

export type CountryAttackStats = {
  iso2: Iso2Code;
  count: number;
  intensity: number;
  incidents: CyberIncident[];
  categories: Partial<Record<CyberIncidentCategory, number>>;
  threatGroups: { name: string; count: number }[];
  byDate: DailyBucket[];
};

export type CyberGlobeDerived = {
  byCountry: Map<Iso2Code, CountryAttackStats>;
  byDate: DailyBucket[];
  maxCountryCount: number;
  maxDailyCount: number;
  totalIncidents: number;
  activeCountryCount: number;
  countryStyles: Partial<Record<Iso2Code, CountryHighlightStyle>>;
  hotspotAnnotations: GlobeAnnotation[];
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatUtcDayShort(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const monthIdx = Number.parseInt(parts[1]!, 10) - 1;
  const day = Number.parseInt(parts[2]!, 10);
  const month = MONTHS[monthIdx];
  if (!month || !Number.isFinite(day)) return dateStr;
  return `${month} ${day}`;
}

export function isSafeHttpsUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  try {
    return new URL(raw).protocol === 'https:';
  } catch {
    return false;
  }
}

function buildWindowDates(nowMs: number, days: number): string[] {
  const out: string[] = [];
  const endDayUtc = new Date(nowMs);
  endDayUtc.setUTCHours(0, 0, 0, 0);
  const startMs = endDayUtc.getTime() - (days - 1) * 24 * 60 * 60 * 1000;
  for (let i = 0; i < days; i++) {
    const d = new Date(startMs + i * 24 * 60 * 60 * 1000);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export function deriveCyberGlobeData(
  incidents: readonly CyberIncident[],
  window: CyberTimeWindow,
  pinnedDate: string | null,
  matchingCountries: ReadonlySet<Iso2Code> | null,
  nowMs: number,
  maxHotspotPins = 8,
): CyberGlobeDerived {
  const days = TIME_WINDOW_DAYS[window];
  const dateKeys = buildWindowDates(nowMs, days);
  const dateSet = new Set(dateKeys);

  // Filter incidents inside the chosen time window and (for timeline) active geo filter.
  const inWindow = incidents.filter((inc) => dateSet.has(inc.date));
  const geoScoped = matchingCountries
    ? inWindow.filter((inc) => matchingCountries.has(inc.countryIso2))
    : inWindow;

  // Build daily timeline buckets scoped to active geographic filters.
  const dailyMap = new Map<string, { count: number; countries: Set<Iso2Code> }>();
  for (const key of dateKeys) {
    dailyMap.set(key, { count: 0, countries: new Set() });
  }
  for (const inc of geoScoped) {
    const bucket = dailyMap.get(inc.date);
    if (!bucket) continue;
    bucket.count += 1;
    bucket.countries.add(inc.countryIso2);
  }
  let maxDailyCount = 0;
  const byDate: DailyBucket[] = dateKeys.map((date) => {
    const entry = dailyMap.get(date)!;
    if (entry.count > maxDailyCount) maxDailyCount = entry.count;
    return {
      date,
      label: formatUtcDayShort(date),
      count: entry.count,
      countryCount: entry.countries.size,
    };
  });

  // Active incidents for map & country breakdown (pinned UTC day if selected).
  const activeIncidents =
    pinnedDate && dateSet.has(pinnedDate)
      ? inWindow.filter((inc) => inc.date === pinnedDate)
      : inWindow;

  // Group all in-window incidents per country for country sparkline, and active slice for counts.
  const inWindowByCountry = new Map<Iso2Code, CyberIncident[]>();
  for (const inc of inWindow) {
    const list = inWindowByCountry.get(inc.countryIso2);
    if (list) list.push(inc);
    else inWindowByCountry.set(inc.countryIso2, [inc]);
  }

  const activeByCountry = new Map<Iso2Code, CyberIncident[]>();
  for (const inc of activeIncidents) {
    const list = activeByCountry.get(inc.countryIso2);
    if (list) list.push(inc);
    else activeByCountry.set(inc.countryIso2, [inc]);
  }

  let maxCountryCount = 0;
  for (const list of activeByCountry.values()) {
    if (list.length > maxCountryCount) maxCountryCount = list.length;
  }

  const byCountry = new Map<Iso2Code, CountryAttackStats>();
  const countryStyles: Partial<Record<Iso2Code, CountryHighlightStyle>> = {};
  const allCountries = new Set<Iso2Code>([
    ...inWindowByCountry.keys(),
    ...activeByCountry.keys(),
  ]);

  for (const iso2 of allCountries) {
    const list = [...(activeByCountry.get(iso2) ?? [])].sort(
      (a, b) => b.publishedAt - a.publishedAt,
    );
    const count = list.length;
    const intensity =
      count === 0 || maxCountryCount === 0
        ? 0
        : Math.log1p(count) / Math.log1p(maxCountryCount);

    const categories: Partial<Record<CyberIncidentCategory, number>> = {};
    const groupCounts = new Map<string, number>();
    for (const inc of list) {
      categories[inc.category] = (categories[inc.category] ?? 0) + 1;
      if (inc.threatGroup) {
        groupCounts.set(inc.threatGroup, (groupCounts.get(inc.threatGroup) ?? 0) + 1);
      }
    }
    const threatGroups = [...groupCounts.entries()]
      .map(([name, c]) => ({ name, count: c }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    // Per-country daily sparkline across the full window (so clicking any day works in the drawer).
    const cDayCounts = new Map<string, number>();
    for (const inc of inWindowByCountry.get(iso2) ?? []) {
      cDayCounts.set(inc.date, (cDayCounts.get(inc.date) ?? 0) + 1);
    }
    const countryByDate: DailyBucket[] = dateKeys.map((date) => {
      const c = cDayCounts.get(date) ?? 0;
      return {
        date,
        label: formatUtcDayShort(date),
        count: c,
        countryCount: c > 0 ? 1 : 0,
      };
    });

    byCountry.set(iso2, {
      iso2,
      count,
      intensity,
      incidents: list,
      categories,
      threatGroups,
      byDate: countryByDate,
    });

    if (count > 0) {
      countryStyles[iso2] = {
        intensity,
        pulse: intensity >= 0.72,
      };
    }
  }

  // Scoped totals respect active geographic filter too.
  const scopedActive = matchingCountries
    ? activeIncidents.filter((inc) => matchingCountries.has(inc.countryIso2))
    : activeIncidents;
  const scopedCountrySet = new Set(scopedActive.map((inc) => inc.countryIso2));

  // Top hotspot annotations (respecting active geographic filter)
  const rankedHotspots = [...byCountry.values()]
    .filter((st) => st.count > 0 && (!matchingCountries || matchingCountries.has(st.iso2)))
    .sort((a, b) => b.count - a.count || a.iso2.localeCompare(b.iso2))
    .slice(0, maxHotspotPins);

  const hotspotAnnotations: GlobeAnnotation[] = rankedHotspots.map((st) => ({
    id: `hotspot:${st.iso2}`,
    countryIso2: st.iso2,
    label: `${st.iso2} · ${st.count}`,
    detail: st.incidents[0]?.title,
    tone: st.intensity >= 0.75 ? 'danger' : st.intensity >= 0.45 ? 'warn' : 'accent',
    priority: st.count,
  }));

  return {
    byCountry,
    byDate,
    maxCountryCount,
    maxDailyCount,
    totalIncidents: scopedActive.length,
    activeCountryCount: scopedCountrySet.size,
    countryStyles,
    hotspotAnnotations,
  };
}
