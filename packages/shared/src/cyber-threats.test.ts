import { describe, expect, it } from 'vitest';

import {
  CyberIncidentSchema,
  CyberThreatSnapshotResultSchema,
  CyberThreatSnapshotSchema,
} from './cyber-threats';
import { GlobeAnnotationSchema } from './globe';

describe('cyber-threats & globe shared schemas', () => {
  const validIncident = {
    id: 'rw:1',
    title: 'Healthcare provider hit by ransomware',
    summary: 'Disrupted regional clinics across Germany.',
    countryIso2: 'DE',
    date: '2026-12-20',
    publishedAt: 1_797_724_800_000,
    category: 'ransomware' as const,
    threatGroup: 'LockBit',
    sector: 'Healthcare',
    sourceId: 'ransomware-live' as const,
    sourceName: 'Ransomware.live',
    url: 'https://www.ransomware.live/id/1',
  };

  it('accepts a valid cyber threat snapshot result', () => {
    const result = CyberThreatSnapshotResultSchema.safeParse({
      ok: true,
      snapshot: {
        fetchedAt: 1_797_800_000_000,
        fromCache: false,
        stale: false,
        incidents: [validIncident],
        sources: [
          {
            id: 'ransomware-live',
            name: 'Ransomware.live',
            status: 'ok',
            fetchedAt: 1_797_800_000_000,
            itemCount: 1,
          },
        ],
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects non-https URLs including javascript: and http:', () => {
    expect(CyberIncidentSchema.safeParse({ ...validIncident, url: 'javascript:alert(1)' }).success).toBe(false);
    expect(CyberIncidentSchema.safeParse({ ...validIncident, url: 'data:text/html,<h1>x</h1>' }).success).toBe(false);
    expect(CyberIncidentSchema.safeParse({ ...validIncident, url: 'http://example.com/a' }).success).toBe(false);
  });

  it('rejects malformed dates and non-ISO2 country codes', () => {
    expect(CyberIncidentSchema.safeParse({ ...validIncident, date: '12/20/2026' }).success).toBe(false);
    expect(CyberIncidentSchema.safeParse({ ...validIncident, countryIso2: 'usa' }).success).toBe(false);
    expect(CyberIncidentSchema.safeParse({ ...validIncident, countryIso2: 'DEU' }).success).toBe(false);
  });

  it('validates discriminated blocked and error arms with optional cached snapshot', () => {
    const cached = CyberThreatSnapshotSchema.parse({
      fetchedAt: 1_797_700_000_000,
      fromCache: true,
      stale: true,
      incidents: [validIncident],
      sources: [],
    });
    expect(
      CyberThreatSnapshotResultSchema.safeParse({
        ok: false,
        kind: 'blocked',
        message: 'Cyber threat feeds are paused in Privacy settings.',
      }).success,
    ).toBe(true);
    expect(
      CyberThreatSnapshotResultSchema.safeParse({
        ok: false,
        kind: 'error',
        message: 'All feeds unreachable',
        cached,
      }).success,
    ).toBe(true);
  });

  it('validates globe annotations with optional coordinates', () => {
    expect(
      GlobeAnnotationSchema.safeParse({
        id: 'pin-de',
        countryIso2: 'DE',
        label: 'DE · 14',
        tone: 'danger',
        anchor: [51.1657, 10.4515],
      }).success,
    ).toBe(true);
    expect(
      GlobeAnnotationSchema.safeParse({
        id: 'bad-anchor',
        countryIso2: 'DE',
        label: 'Bad',
        anchor: [120, 10],
      }).success,
    ).toBe(false);
  });
});
