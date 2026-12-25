import { bridge } from '@midnite/studio-frame';
import type {
  CyberThreatSnapshotResult,
  SecurityFinding,
  VanguardConnectionsResponse,
  VanguardMalwareStatus,
  VanguardResponseStateResponse,
  VanguardSensorsResponse,
} from '@midnite/studio-shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** One read: `data` is the last good answer and stays through a failed refresh, which only sets `error`. */
export type Live<T> = { data: T | null; error: boolean; retry: () => void };

type Vanguard = NonNullable<ReturnType<typeof bridge>>['vanguard'];

/** A scan can report hundreds of changes in a burst; each run of them this long becomes one read. */
const COALESCE_MS = 200;

const onLedger = (v: Vanguard, handler: () => void) => v.findings.onChanged(handler);
const onHost = (v: Vanguard, handler: () => void) => v.onChanged(handler);
const onCyberThreats = (v: Vanguard, handler: () => void) =>
  v.cyberThreats?.onChanged(handler) ?? (() => undefined);

function useLive<T>(read: (v: Vanguard) => Promise<T>, subscriptions: readonly ((v: Vanguard, handler: () => void) => () => void)[]): Live<T> {
  const [state, setState] = useState<{ data: T | null; error: boolean }>({ data: null, error: false });
  const fetchRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    let latest = 0;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const v = bridge()?.vanguard;
    const fetch = (): void => {
      const mine = ++latest;
      // In an async function, so a bridge that lacks the method is a failed read and not a thrown render.
      void (async () => {
        if (!v) throw new Error('no bridge');
        const answer = await read(v);
        // Nothing at all is not an empty answer: without this the widget would shimmer for ever.
        if (answer === null || answer === undefined) throw new Error('no answer');
        return answer;
      })().then(
        (data) => {
          if (live && mine === latest) setState({ data, error: false });
        },
        () => {
          if (live && mine === latest) setState((s) => ({ ...s, error: true }));
        },
      );
    };
    fetchRef.current = fetch;
    const changed = (): void => {
      timer ??= setTimeout(() => {
        timer = null;
        fetch();
      }, COALESCE_MS);
    };
    fetch();
    const offs = v ? subscriptions.map((subscribe) => subscribe(v, changed)) : [];
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      for (const off of offs) off();
    };
  }, [read, subscriptions]);
  const retry = useCallback(() => fetchRef.current(), []);
  return useMemo(() => ({ ...state, retry }), [state, retry]);
}

const readFindings = async (v: Vanguard): Promise<SecurityFinding[]> => (await v.findings.list({})).findings;
const readSensors = (v: Vanguard): Promise<VanguardSensorsResponse> => v.sensors();
const readConnections = (v: Vanguard): Promise<VanguardConnectionsResponse> => v.connections();
const readScan = (v: Vanguard): Promise<VanguardMalwareStatus> => v.malware.status();
const readResponse = (v: Vanguard): Promise<VanguardResponseStateResponse> => v.responseState();
const readCyberThreats = (v: Vanguard): Promise<CyberThreatSnapshotResult> =>
  v.cyberThreats
    ? v.cyberThreats.get()
    : Promise.resolve({
        ok: true,
        snapshot: { fetchedAt: 0, fromCache: true, stale: false, incidents: [], sources: [] },
      });
const LEDGER = [onLedger];
const HOST = [onHost];
const BOTH = [onLedger, onHost];
const CYBER = [onCyberThreats];

export type OverviewData = {
  findings: Live<SecurityFinding[]>;
  sensors: Live<VanguardSensorsResponse>;
  connections: Live<VanguardConnectionsResponse>;
  scan: Live<VanguardMalwareStatus>;
  response: Live<VanguardResponseStateResponse>;
  cyberThreats: Live<CyberThreatSnapshotResult>;
};

/** Everything the Overview reads, once for the whole board, so ten widgets never make ten copies of one call. */
export function useOverviewData(): OverviewData {
  return {
    findings: useLive(readFindings, LEDGER),
    sensors: useLive(readSensors, HOST),
    connections: useLive(readConnections, HOST),
    scan: useLive(readScan, HOST),
    response: useLive(readResponse, BOTH),
    cyberThreats: useLive(readCyberThreats, CYBER),
  };
}
