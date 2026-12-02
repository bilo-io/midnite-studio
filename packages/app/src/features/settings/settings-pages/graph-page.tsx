import { SettingsAccordion } from '../settings-section';
import { LuActivity, LuBot, LuColumns3, LuGitBranch, LuNetwork, LuRows3 } from 'react-icons/lu';

import { KnowledgeStylePicker, useKnowledgeFiltersStore } from '@midnite/studio-frame';
import { SettingsSwitchRow } from '../../../components/form/settings-switch-row';
import { useUiStore } from '../../../store/ui-store';
import { ActivityTimelineSettings } from '../activity-timeline-settings';
import { GraphDensityPicker } from '../density-picker';
import { GraphThemePicker } from '../graph-theme-picker';
import { ProvenanceMarkPicker } from '../provenance-mark-picker';

/**
 * How the graph is drawn: the style, the knowledge graph presentation style,
 * then the density, then the agent mark.
 *
 * Three independent axes, in the order they matter — style decides what the
 * graph looks like, density only how much of it fits, and the agent mark only
 * how loudly a commit names the agent that touched it. The density preview
 * reads the chosen style's numbers, so picking a style above changes the
 * illustration below.
 */
export function GraphPage() {
  const graphShowCi = useUiStore((s) => s.graphShowCi);
  const setGraphShowCi = useUiStore((s) => s.setGraphShowCi);
  const rendererVariant = useUiStore((s) => s.rendererVariant);
  const setRendererVariant = useUiStore((s) => s.setRendererVariant);
  return (
    <div className="flex flex-col gap-3">
      <SettingsAccordion title="Style" icon={<LuGitBranch className="h-4 w-4" />} defaultOpen>
        <div className="p-3">
          <GraphThemePicker />
        </div>
      </SettingsAccordion>

      <SettingsAccordion
        title="Knowledge graph presentation"
        icon={<LuNetwork className="h-4 w-4" />}
        defaultOpen
      >
        <div className="p-3">
          <KnowledgeStylePicker
            activeId={rendererVariant}
            onSelect={(id) => {
              setRendererVariant(id);
              useKnowledgeFiltersStore.getState().setRendererVariant(id);
            }}
          />
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Row density" icon={<LuRows3 className="h-4 w-4" />} defaultOpen>
        <div className="p-3">
          <GraphDensityPicker />
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Agent provenance" icon={<LuBot className="h-4 w-4" />} defaultOpen>
        <div className="p-3">
          <ProvenanceMarkPicker />
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Columns" icon={<LuColumns3 className="h-4 w-4" />} defaultOpen>
        <div className="p-3">
          <SettingsSwitchRow
            settingKey="graphShowCi"
            id="graph-show-ci"
            label="CI column"
            description="A status mark per commit with workflow runs, between the branch column and the lanes. Click one to open its run."
            on={graphShowCi}
            onToggle={(_id, next) => setGraphShowCi(next)}
          />
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Activity timeline" icon={<LuActivity className="h-4 w-4" />} defaultOpen>
        <div className="p-3">
          <ActivityTimelineSettings />
        </div>
      </SettingsAccordion>
    </div>
  );
}
