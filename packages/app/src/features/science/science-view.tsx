import { SciencePane } from '@midnite/studio-module-science/renderer';

import { useScienceUi, type ScienceTab } from './science-ui-store';

export function ScienceView() {
  const tab = useScienceUi((s) => s.tab);
  const setTab = useScienceUi((s) => s.setTab);
  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <SciencePane
        view={tab}
        onView={(next) => {
          if (next === 'notebooks' || next === 'templates') setTab(next as ScienceTab);
        }}
      />
    </div>
  );
}

export default ScienceView;
