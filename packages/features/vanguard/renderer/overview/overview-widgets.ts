import type { BoardItem, BoardWidgetSpec } from '@midnite/studio-frame';

export const OVERVIEW_WIDGET_IDS = [
  'posture',
  'severity',
  'scan',
  'urgent',
  'categories',
  'network',
  'sensors',
  'first-seen',
  'quarantine',
  'triage',
] as const;
export type OverviewWidgetId = (typeof OVERVIEW_WIDGET_IDS)[number];

const spec = (
  id: OverviewWidgetId,
  title: string,
  description: string,
  [minW, minH]: [number, number],
  [w, h]: [number, number],
): BoardWidgetSpec<OverviewWidgetId> => ({ id, title, description, minW, minH, defaultSize: { w, h } });

export const OVERVIEW_WIDGETS: Record<OverviewWidgetId, BoardWidgetSpec<OverviewWidgetId>> = {
  posture: spec('posture', 'Security posture', 'Red, amber or green for this machine, and why.', [4, 5], [5, 8]),
  severity: spec('severity', 'Open by severity', 'Open findings as a ring, by how serious they are.', [3, 6], [4, 8]),
  scan: spec('scan', 'Malware scan', 'The last scan, whether one is running, and the engines in use.', [3, 5], [3, 8]),
  urgent: spec('urgent', 'Newest critical and high', 'The open findings to look at first.', [3, 5], [5, 9]),
  categories: spec('categories', 'Open by category', 'Where the open findings are, split by severity.', [3, 5], [4, 9]),
  network: spec('network', 'Live connections', 'Outbound connections in the last snapshot, and any that are flagged.', [3, 5], [3, 9]),
  sensors: spec('sensors', 'Sensor health', 'What each sensor is doing and when it last ran.', [3, 5], [5, 9]),
  'first-seen': spec('first-seen', 'First seen, last 14 days', 'Findings still in the ledger, by the day each first appeared.', [3, 5], [4, 9]),
  quarantine: spec('quarantine', 'Quarantine', 'Files held in quarantine and the next to be deleted.', [3, 4], [3, 5]),
  triage: spec('triage', 'Triage', 'Every finding in the ledger, by what was decided about it.', [3, 4], [3, 4]),
};

/** Findings, sensors, network: the same grouping as the tabs, for the add-widget drawer. */
export const OVERVIEW_WIDGET_GROUPS: readonly { key: string; label: string; ids: readonly OverviewWidgetId[] }[] = [
  { key: 'findings', label: 'Findings', ids: ['posture', 'severity', 'urgent', 'categories', 'first-seen', 'triage'] },
  { key: 'sensors', label: 'Sensors', ids: ['sensors', 'scan', 'quarantine'] },
  { key: 'network', label: 'Network', ids: ['network'] },
];

export const OVERVIEW_DEFAULT_LAYOUT: readonly BoardItem<OverviewWidgetId>[] = [
  { i: 'posture', x: 0, y: 0, w: 5, h: 8 },
  { i: 'severity', x: 5, y: 0, w: 4, h: 8 },
  { i: 'scan', x: 9, y: 0, w: 3, h: 8 },
  { i: 'urgent', x: 0, y: 8, w: 5, h: 9 },
  { i: 'categories', x: 5, y: 8, w: 4, h: 9 },
  { i: 'network', x: 9, y: 8, w: 3, h: 9 },
  { i: 'sensors', x: 0, y: 17, w: 5, h: 9 },
  { i: 'first-seen', x: 5, y: 17, w: 4, h: 9 },
  { i: 'quarantine', x: 9, y: 17, w: 3, h: 5 },
  { i: 'triage', x: 9, y: 22, w: 3, h: 4 },
];
