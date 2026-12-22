import { LuPanelBottom } from 'react-icons/lu';

import { Field } from '../form/field';
import { SettingsSwitchRow } from '../form/settings-switch-row';
import {
  isRightStatusSegmentVisible,
  useStatusBarPrefsStore,
} from '../prefs/status-bar-prefs-store';
import { SettingsAccordion } from './settings-section';

export type StatusBarSettingsItem = {
  id: string;
  label: string;
  description?: string;
};

/** Default configurable right-side items for suite apps that mount the monitor segment. */
export const SUITE_STATUS_BAR_RIGHT_ITEMS: readonly StatusBarSettingsItem[] = [
  {
    id: 'monitor',
    label: 'System monitor',
    description: 'CPU, memory, and machine vitals readout (on by default).',
  },
];

export type StatusBarSettingsSectionProps = {
  /** Configurable right-side items offered by the current app. Defaults to `SUITE_STATUS_BAR_RIGHT_ITEMS`. */
  items?: readonly StatusBarSettingsItem[];
  defaultOpen?: boolean;
};

/**
 * Settings section controlling visibility of right-side status bar (footer) items.
 *
 * Shared by Studio and every suite app through `SuiteAppearancePage`.
 * MCP, Notifications, and the quick-access FAB are always shown and are not
 * listed as switches here.
 */
export function StatusBarSettingsSection({
  items = SUITE_STATUS_BAR_RIGHT_ITEMS,
  defaultOpen = false,
}: StatusBarSettingsSectionProps) {
  const rightItems = useStatusBarPrefsStore((s) => s.rightItems);
  const setRightItemVisible = useStatusBarPrefsStore((s) => s.setRightItemVisible);

  if (items.length === 0) return null;

  return (
    <SettingsAccordion
      title="Status Bar"
      icon={<LuPanelBottom className="h-4 w-4" />}
      defaultOpen={defaultOpen}
    >
      <div className="flex flex-col gap-4 p-3">
        <Field
          label="Right-side items"
          hint="Choose which optional items appear on the right side of the footer. System monitor is on by default; other optional items are opt-in. MCP, notifications, and the quick-access button are always shown."
        >
          <ul className="flex flex-col">
            {items.map((item) => (
              <li key={item.id}>
                <SettingsSwitchRow
                  id={item.id}
                  label={item.label}
                  {...(item.description ? { description: item.description } : {})}
                  on={isRightStatusSegmentVisible(item.id, rightItems)}
                  onToggle={(_id, next) => setRightItemVisible(item.id, next)}
                />
              </li>
            ))}
          </ul>
        </Field>
      </div>
    </SettingsAccordion>
  );
}
