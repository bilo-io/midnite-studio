import type {
  NetworkConnection,
  NetworkProcessRole,
  QuarantineEntry,
  SecurityFinding,
  SecurityFindingCategory,
  SecurityFindingSeverity,
  SecurityFindingStatus,
  SensorStatus,
  VanguardSensorsResponse,
} from '@midnite/studio-shared';

import type { FindingsSeed } from '../vanguard-ui-store';

/** What the Overview shows, worked out from what main answered. Pure, one pass over the ledger, no React. */

export const SEVERITY_ORDER: readonly SecurityFindingSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];
const rank = (severity: SecurityFindingSeverity): number => SEVERITY_ORDER.indexOf(severity);

export type SeverityCount = Record<SecurityFindingSeverity, number>;
const noSeverities = (): SeverityCount => ({ critical: 0, high: 0, medium: 0, low: 0, info: 0 });

export type CategoryCount = { category: SecurityFindingCategory; total: number; bySeverity: SeverityCount };
export type DayCount = { /** Local midnight, epoch ms. */ day: number; count: number };

export type FindingsSummary = {
  /** Every finding in the ledger, whatever its status. */
  total: number;
  open: number;
  /** Open findings only. */
  bySeverity: SeverityCount;
  /** Open findings only, most first. */
  byCategory: CategoryCount[];
  byStatus: Record<SecurityFindingStatus, number>;
  /** Open critical and high findings: critical first, newest first within each. */
  urgent: SecurityFinding[];
  /** Findings by the day each was first seen, oldest day first, ending today. Days with none are zero. */
  firstSeen: DayCount[];
};

export const FIRST_SEEN_DAYS = 14;
const URGENT_SHOWN = 6;

/** Local midnight, `back` days before `now`'s day. Through the calendar, so a daylight-saving day is still one day. */
function dayStart(now: number, back = 0): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - back).getTime();
}

export function summariseFindings(findings: readonly SecurityFinding[], now: number): FindingsSummary {
  const bySeverity = noSeverities();
  const byStatus: FindingsSummary['byStatus'] = { open: 0, acknowledged: 0, resolved: 0, muted: 0 };
  const categories = new Map<SecurityFindingCategory, CategoryCount>();
  const urgent: SecurityFinding[] = [];
  const days = Array.from({ length: FIRST_SEEN_DAYS }, (_, i) => ({ day: dayStart(now, FIRST_SEEN_DAYS - 1 - i), count: 0 }));
  const dayAt = new Map(days.map((d) => [d.day, d]));

  for (const finding of findings) {
    byStatus[finding.status] += 1;
    const day = dayAt.get(dayStart(finding.firstSeen));
    if (day) day.count += 1;
    if (finding.status !== 'open') continue;
    bySeverity[finding.severity] += 1;
    let category = categories.get(finding.category);
    if (!category) {
      category = { category: finding.category, total: 0, bySeverity: noSeverities() };
      categories.set(finding.category, category);
    }
    category.total += 1;
    category.bySeverity[finding.severity] += 1;
    if (finding.severity === 'critical' || finding.severity === 'high') urgent.push(finding);
  }
  urgent.sort((a, b) => rank(a.severity) - rank(b.severity) || b.firstSeen - a.firstSeen);
  return {
    total: findings.length,
    open: byStatus.open,
    bySeverity,
    byCategory: [...categories.values()].sort((a, b) => b.total - a.total || a.category.localeCompare(b.category)),
    byStatus,
    urgent: urgent.slice(0, URGENT_SHOWN),
    firstSeen: days,
  };
}

// --- Sensors ------------------------------------------------------------------------------------------

export type SensorHealth = 'failing' | 'running' | 'ready' | 'paused' | 'off';

/** `paused` is switched on but not started: the host waits for the view's first open. */
export function sensorHealth(sensor: SensorStatus, active: boolean): SensorHealth {
  if (!sensor.enabled) return 'off';
  if (sensor.state === 'error') return 'failing';
  if (!active || sensor.state === 'disabled') return 'paused';
  return sensor.state === 'running' ? 'running' : 'ready';
}

const HEALTH_ORDER: readonly SensorHealth[] = ['failing', 'running', 'ready', 'paused', 'off'];

export type SensorsSummary = {
  rows: { sensor: SensorStatus; health: SensorHealth }[];
  /** Ready or running. */
  watching: number;
  failing: number;
  /** The host has not started the sensors at all. */
  paused: boolean;
};

export function summariseSensors(response: VanguardSensorsResponse): SensorsSummary {
  const rows = response.sensors
    .map((sensor) => ({ sensor, health: sensorHealth(sensor, response.active) }))
    .sort((a, b) => HEALTH_ORDER.indexOf(a.health) - HEALTH_ORDER.indexOf(b.health) || a.sensor.label.localeCompare(b.sensor.label));
  return {
    rows,
    watching: rows.filter((r) => r.health === 'ready' || r.health === 'running').length,
    failing: rows.filter((r) => r.health === 'failing').length,
    paused: !response.active,
  };
}

// --- Connections and quarantine -----------------------------------------------------------------------

export type ConnectionsSummary = {
  total: number;
  byRole: Record<NetworkProcessRole, number>;
  /** Connections a finding flags, most severe first. */
  flagged: NetworkConnection[];
};

export function summariseConnections(connections: readonly NetworkConnection[]): ConnectionsSummary {
  const byRole: ConnectionsSummary['byRole'] = { suite: 0, agent: 0, other: 0 };
  for (const conn of connections) byRole[conn.role] += 1;
  const flagged = connections
    .filter((conn) => conn.flagged !== undefined)
    .sort((a, b) => rank(a.flagged?.severity ?? 'info') - rank(b.flagged?.severity ?? 'info'));
  return { total: connections.length, byRole, flagged };
}

/** The entry retention deletes next, or null when nothing is quarantined. */
export function nextToExpire(entries: readonly QuarantineEntry[]): QuarantineEntry | null {
  return entries.reduce<QuarantineEntry | null>((next, entry) => (next === null || entry.expiresAt < next.expiresAt ? entry : next), null);
}

// --- Posture ------------------------------------------------------------------------------------------

export type PostureLevel = 'red' | 'amber' | 'green' | 'unknown';

/** Where a reason leads. */
export type PostureTarget = { tab: 'findings'; seed: FindingsSeed } | { tab: 'sensors' };
export type PostureReason = { text: string; target: PostureTarget | null };
export type Posture = { level: PostureLevel; reasons: PostureReason[] };

/**
 * The whole rule, in the words the widget shows. First match wins. It is a rule and not a score: a number out of
 * 100 would claim a precision the ledger does not have.
 */
export const POSTURE_RULES: readonly { level: PostureLevel; label: string; rule: string }[] = [
  { level: 'red', label: 'Act now', rule: 'At least one critical finding is open.' },
  { level: 'amber', label: 'Needs attention', rule: 'A high or medium finding is open, or a sensor is failing.' },
  { level: 'unknown', label: 'Not watching', rule: 'Nothing worse is known, but no sensor is watching or part of the picture could not be read.' },
  { level: 'green', label: 'All clear', rule: 'At least one sensor is watching, none is failing, and nothing above low is open.' },
];

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** `findings` or `sensors` is null when it could not be read, which can never come out green. */
export function derivePosture(findings: FindingsSummary | null, sensors: SensorsSummary | null): Posture {
  const reasons: PostureReason[] = [];
  const { critical, high, medium } = findings?.bySeverity ?? noSeverities();
  for (const [severity, n] of [['critical', critical], ['high', high], ['medium', medium]] as const) {
    if (n > 0) reasons.push({ text: `${count(n, `${severity} finding`)} open`, target: { tab: 'findings', seed: { severity } } });
  }
  const failing = sensors?.failing ?? 0;
  if (failing > 0) reasons.push({ text: `${count(failing, 'sensor')} failing`, target: { tab: 'sensors' } });
  if (critical > 0) return { level: 'red', reasons };
  if (high > 0 || medium > 0 || failing > 0) return { level: 'amber', reasons };

  if (findings === null) reasons.push({ text: 'The findings could not be read', target: null });
  if (sensors === null) reasons.push({ text: 'The sensors could not be read', target: null });
  else if (sensors.watching === 0) reasons.push({ text: sensors.paused ? 'Sensors are paused' : 'No sensor is switched on', target: { tab: 'sensors' } });
  if (reasons.length > 0) return { level: 'unknown', reasons };

  reasons.push({ text: `${count(sensors?.watching ?? 0, 'sensor')} watching`, target: { tab: 'sensors' } });
  const minor = findings?.open ?? 0;
  if (minor > 0) reasons.push({ text: `${count(minor, 'low or info finding')} open`, target: { tab: 'findings', seed: {} } });
  return { level: 'green', reasons };
}
