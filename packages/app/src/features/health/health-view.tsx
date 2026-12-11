import { HealthPane } from '@midnite/studio-module-health/renderer';

import { useHealthUi, type HealthTab } from './health-ui-store';

const VALID_TABS = new Set<string>(['today', 'biometrics', 'nutrition', 'workouts', 'progress']);

export function HealthView() {
  const tab = useHealthUi((s) => s.tab);
  const setTab = useHealthUi((s) => s.setTab);
  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <HealthPane
        view={tab}
        onView={(next) => {
          if (VALID_TABS.has(next)) setTab(next as HealthTab);
        }}
      />
    </div>
  );
}

export default HealthView;
