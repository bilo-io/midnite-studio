import type { SecurityFindingSeverity, SecurityFindingStatus, VanguardTab } from '@midnite/studio-shared';
import { memo, useState, type ComponentType, type ReactNode } from 'react';
import {
  LuArchive,
  LuArrowRight,
  LuCircleX,
  LuGlobe,
  LuHourglass,
  LuPause,
  LuPower,
  LuRadar,
  LuRefreshCw,
  LuScanSearch,
  LuShieldAlert,
  LuShieldCheck,
  LuShieldQuestion,
  LuShieldX,
} from 'react-icons/lu';

import { useVanguardUi, type FindingsSeed } from '../vanguard-ui-store';
import {
  nextToExpire,
  POSTURE_RULES,
  SEVERITY_ORDER,
  type ConnectionsSummary,
  type FindingsSummary,
  type Posture,
  type PostureLevel,
  type SensorHealth,
  type SensorsSummary,
  type SeverityCount,
} from './overview-derive';
import {
  Ago,
  CountUp,
  HOLD_WHEN_BLURRED,
  plural,
  PulseDot,
  SegmentBar,
  SEVERITY_LOOK,
  SeverityRing,
  Shimmer,
  useGrown,
  WidgetEmpty,
  WidgetError,
  WidgetShimmer,
  type Tone,
} from './parts';
import type { Live } from './use-overview-data';
import type { VanguardConnectionsResponse, VanguardMalwareStatus, VanguardResponseStateResponse } from '@midnite/studio-shared';

const ROW = 'rounded-md text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const openFindings = (seed: FindingsSeed): void => useVanguardUi.getState().openFindings(seed);
const openTab = (tab: VanguardTab): void => useVanguardUi.getState().setTab(tab);

/** error, then skeleton, then the widget: a failed read never shimmers on as if it were still asking. */
function Loaded<T>({ live, what, children }: { live: Pick<Live<unknown>, 'error' | 'retry'> & { data: T | null }; what: string; children: (data: T) => ReactNode }) {
  if (live.data !== null) return <>{children(live.data)}</>;
  return live.error ? <WidgetError what={what} onRetry={live.retry} /> : <WidgetShimmer label={`Reading ${what}…`} />;
}
type FindingsLive = { data: FindingsSummary | null; error: boolean; retry: () => void };

function SeverityMark({ severity }: { severity: SecurityFindingSeverity }) {
  const { icon: Icon, text } = SEVERITY_LOOK[severity];
  return <Icon aria-hidden className={`h-3.5 w-3.5 shrink-0 ${text}`} />;
}

// --- Posture ------------------------------------------------------------------------------------------

export const POSTURE_LOOK: Record<PostureLevel, { icon: ComponentType<{ className?: string }>; badge: string; ring: string; tile: string; wash: string }> = {
  red: { icon: LuShieldX, badge: 'bg-red-600 text-white', ring: 'bg-red-600', tile: '!border-red-600/60', wash: 'from-red-600/15' },
  amber: { icon: LuShieldAlert, badge: 'bg-amber-400 text-black', ring: 'bg-amber-400', tile: '!border-amber-500/60', wash: 'from-amber-400/15' },
  green: { icon: LuShieldCheck, badge: 'bg-emerald-600 text-white', ring: 'bg-emerald-500', tile: '!border-emerald-500/50', wash: 'from-emerald-500/15' },
  unknown: { icon: LuShieldQuestion, badge: 'bg-muted-foreground/70 text-background', ring: 'bg-muted-foreground', tile: '', wash: 'from-muted' },
};

export const PostureWidget = memo(function PostureWidget({ posture }: { posture: Posture | null }) {
  if (posture === null) return <WidgetShimmer label="Working out the posture…" />;
  const { icon: Icon, badge, ring, wash } = POSTURE_LOOK[posture.level];
  const label = POSTURE_RULES.find((r) => r.level === posture.level)?.label ?? '';
  const urgent = posture.level === 'red' || posture.level === 'amber';
  return (
    <div className={`-m-3 flex min-h-[calc(100%+1.5rem)] flex-col gap-3 bg-gradient-to-br ${wash} to-transparent p-4`}>
      <div className="flex items-center gap-4">
        <span className="relative flex h-16 w-16 shrink-0 items-center justify-center">
          {urgent ? <span aria-hidden className={`absolute inset-1 animate-halo-breathe rounded-full ${ring} ${HOLD_WHEN_BLURRED}`} /> : null}
          <span className={`relative flex h-14 w-14 items-center justify-center rounded-full shadow-lg ${badge}`}>
            <Icon aria-hidden className="h-8 w-8" />
          </span>
        </span>
        <p className="text-3xl font-extrabold leading-tight tracking-tight" data-posture={posture.level}>
          {label}
        </p>
      </div>
      <ul aria-label="Why" className="flex flex-col gap-0.5">
        {posture.reasons.map(({ text, target }) => (
          <li key={text}>
            {target ? (
              <button
                type="button"
                onClick={() => (target.tab === 'findings' ? openFindings(target.seed) : openTab('sensors'))}
                className={`group flex w-full items-center gap-2 px-2 py-1 text-sm font-medium ${ROW}`}
              >
                <span className="flex-1">{text}</span>
                <LuArrowRight aria-hidden className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </button>
            ) : (
              <span className="block px-2 py-1 text-sm font-medium">{text}</span>
            )}
          </li>
        ))}
      </ul>
      <details className="mt-auto text-[11px] text-muted-foreground">
        <summary className="w-fit cursor-pointer rounded hover:text-foreground">How this is decided</summary>
        <p className="mt-1.5">The first rule that fits, from the top:</p>
        <ol className="mt-1 flex flex-col gap-1">
          {POSTURE_RULES.map((r) => (
            <li key={r.level} className={r.level === posture.level ? 'text-foreground' : ''}>
              <span className="font-semibold">{r.label}.</span> {r.rule}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
});

// --- Findings -----------------------------------------------------------------------------------------

const NOTHING_OPEN = <WidgetEmpty good icon={LuShieldCheck} title="Nothing open" body="No finding is waiting for a decision." />;

export const SeverityWidget = memo(function SeverityWidget({ live }: { live: FindingsLive }) {
  const [active, setActive] = useState<SecurityFindingSeverity | null>(null);
  return (
    <Loaded live={live} what="the findings">
      {(summary) =>
        summary.open === 0 ? (
          NOTHING_OPEN
        ) : (
          <div className="flex h-full flex-wrap items-center justify-center gap-x-4 gap-y-3">
            <div className="flex w-36 shrink-0 justify-center">
              <SeverityRing counts={summary.bySeverity} active={active} onHover={setActive}>
                <CountUp value={summary.open} className="text-3xl" />
                <span className="text-[11px] text-muted-foreground">open</span>
              </SeverityRing>
            </div>
            <ul aria-label="Open findings by severity" className="flex min-w-32 flex-1 flex-col gap-0.5">
              {SEVERITY_ORDER.map((severity) => {
                const n = summary.bySeverity[severity];
                return (
                  <li key={severity}>
                    <button
                      type="button"
                      disabled={n === 0}
                      onMouseEnter={() => setActive(n > 0 ? severity : null)}
                      onMouseLeave={() => setActive(null)}
                      onClick={() => openFindings({ severity })}
                      className={`flex w-full items-center gap-2 px-2 py-1 text-xs disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent ${active === severity ? 'bg-accent' : ''} ${ROW}`}
                    >
                      <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-sm ${SEVERITY_LOOK[severity].fill}`} />
                      <SeverityMark severity={severity} />
                      <span className="flex-1">{SEVERITY_LOOK[severity].label}</span>
                      <span className="text-sm font-bold tabular-nums">{n.toLocaleString()}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )
      }
    </Loaded>
  );
});

export const UrgentWidget = memo(function UrgentWidget({ live }: { live: FindingsLive }) {
  return (
    <Loaded live={live} what="the findings">
      {(summary) => {
        const all = summary.bySeverity.critical + summary.bySeverity.high;
        if (all === 0) return <WidgetEmpty good icon={LuShieldCheck} title="Nothing critical or high" body="New ones appear here first." />;
        const more = all - summary.urgent.length;
        return (
          <ul aria-label="Newest critical and high findings" className="flex flex-col gap-1.5">
            {summary.urgent.map((finding) => {
              const critical = finding.severity === 'critical';
              return (
                <li key={finding.id}>
                  <button
                    type="button"
                    onClick={() => openFindings({ findingId: finding.id })}
                    className={`flex w-full items-center gap-2.5 border px-2.5 py-1.5 ${critical ? 'border-red-600/40 bg-red-600/5' : 'border-border'} ${ROW}`}
                  >
                    <PulseDot tone={critical ? 'red' : 'amber'} pulse={critical} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold">{finding.title}</span>
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <SeverityMark severity={finding.severity} />
                        {SEVERITY_LOOK[finding.severity].label} · {finding.category} · first seen <Ago at={finding.firstSeen} />
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            {more > 0 ? <li className="px-2.5 text-[11px] text-muted-foreground">and {more.toLocaleString()} more in Findings</li> : null}
          </ul>
        );
      }}
    </Loaded>
  );
});

const severitySegments = (counts: SeverityCount) =>
  SEVERITY_ORDER.map((severity) => ({ key: severity, label: SEVERITY_LOOK[severity].label, value: counts[severity], fill: SEVERITY_LOOK[severity].fill }));

const inWords = (counts: SeverityCount): string =>
  SEVERITY_ORDER.filter((s) => counts[s] > 0)
    .map((s) => `${counts[s]} ${s}`)
    .join(', ');

export const CategoriesWidget = memo(function CategoriesWidget({ live }: { live: FindingsLive }) {
  return (
    <Loaded live={live} what="the findings">
      {(summary) => {
        const most = summary.byCategory[0]?.total ?? 0;
        if (most === 0) return NOTHING_OPEN;
        const present = SEVERITY_ORDER.filter((s) => summary.bySeverity[s] > 0);
        return (
          <div className="flex flex-col gap-2">
            <ul aria-hidden className="flex flex-wrap gap-x-3 gap-y-1 px-1.5 text-[11px] text-muted-foreground">
              {present.map((s) => (
                <li key={s} className="flex items-center gap-1">
                  <span className={`h-2 w-2 rounded-sm ${SEVERITY_LOOK[s].fill}`} />
                  {SEVERITY_LOOK[s].label}
                </li>
              ))}
            </ul>
            <ul aria-label="Open findings by category" className="flex flex-col gap-0.5">
              {summary.byCategory.map(({ category, total, bySeverity }) => (
                <li key={category}>
                  <button
                    type="button"
                    aria-label={`${category}: ${total} open (${inWords(bySeverity)})`}
                    title={`${category}: ${inWords(bySeverity)}`}
                    onClick={() => openFindings({ category })}
                    className={`grid w-full grid-cols-[6.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 px-1.5 py-1 text-xs ${ROW}`}
                  >
                    <span className="truncate">{category}</span>
                    <SegmentBar segments={severitySegments(bySeverity)} scale={total / most} className="h-2.5" />
                    <span className="text-right text-sm font-bold tabular-nums">{total.toLocaleString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      }}
    </Loaded>
  );
});

const dayLabel = (day: number): string => new Date(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export const FirstSeenWidget = memo(function FirstSeenWidget({ live }: { live: FindingsLive }) {
  const grown = useGrown();
  const [over, setOver] = useState<number | null>(null);
  return (
    <Loaded live={live} what="the findings">
      {({ firstSeen }) => {
        const total = firstSeen.reduce((sum, d) => sum + d.count, 0);
        if (total === 0) return <WidgetEmpty good icon={LuShieldCheck} title="Nothing new in 14 days" />;
        const most = Math.max(...firstSeen.map((d) => d.count));
        const read = firstSeen.find((d) => d.day === over);
        return (
          <div className="flex h-full min-h-32 flex-col gap-2">
            <p className="flex items-baseline gap-2">
              <CountUp value={read?.count ?? total} className="text-3xl" />
              <span className="text-xs text-muted-foreground">{read ? `first seen on ${dayLabel(read.day)}` : 'first seen in 14 days'}</span>
            </p>
            <div aria-hidden className="flex min-h-0 flex-1 items-stretch gap-0.5 border-b border-border" onMouseLeave={() => setOver(null)}>
              {firstSeen.map(({ day, count }) => (
                <div key={day} data-day-count={count} onMouseEnter={() => setOver(day)} className="flex flex-1 items-end justify-center">
                  <div
                    className={`w-full max-w-6 rounded-t bg-indigo-500 transition-[height,opacity] duration-700 ease-out ${over !== null && over !== day ? 'opacity-40' : ''}`}
                    style={{ height: grown ? `${(count / most) * 100}%` : '0%', minHeight: count > 0 ? 3 : 0 }}
                  />
                </div>
              ))}
            </div>
            <p aria-hidden className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
              <span>{dayLabel(firstSeen[0]?.day ?? 0)}</span>
              <span>busiest day: {most.toLocaleString()}</span>
              <span>today</span>
            </p>
            <table className="sr-only">
              <caption>Findings by the day they were first seen</caption>
              <tbody>
                {firstSeen.map(({ day, count }) => (
                  <tr key={day}>
                    <th scope="row">{dayLabel(day)}</th>
                    <td>{count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }}
    </Loaded>
  );
});

const STATUS_LOOK: readonly { status: SecurityFindingStatus; label: string; fill: string }[] = [
  { status: 'open', label: 'Open', fill: 'bg-indigo-500' },
  { status: 'acknowledged', label: 'Acknowledged', fill: 'bg-indigo-500/45' },
  { status: 'resolved', label: 'Resolved', fill: 'bg-emerald-500' },
  { status: 'muted', label: 'Muted', fill: 'bg-muted-foreground/40' },
];

export const TriageWidget = memo(function TriageWidget({ live }: { live: FindingsLive }) {
  return (
    <Loaded live={live} what="the findings">
      {({ byStatus, total }) =>
        total === 0 ? (
          <p className="text-xs text-muted-foreground">No finding has been recorded yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            <SegmentBar segments={STATUS_LOOK.map(({ status, label, fill }) => ({ key: status, label, value: byStatus[status], fill }))} className="h-2.5" />
            <ul aria-label="Findings by status" className="grid grid-cols-2 gap-x-2">
              {STATUS_LOOK.map(({ status, label, fill }) => (
                <li key={status}>
                  <button type="button" onClick={() => openFindings({ status })} className={`flex w-full items-center gap-1.5 px-1 py-0.5 text-[11px] ${ROW}`}>
                    <span aria-hidden className={`h-2 w-2 shrink-0 rounded-sm ${fill}`} />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <span className="font-bold tabular-nums">{byStatus[status].toLocaleString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      }
    </Loaded>
  );
});

// --- Sensors, scan, quarantine ------------------------------------------------------------------------

const HEALTH: Record<SensorHealth, { label: string; tone: Tone; icon: ComponentType<{ className?: string }> }> = {
  failing: { label: 'Failing', tone: 'red', icon: LuCircleX },
  running: { label: 'Running', tone: 'green', icon: LuRefreshCw },
  ready: { label: 'Watching', tone: 'green', icon: LuShieldCheck },
  paused: { label: 'Paused', tone: 'neutral', icon: LuPause },
  off: { label: 'Off', tone: 'neutral', icon: LuPower },
};

export const SensorsWidget = memo(function SensorsWidget({ live }: { live: { data: SensorsSummary | null; error: boolean; retry: () => void } }) {
  return (
    <Loaded live={live} what="the sensors">
      {(summary) =>
        summary.rows.length === 0 ? (
          <WidgetEmpty icon={LuRadar} title="No sensors yet" body="They register once Guardian has started them." />
        ) : (
          <div className="flex flex-col gap-2">
            {summary.paused ? (
              <p role="status" className="flex items-center gap-2 rounded-md border border-dashed border-border bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                <LuPause aria-hidden className="h-3.5 w-3.5 shrink-0" />
                Sensors are paused, so nothing new is being recorded. Switch them on in Settings ▸ Guardian.
              </p>
            ) : (
              <p className="flex items-baseline gap-2">
                <CountUp value={summary.watching} className="text-3xl" />
                <span className="text-xs text-muted-foreground">of {summary.rows.length} watching</span>
              </p>
            )}
            <ul aria-label="Sensors" className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-1.5">
              {summary.rows.map(({ sensor, health }) => {
                const { label, tone, icon: Icon } = HEALTH[health];
                const quiet = health === 'paused' || health === 'off';
                return (
                  <li key={sensor.id}>
                    <button
                      type="button"
                      onClick={() => openTab('sensors')}
                      className={`relative flex h-full w-full flex-col gap-0.5 overflow-hidden border px-2.5 py-1.5 ${health === 'failing' ? 'border-red-600/50 bg-red-600/5' : 'border-border'} ${ROW}`}
                    >
                      <span className="flex items-center gap-2">
                        <PulseDot tone={tone} pulse={health === 'failing' || health === 'running'} />
                        <span className={`min-w-0 flex-1 truncate text-xs font-semibold ${quiet ? 'text-muted-foreground' : ''}`}>{sensor.label}</span>
                      </span>
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Icon aria-hidden className={`h-3 w-3 shrink-0 ${health === 'running' ? `animate-spin ${HOLD_WHEN_BLURRED}` : ''}`} />
                        {label}
                        {sensor.lastRunAt !== null && health !== 'running' ? (
                          <span className="truncate">
                            {' '}
                            · ran <Ago at={sensor.lastRunAt} />
                          </span>
                        ) : null}
                      </span>
                      {health === 'failing' && sensor.error ? <span className="line-clamp-2 text-[11px] text-destructive">{sensor.error}</span> : null}
                      {health === 'running' ? <Shimmer className="absolute inset-x-0 bottom-0 h-0.5 !rounded-none" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )
      }
    </Loaded>
  );
});

export const ScanWidget = memo(function ScanWidget({ live }: { live: Live<VanguardMalwareStatus> }) {
  return (
    <Loaded live={live} what="the scanner">
      {({ running, queued, last, engines }) => (
        <div className="flex min-h-full flex-col gap-3">
          {running ? (
            <div role="status" className="flex flex-col gap-2">
              <p className="flex items-center gap-2 text-lg font-bold">
                <PulseDot tone="green" pulse />
                Scanning
              </p>
              <Shimmer className="h-2 !rounded-full" />
            </div>
          ) : null}
          {last ? (
            <div>
              <p className="flex items-baseline gap-2">
                <CountUp value={last.detections} className={`text-3xl ${last.detections > 0 ? 'text-red-600 dark:text-red-500' : ''}`} />
                <span className="text-xs text-muted-foreground">{last.detections === 1 ? 'detection' : 'detections'} in the last scan</span>
              </p>
              <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[11px]">
                <dt className="text-muted-foreground">Scanned</dt>
                <dd className="truncate font-medium" title={last.target}>
                  {last.target}
                </dd>
                {last.files !== null ? (
                  <>
                    <dt className="text-muted-foreground">Files</dt>
                    <dd className="font-medium tabular-nums">{last.files.toLocaleString()}</dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">When</dt>
                <dd className="font-medium">
                  <Ago at={last.at} />
                  {last.cancelled ? ' · cancelled part way' : ''}
                </dd>
                {last.errors.length > 0 ? (
                  <>
                    <dt className="text-muted-foreground">Problems</dt>
                    <dd className="font-medium tabular-nums">{last.errors.length.toLocaleString()}</dd>
                  </>
                ) : null}
              </dl>
            </div>
          ) : running ? null : (
            <div className="flex flex-1 items-center justify-center">
              <WidgetEmpty icon={LuScanSearch} title="No scan yet" body="Start one from the Sensors tab." />
            </div>
          )}
          <p className="mt-auto text-[11px] text-muted-foreground">
            {queued > 0 ? `${plural(queued, 'file')} waiting. ` : ''}
            {engines
              .filter((e) => e.installed)
              .map((e) => e.label)
              .join(', ')}
          </p>
        </div>
      )}
    </Loaded>
  );
});

const DAY_MS = 86_400_000;

export const QuarantineWidget = memo(function QuarantineWidget({ live }: { live: Live<VanguardResponseStateResponse> }) {
  return (
    <Loaded live={live} what="the quarantine">
      {({ quarantine }) => {
        const next = nextToExpire(quarantine);
        if (next === null) return <WidgetEmpty good icon={LuArchive} title="Nothing in quarantine" />;
        const days = Math.max(0, Math.ceil((next.expiresAt - Date.now()) / DAY_MS));
        return (
          <div className="flex h-full flex-col gap-2">
            <p className="flex items-baseline gap-2">
              <CountUp value={quarantine.length} className="text-3xl" />
              <span className="text-xs text-muted-foreground">{quarantine.length === 1 ? 'file held' : 'files held'}</span>
            </p>
            <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <LuHourglass aria-hidden className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate" title={next.originalPath}>
                <span className="font-medium text-foreground">{next.fileName}</span> is deleted {days === 0 ? 'today' : `in ${plural(days, 'day')}`}
              </span>
            </p>
          </div>
        );
      }}
    </Loaded>
  );
});

// --- Network ------------------------------------------------------------------------------------------

const ROLE_LOOK = [
  { role: 'suite', label: 'Midnyte', fill: 'bg-indigo-500' },
  { role: 'agent', label: 'Agent sessions', fill: 'bg-indigo-500/45' },
  { role: 'other', label: 'Other', fill: 'bg-muted-foreground/40' },
] as const;
const FLAGGED_SHOWN = 4;

export const NetworkWidget = memo(function NetworkWidget({ live, summary }: { live: Live<VanguardConnectionsResponse>; summary: ConnectionsSummary | null }) {
  return (
    <Loaded live={live} what="the connections">
      {({ at, note }) => {
        if (at === null || summary === null) {
          return <WidgetEmpty icon={LuGlobe} title="No snapshot yet" body={note ?? 'The network sensor has not run. It takes one once it is switched on.'} />;
        }
        const { total, byRole, flagged } = summary;
        return (
          <div className="flex min-h-full flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="flex flex-col">
                <CountUp value={total} className="text-3xl" />
                <span className="text-xs text-muted-foreground">{total === 1 ? 'connection' : 'connections'}</span>
              </p>
              <p className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${flagged.length > 0 ? 'border-red-600/50 bg-red-600/10' : 'border-border text-muted-foreground'}`}>
                <PulseDot tone={flagged.length > 0 ? 'red' : 'green'} pulse={flagged.length > 0} />
                {flagged.length > 0 ? `${flagged.length} flagged` : 'None flagged'}
              </p>
            </div>
            {total > 0 ? (
              <>
                <SegmentBar segments={ROLE_LOOK.map(({ role, label, fill }) => ({ key: role, label, value: byRole[role], fill }))} />
                <ul aria-label="Connections by owner" className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
                  {ROLE_LOOK.map(({ role, label, fill }) => (
                    <li key={role} className="flex items-center gap-1">
                      <span aria-hidden className={`h-2 w-2 rounded-sm ${fill}`} />
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-bold tabular-nums">{byRole[role]}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {flagged.length > 0 ? (
              <ul aria-label="Flagged connections" className="flex flex-col gap-1">
                {flagged.slice(0, FLAGGED_SHOWN).map((conn) => (
                  <li key={`${conn.pid}|${conn.protocol}|${conn.remoteHost}:${conn.remotePort}`}>
                    <button type="button" onClick={() => openTab('network')} title={conn.flagged?.reason} className={`flex w-full items-center gap-1.5 px-1 py-0.5 text-[11px] ${ROW}`}>
                      <SeverityMark severity={conn.flagged?.severity ?? 'info'} />
                      <span className="sr-only">{conn.flagged?.severity}</span>
                      <span className="min-w-0 flex-1 truncate font-mono">
                        {conn.remoteHost}:{conn.remotePort}
                      </span>
                      <span className="max-w-[40%] truncate text-muted-foreground">{conn.command}</span>
                    </button>
                  </li>
                ))}
                {flagged.length > FLAGGED_SHOWN ? <li className="px-1 text-[11px] text-muted-foreground">and {flagged.length - FLAGGED_SHOWN} more</li> : null}
              </ul>
            ) : null}
            <p className="mt-auto text-[11px] text-muted-foreground">
              Snapshot <Ago at={at} />
              {note ? `. ${note}` : ''}
            </p>
          </div>
        );
      }}
    </Loaded>
  );
});
