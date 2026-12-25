import { bridge, SEVERITY_ORDER } from '@midnite/studio-frame';
import type { SecurityFinding, SecurityFindingSeverity } from '@midnite/studio-shared';
import { useEffect, useState } from 'react';

/**
 * Live Guard findings read from the shared ledger through the bridge.
 * Uses plain React state + optional chaining so surfaces without QueryClient or
 * a mounted vanguard bridge degrade calmly to an empty list.
 */
export function useGuardFindings(): { findings: SecurityFinding[]; loaded: boolean } {
  const [findings, setFindings] = useState<SecurityFinding[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const api = bridge()?.vanguard?.findings;
    if (!api) {
      setLoaded(true);
      return;
    }
    let live = true;
    const refetch = (): void => {
      void api
        .list({ source: 'guard' })
        .then((r) => {
          if (!live) return;
          setFindings(r.findings);
          setLoaded(true);
        })
        .catch(() => {
          if (live) setLoaded(true);
        });
    };
    refetch();
    const off = api.onChanged(refetch);
    return () => {
      live = false;
      off?.();
    };
  }, []);

  return { findings, loaded };
}

export function countBySeverity(findings: readonly SecurityFinding[]): Record<SecurityFindingSeverity, number> {
  const counts: Record<SecurityFindingSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  for (const finding of findings) {
    counts[finding.severity] += 1;
  }
  return counts;
}

export function worstSeverity(counts: Record<SecurityFindingSeverity, number>): SecurityFindingSeverity | null {
  for (const severity of SEVERITY_ORDER) {
    if (counts[severity] > 0) return severity;
  }
  return null;
}
