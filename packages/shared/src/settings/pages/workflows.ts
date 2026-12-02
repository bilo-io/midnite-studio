import { defineSetting, type SettingSpec } from '../setting-spec';

/** Settings ▸ Workflows. Ranges mirror `workflows-page.tsx`'s `WORKFLOW_*` constants. */
export const WORKFLOWS_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'workflowDefaultTimeoutS',
    label: 'Default node timeout',
    aliases: ['workflow timeout', 'node timeout'],
    help: "How long a node runs before it's marked timed out, unless it sets its own.",
    page: 'workflows',
    section: 'defaults',
    value: { kind: 'number', min: 5, max: 600, step: 5, spokenUnit: 'seconds' },
    default: 120,
    example: 'set the default node timeout to five minutes',
  }),
  defineSetting({
    key: 'workflowRunHistoryCap',
    label: 'Runs kept per workflow',
    aliases: ['workflow run history', 'runs kept'],
    help: 'Oldest finished runs are dropped once a workflow passes this count. A run still in progress is never evicted.',
    page: 'workflows',
    section: 'run-history',
    value: { kind: 'number', min: 1, max: 100, step: 1, spokenUnit: 'count' },
    default: 20,
    example: 'keep 50 runs per workflow',
  }),
];
