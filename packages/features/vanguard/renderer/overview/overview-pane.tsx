import { CASCADE_STEP_MS, sameBoardLayout, useWindowFocusGate, WidgetBoard, WidgetPicker } from '@midnite/studio-frame';
import type { VanguardTab } from '@midnite/studio-shared';
import { useCallback, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { LuArrowUpRight, LuCheck, LuLayoutGrid, LuPencil, LuPlus, LuRotateCcw, LuTriangleAlert } from 'react-icons/lu';

import { useVanguardUi } from '../vanguard-ui-store';
import { derivePosture, summariseConnections, summariseFindings, summariseSensors } from './overview-derive';
import { useOverviewBoard } from './overview-store';
import { OVERVIEW_DEFAULT_LAYOUT, OVERVIEW_WIDGET_GROUPS, OVERVIEW_WIDGETS, type OverviewWidgetId } from './overview-widgets';
import { useOverviewData } from './use-overview-data';
import {
  CategoriesWidget,
  FirstSeenWidget,
  NetworkWidget,
  POSTURE_LOOK,
  PostureWidget,
  QuarantineWidget,
  ScanWidget,
  SensorsWidget,
  SeverityWidget,
  TriageWidget,
  UrgentWidget,
} from './widgets';

/** The tab each widget summarises: where its header link, and a click on its empty space, goes. */
const WIDGET_TAB: Record<OverviewWidgetId, { tab: VanguardTab; label: string }> = {
  posture: { tab: 'findings', label: 'Findings' },
  severity: { tab: 'findings', label: 'Findings' },
  urgent: { tab: 'findings', label: 'Findings' },
  categories: { tab: 'findings', label: 'Findings' },
  'first-seen': { tab: 'findings', label: 'Findings' },
  triage: { tab: 'findings', label: 'Findings' },
  scan: { tab: 'sensors', label: 'Sensors' },
  sensors: { tab: 'sensors', label: 'Sensors' },
  quarantine: { tab: 'sensors', label: 'Sensors' },
  network: { tab: 'network', label: 'Network' },
};

const PICKER_GROUPS = OVERVIEW_WIDGET_GROUPS.map(({ key, label, ids }) => ({ key, label, specs: ids.map((id) => OVERVIEW_WIDGETS[id]) }));
const TOOL = 'flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
/** Narrower than this the tiles stack: twelve columns would leave each too thin to read. */
const STACK_BELOW = 760;

/**
 * Guardian's front page: what the Findings, Sensors and Network tabs hold, summarised on a board the user arranges.
 * Every figure is read from the ledger, the sensor host or the last snapshot, and every widget leads to its tab.
 */
export function OverviewPane() {
  const layout = useOverviewBoard((s) => s.layout);
  const setLayout = useOverviewBoard((s) => s.setLayout);
  const addWidget = useOverviewBoard((s) => s.addWidget);
  const reset = useOverviewBoard((s) => s.reset);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  useWindowFocusGate(true);

  const data = useOverviewData();
  const { findings, sensors, connections, scan, response } = data;
  const findingsSummary = useMemo(() => (findings.data ? summariseFindings(findings.data, Date.now()) : null), [findings.data]);
  const sensorsSummary = useMemo(() => (sensors.data ? summariseSensors(sensors.data) : null), [sensors.data]);
  const connectionsSummary = useMemo(() => (connections.data ? summariseConnections(connections.data.connections) : null), [connections.data]);
  const settled = (findings.data !== null || findings.error) && (sensors.data !== null || sensors.error);
  const posture = useMemo(() => (settled ? derivePosture(findingsSummary, sensorsSummary) : null), [settled, findingsSummary, sensorsSummary]);
  const findingsLive = useMemo(() => ({ data: findingsSummary, error: findings.error, retry: findings.retry }), [findingsSummary, findings]);
  const sensorsLive = useMemo(() => ({ data: sensorsSummary, error: sensors.error, retry: sensors.retry }), [sensorsSummary, sensors]);

  const onBoard = useMemo(() => new Set(layout.map((item) => item.i)), [layout]);
  const stale = Object.values(data).filter((live) => live.error && live.data !== null);
  const place = useMemo(() => new Map(layout.map((item, index) => [item.i, index])), [layout]);

  const content = (id: OverviewWidgetId): ReactNode => {
    switch (id) {
      case 'posture':
        return <PostureWidget posture={posture} />;
      case 'severity':
        return <SeverityWidget live={findingsLive} />;
      case 'urgent':
        return <UrgentWidget live={findingsLive} />;
      case 'categories':
        return <CategoriesWidget live={findingsLive} />;
      case 'first-seen':
        return <FirstSeenWidget live={findingsLive} />;
      case 'triage':
        return <TriageWidget live={findingsLive} />;
      case 'sensors':
        return <SensorsWidget live={sensorsLive} />;
      case 'scan':
        return <ScanWidget live={scan} />;
      case 'quarantine':
        return <QuarantineWidget live={response} />;
      case 'network':
        return <NetworkWidget live={connections} summary={connectionsSummary} />;
    }
  };

  /** A click on a widget's own space opens its tab; its rows, buttons and the posture's rule do their own thing. */
  const openFrom = useCallback((event: MouseEvent, id: OverviewWidgetId): void => {
    if ((event.target as Element).closest('button, a, summary, details, input') !== null) return;
    // Text the user has just selected is a copy in progress, not a click.
    if (window.getSelection()?.isCollapsed === false) return;
    useVanguardUi.getState().setTab(WIDGET_TAB[id].tab);
  }, []);

  return (
    <div className="flex flex-col gap-3" data-testid="guardian-overview">
      <div className="sticky top-0 z-30 -mx-2 flex flex-col rounded-md bg-background/90 backdrop-blur">
        <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
          <p className="min-w-0 flex-1 text-xs text-muted-foreground" role="status">
            {stale.length > 0 ? (
              <span className="flex items-center gap-1.5 text-foreground">
                <LuTriangleAlert aria-hidden className="h-3.5 w-3.5 text-amber-500" />
                The last refresh failed, so some figures may be out of date.
                <button type="button" onClick={() => stale.forEach((live) => live.retry())} className="rounded font-medium text-primary hover:underline">
                  Try again
                </button>
              </span>
            ) : editing ? (
              'Drag a header to move a widget and its corner to resize it. On the keyboard, focus its grip: arrows move, Shift+arrows resize.'
            ) : null}
          </p>
          <button
            type="button"
            aria-expanded={picking}
            onClick={() => setPicking((open) => !open)}
            className={`${TOOL} border-border text-foreground hover:bg-accent`}
          >
            <LuPlus aria-hidden className="h-3.5 w-3.5" />
            Add widget
          </button>
          {editing ? (
            <button
              type="button"
              disabled={sameBoardLayout(layout, OVERVIEW_DEFAULT_LAYOUT)}
              onClick={reset}
              className={`${TOOL} border-border text-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <LuRotateCcw aria-hidden className="h-3.5 w-3.5" />
              Reset layout
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={editing}
            onClick={() => setEditing((on) => !on)}
            className={`${TOOL} ${editing ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground hover:bg-accent'}`}
          >
            {editing ? <LuCheck aria-hidden className="h-3.5 w-3.5" /> : <LuPencil aria-hidden className="h-3.5 w-3.5" />}
            {editing ? 'Done' : 'Edit layout'}
          </button>
        </div>
        {picking ? <WidgetPicker groups={PICKER_GROUPS} onBoard={onBoard} onAdd={addWidget} onClose={() => setPicking(false)} /> : null}
      </div>

      {layout.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border p-10 text-center">
          <LuLayoutGrid aria-hidden className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm font-semibold">This board is empty</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setPicking(true)} className={`${TOOL} border-primary bg-primary/10 text-primary`}>
              Choose widgets
            </button>
            <button type="button" onClick={reset} className={`${TOOL} border-border hover:bg-accent`}>
              Bring back the default board
            </button>
          </div>
        </div>
      ) : (
        <WidgetBoard
          layout={layout}
          specs={OVERVIEW_WIDGETS}
          editing={editing}
          onLayoutChange={setLayout}
          stackBelow={STACK_BELOW}
          tileClassName={(id) => (id === 'posture' && posture ? POSTURE_LOOK[posture.level].tile : '')}
          renderHeaderExtra={(id) =>
            editing ? null : (
              <button
                type="button"
                aria-label={`${OVERVIEW_WIDGETS[id].title}: open ${WIDGET_TAB[id].label}`}
                title={`Open ${WIDGET_TAB[id].label}`}
                onClick={() => useVanguardUi.getState().setTab(WIDGET_TAB[id].tab)}
                className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LuArrowUpRight aria-hidden className="h-3.5 w-3.5" />
              </button>
            )
          }
          renderWidget={(id) => (
            <div
              className={`h-full animate-fade-in-up ${editing ? '' : 'cursor-pointer'}`}
              style={{ animationDelay: `${(place.get(id) ?? 0) * CASCADE_STEP_MS * 2}ms` }}
              onClick={editing ? undefined : (event) => openFrom(event, id)}
            >
              {content(id)}
            </div>
          )}
        />
      )}
    </div>
  );
}
