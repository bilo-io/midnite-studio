import type { NetworkConnection, QuarantineEntry, SecurityFinding, SensorStatus } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import {
  derivePosture,
  FIRST_SEEN_DAYS,
  nextToExpire,
  sensorHealth,
  summariseConnections,
  summariseFindings,
  summariseSensors,
} from './overview-derive';
import { ringArcs } from './parts';

const NOW = new Date(2026, 11, 24, 12).getTime();
const HOUR = 3_600_000;

let n = 0;
const finding = (over: Partial<SecurityFinding> = {}): SecurityFinding => ({
  id: `f${++n}`,
  fingerprint: `fp${n}`,
  source: 'vanguard',
  severity: 'low',
  category: 'config',
  title: 't',
  detail: '',
  evidence: [],
  remediation: [],
  firstSeen: NOW - HOUR,
  lastSeen: NOW,
  count: 1,
  status: 'open',
  ...over,
});
const sensor = (over: Partial<SensorStatus> = {}): SensorStatus => ({
  id: 's',
  label: 'S',
  description: '',
  state: 'idle',
  enabled: true,
  lastRunAt: null,
  lastDurationMs: null,
  lastFindings: 0,
  ...over,
});
const watching = summariseSensors({ active: true, sensors: [sensor()] });

describe('summariseFindings', () => {
  it('counts open findings by severity and category, and every finding by status', () => {
    const s = summariseFindings(
      [
        finding({ severity: 'critical', category: 'malware' }),
        finding({ severity: 'low', category: 'malware' }),
        finding({ severity: 'high', category: 'network' }),
        finding({ severity: 'critical', status: 'resolved' }),
        finding({ status: 'muted' }),
      ],
      NOW,
    );
    expect(s.total).toBe(5);
    expect(s.open).toBe(3);
    expect(s.bySeverity).toEqual({ critical: 1, high: 1, medium: 0, low: 1, info: 0 });
    expect(s.byCategory.map((c) => [c.category, c.total])).toEqual([['malware', 2], ['network', 1]]);
    expect(s.byStatus).toEqual({ open: 3, acknowledged: 0, resolved: 1, muted: 1 });
  });

  it('puts criticals first and newest first within a severity', () => {
    const s = summariseFindings(
      [
        finding({ id: 'high-new', severity: 'high', firstSeen: NOW }),
        finding({ id: 'crit-old', severity: 'critical', firstSeen: NOW - 9 * HOUR }),
        finding({ id: 'crit-new', severity: 'critical', firstSeen: NOW - HOUR }),
        finding({ id: 'crit-done', severity: 'critical', status: 'acknowledged' }),
        finding({ id: 'medium', severity: 'medium' }),
      ],
      NOW,
    );
    expect(s.urgent.map((f) => f.id)).toEqual(['crit-new', 'crit-old', 'high-new']);
  });

  it('buckets first-seen by local day, ending today, and leaves older ones out', () => {
    const day = (back: number) => new Date(2026, 11, 24 - back, 0, 1).getTime();
    const s = summariseFindings([finding({ firstSeen: day(0) }), finding({ firstSeen: day(1), status: 'resolved' }), finding({ firstSeen: day(1) }), finding({ firstSeen: day(FIRST_SEEN_DAYS) })], NOW);
    expect(s.firstSeen).toHaveLength(FIRST_SEEN_DAYS);
    expect(s.firstSeen.slice(-2).map((d) => d.count)).toEqual([2, 1]);
    expect(s.firstSeen.reduce((sum, d) => sum + d.count, 0)).toBe(3);
  });

  it('keeps every count over a large ledger, and shows only a few', () => {
    const severities = ['critical', 'high', 'medium', 'low', 'info'] as const;
    const s = summariseFindings(Array.from({ length: 5000 }, (_, i) => finding({ severity: severities[i % 5] ?? 'low' })), NOW);
    expect(s.open).toBe(5000);
    expect(s.bySeverity.critical).toBe(1000);
    expect(s.urgent).toHaveLength(5);
  });
});

describe('sensors', () => {
  it('tells failing, running, ready, paused and off apart', () => {
    expect(sensorHealth(sensor({ state: 'error' }), true)).toBe('failing');
    expect(sensorHealth(sensor({ state: 'running' }), true)).toBe('running');
    expect(sensorHealth(sensor(), true)).toBe('ready');
    expect(sensorHealth(sensor(), false)).toBe('paused');
    expect(sensorHealth(sensor({ state: 'disabled' }), true)).toBe('paused');
    expect(sensorHealth(sensor({ enabled: false, state: 'disabled' }), true)).toBe('off');
  });

  it('lists failing first', () => {
    const s = summariseSensors({ active: true, sensors: [sensor({ id: 'ok' }), sensor({ id: 'bad', state: 'error' })] });
    expect(s.rows.map((r) => r.sensor.id)).toEqual(['bad', 'ok']);
    expect(s).toMatchObject({ watching: 1, failing: 1, paused: false });
  });
});

describe('connections and quarantine', () => {
  const conn = (over: Partial<NetworkConnection>): NetworkConnection => ({ pid: 1, command: 'x', role: 'other', protocol: 'TCP', remoteHost: '1.1.1.1', remotePort: 443, ...over });

  it('counts by owner and lists the flagged by severity', () => {
    const s = summariseConnections([
      conn({ role: 'suite' }),
      conn({ remoteHost: 'low', flagged: { severity: 'low', reason: '' } }),
      conn({ role: 'agent', remoteHost: 'crit', flagged: { severity: 'critical', reason: '' } }),
    ]);
    expect(s).toMatchObject({ total: 3, byRole: { suite: 1, agent: 1, other: 1 } });
    expect(s.flagged.map((c) => c.remoteHost)).toEqual(['crit', 'low']);
  });

  it('finds the next file to be deleted', () => {
    const entry = (fileName: string, expiresAt: number) => ({ fileName, expiresAt }) as QuarantineEntry;
    expect(nextToExpire([])).toBeNull();
    expect(nextToExpire([entry('b', 20), entry('a', 10)])?.fileName).toBe('a');
  });
});

describe('derivePosture', () => {
  const level = (findings: SecurityFinding[], sensors = watching) => derivePosture(summariseFindings(findings, NOW), sensors).level;

  it('is red for an open critical, whatever else is true', () => {
    expect(level([finding({ severity: 'critical' }), finding({ severity: 'high' })])).toBe('red');
    expect(level([finding({ severity: 'critical' })], summariseSensors({ active: false, sensors: [] }))).toBe('red');
  });

  it('is amber for an open high or medium, or a failing sensor', () => {
    expect(level([finding({ severity: 'high' })])).toBe('amber');
    expect(level([finding({ severity: 'medium' })])).toBe('amber');
    expect(level([], summariseSensors({ active: true, sensors: [sensor(), sensor({ id: 'x', state: 'error' })] }))).toBe('amber');
  });

  it('is green only with a sensor watching and nothing above low open', () => {
    expect(level([finding({ severity: 'low' }), finding({ severity: 'critical', status: 'resolved' })])).toBe('green');
  });

  it('never claims green when nothing is watching or something could not be read', () => {
    expect(level([], summariseSensors({ active: false, sensors: [sensor()] }))).toBe('unknown');
    expect(level([], summariseSensors({ active: true, sensors: [sensor({ enabled: false })] }))).toBe('unknown');
    expect(derivePosture(null, watching).level).toBe('unknown');
    expect(derivePosture(summariseFindings([], NOW), null).level).toBe('unknown');
  });

  it('gives a reason for each level, leading to the filtered findings', () => {
    const { reasons } = derivePosture(summariseFindings([finding({ severity: 'critical' }), finding({ severity: 'critical' })], NOW), watching);
    expect(reasons).toEqual([{ text: '2 critical findings open', target: { tab: 'findings', seed: { severity: 'critical' } } }]);
  });
});

describe('ringArcs', () => {
  it('fills the ring, gaps included, and keeps a tiny part visible', () => {
    const arcs = ringArcs([1, 999, 0], 1);
    expect(arcs[0]?.length).toBe(1.5);
    expect(arcs[2]?.length).toBe(0);
    expect(arcs.reduce((sum, a) => sum + a.length, 0) + 2).toBeCloseTo(100);
  });

  it('is a closed ring for one part and empty for none', () => {
    expect(ringArcs([0, 4], 1)[1]).toEqual({ start: 0, length: 100 });
    expect(ringArcs([0, 0], 1).every((a) => a.length === 0)).toBe(true);
  });
});
