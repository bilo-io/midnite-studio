import { useEffect } from 'react';

import { bridge } from '@midnite/studio-frame';
import type { RunDetail, RunRef, RunsListInput, RunsListResult } from '@midnite/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';

const RUNS_KEY = ['runs'] as const;

/** Re-fetch every runs query whenever main says any of the four ledgers changed. */
function useRunsChanged(): void {
  const client = useQueryClient();
  useEffect(() => {
    const api = bridge();
    if (!api?.runs) return;
    return api.runs.onChanged(() => {
      void client.invalidateQueries({ queryKey: RUNS_KEY });
    });
  }, [client]);
}

const unwrap = <T,>(result: { ok: true; value: T } | { ok: false; message?: string } | undefined): T => {
  if (!result) throw new Error('Runs are not available in this window.');
  if (!result.ok) throw new Error(result.message ?? 'Runs could not be read.');
  return result.value;
};

/** The merged run list for a query (Phase 94 Theme D). Event-driven, like the loop ledger: no polling. */
export function useRuns(query: RunsListInput) {
  useRunsChanged();
  return useQuery<RunsListResult>({
    queryKey: [...RUNS_KEY, 'list', query],
    queryFn: async () => unwrap(await bridge()?.runs?.list(query)),
    staleTime: 0,
  });
}

/** One run's detail: the stored prompt, the verdict, and the commits it produced. */
export function useRunDetail(ref: RunRef | null) {
  useRunsChanged();
  return useQuery<RunDetail>({
    queryKey: [...RUNS_KEY, 'get', ref?.kind ?? null, ref?.id ?? null],
    queryFn: async () => unwrap(await bridge()?.runs?.get(ref as RunRef)),
    enabled: ref !== null,
    staleTime: 0,
  });
}
