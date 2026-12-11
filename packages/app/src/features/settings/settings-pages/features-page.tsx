import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { LuLock, LuToggleRight } from 'react-icons/lu';

import { SettingsSwitchRow, useFeatureTogglesStore, useFrameChrome } from '@midnite/studio-frame';
import {
  dependentsOf,
  FEATURE_TOGGLE_IDS,
  featureForView,
  featureToggle,
  isFeatureOn,
  requirementsOf,
  type FeatureToggleId,
} from '@midnite/studio-shared';

import { categoryIconFor } from '../../../components/nav-category-icons';
import {
  CORE_GROUP_KEY,
  CORE_NAV_ITEMS,
  orderRailGroups,
  RAIL_GROUPS,
  type RailGroupKey,
  type RailNavItem,
} from '../../../components/nav-groups';
import { bridge } from '../../../services/bridge';
import { useUiStore } from '../../../store/ui-store';
import { SettingsAccordion } from '../settings-section';

/** What can never be switched off, and why — listed so the page accounts for every feature. */
const ALWAYS_ON: readonly { label: string; why: string }[] = [
  { label: 'Terminal', why: 'Every agent and tool runs in it.' },
  { label: 'Settings', why: 'This page lives here.' },
  { label: 'Accounts', why: 'Forge, model and agent sign-ins live here.' },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const labels = (ids: readonly FeatureToggleId[]): string => ids.map((id) => featureToggle(id).label).join(', ');

/** The row's second line: what it is, what it needs, what needs it, and when a switch takes hold. */
export function featureRowDescription(id: FeatureToggleId): string {
  const spec = featureToggle(id);
  const needs = requirementsOf(id).filter((other) => other !== id);
  const neededBy = dependentsOf(id);
  return [
    spec.description,
    needs.length > 0 ? `Needs ${labels(needs)}.` : '',
    neededBy.length > 0 ? `${labels(neededBy)} ${neededBy.length === 1 ? 'needs' : 'need'} this.` : '',
    spec.restart ? 'Background work stops after a restart.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The section holding the toggles no rail row shows: panels (the browser pane, Companion…) and tools. */
export const PANELS_SECTION_KEY = 'panels';

export type FeatureSectionKey = RailGroupKey | typeof CORE_GROUP_KEY | typeof PANELS_SECTION_KEY;

/** A toggle as one rail group shows it: the switch, and the names of the group's rail rows it covers. */
export type FeatureSectionToggle = { id: FeatureToggleId; railLabels: string[] };

export type FeatureSection = {
  key: FeatureSectionKey;
  title: string;
  /** Toggles whose switch is drawn here: the first rail group (in default order) that shows one of their views. */
  toggles: FeatureSectionToggle[];
  /** Toggles whose switch sits in another group, but which this group also shows rows of (Media's tabs under GameDev). */
  follows: FeatureSectionToggle[];
  /** The group's rail rows no toggle owns: part of the git client or the frame, so never off. */
  alwaysOn: string[];
};

const railSections = (): { key: RailGroupKey | typeof CORE_GROUP_KEY; title: string; items: readonly RailNavItem[] }[] => [
  { key: CORE_GROUP_KEY, title: 'Core', items: CORE_NAV_ITEMS },
  ...RAIL_GROUPS,
];

/**
 * The Features page's sections, read off the rail so the two cannot drift: Core, then each rail group in the
 * user's rail order (its title, and its rows' labels), then "Panels and tools" for the toggles with no rail row.
 * A toggle's switch sits in the first group that shows it in the rail's DEFAULT order, so dragging groups on
 * the rail never moves a switch to the group that merely follows it.
 */
export function featurePageSections(navGroupOrder: unknown): FeatureSection[] {
  const home = new Map<FeatureToggleId, RailGroupKey | typeof CORE_GROUP_KEY>();
  for (const group of railSections()) {
    for (const item of group.items) {
      const owner = featureForView(item.view);
      if (owner !== undefined && !home.has(owner)) home.set(owner, group.key);
    }
  }
  const ordered = [railSections()[0]!, ...orderRailGroups(navGroupOrder)];
  const sections: FeatureSection[] = ordered.map((group) => {
    const byToggle = new Map<FeatureToggleId, string[]>();
    const alwaysOn: string[] = [];
    for (const item of group.items) {
      const owner = featureForView(item.view);
      if (owner === undefined) {
        if (!alwaysOn.includes(item.label)) alwaysOn.push(item.label);
        continue;
      }
      const labels = byToggle.get(owner) ?? [];
      if (!labels.includes(item.label)) labels.push(item.label);
      byToggle.set(owner, labels);
    }
    const entries = [...byToggle].map(([id, railLabels]) => ({ id, railLabels }));
    return {
      key: group.key,
      title: group.title,
      toggles: entries.filter((entry) => home.get(entry.id) === group.key),
      follows: entries.filter((entry) => home.get(entry.id) !== group.key),
      alwaysOn,
    };
  });
  sections.push({
    key: PANELS_SECTION_KEY,
    title: 'Panels and tools',
    toggles: FEATURE_TOGGLE_IDS.filter((id) => !home.has(id)).map((id) => ({ id, railLabels: [] })),
    follows: [],
    alwaysOn: [],
  });
  return sections;
}

/** The rail rows a switch covers, when they are not simply the switch's own name. */
function railNote({ id, railLabels }: FeatureSectionToggle): string {
  const label = featureToggle(id).label;
  if (railLabels.length === 0 || (railLabels.length === 1 && railLabels[0] === label)) return '';
  return `On the rail: ${railLabels.join(', ')}.`;
}

function sectionIcon(key: FeatureSectionKey): ReactNode {
  if (key === PANELS_SECTION_KEY) return <LuToggleRight className="h-4 w-4" />;
  const { Icon, color } = categoryIconFor(key);
  return <Icon aria-hidden className="h-4 w-4" style={{ color }} />;
}

/**
 * Settings ▸ Features (Phase 135 Theme D) — one switch per feature, grouped as the rail groups them. Off hides the
 * feature everywhere and stops its work in main; its data stays until "Delete data" is used on a feature that is off.
 */
export function FeaturesPage() {
  const dialogs = useFrameChrome().useDialogs();
  const disabled = useFeatureTogglesStore((s) => s.disabled);
  const setEnabled = useFeatureTogglesStore((s) => s.setEnabled);
  const navGroupOrder = useUiStore((s) => s.navGroupOrder);
  const sections = useMemo(() => featurePageSections(navGroupOrder), [navGroupOrder]);
  const [notice, setNotice] = useState<string | null>(null);

  const toggle = useCallback(
    (id: FeatureToggleId, on: boolean) => {
      setNotice(null);
      const label = featureToggle(id).label;
      if (on) {
        const alsoOn = requirementsOf(id).filter((other) => other !== id && disabled.includes(other));
        setEnabled(id, true);
        if (alsoOn.length > 0) setNotice(`Turned on ${labels(alsoOn)} too — ${label} needs it.`);
        return;
      }
      const dependents = dependentsOf(id).filter((other) => isFeatureOn(disabled, other));
      if (dependents.length === 0) {
        setEnabled(id, false);
        return;
      }
      dialogs.confirm({
        title: `Turn off ${label}?`,
        body: `${labels(dependents)} ${dependents.length === 1 ? 'needs' : 'need'} ${label}, so ${dependents.length === 1 ? 'it is' : 'they are'} turned off too. Data is kept.`,
        confirmLabel: `Turn off ${dependents.length + 1} features`,
        blastRadius: null,
        onConfirm: () => setEnabled(id, false),
      });
    },
    [dialogs, disabled, setEnabled],
  );

  const deleteData = useCallback(
    async (id: FeatureToggleId) => {
      const api = bridge()?.features;
      if (!api) return;
      setNotice(null);
      const spec = featureToggle(id);
      const { files } = await api.describeData({ feature: id });
      const storeKeys = spec.data.storeKeys.filter((key) => {
        try {
          return window.localStorage.getItem(key) !== null;
        } catch {
          return false;
        }
      });
      const total = files.reduce((sum, file) => sum + file.bytes, 0);
      dialogs.confirm({
        title: `Delete ${spec.label}'s data?`,
        body: `${spec.label} is off. Its files go to the Trash and its saved view state is cleared; switching it back on starts empty.`,
        confirmLabel: 'Delete data',
        danger: true,
        blastRadiusKind: 'files',
        blastRadius:
          files.length === 0 ? null : { count: files.length, sample: files.map((f) => ({ sha: formatBytes(f.bytes), subject: f.path })) },
        warnings: [
          files.length === 0 ? 'No files on disk.' : `${files.length} item${files.length === 1 ? '' : 's'}, ${formatBytes(total)} in all.`,
          storeKeys.length === 0 ? 'No saved view state.' : `Saved view state cleared: ${storeKeys.join(', ')}.`,
          spec.data.vault.length === 0 ? 'No vault entries.' : `Vault entries kept: ${spec.data.vault.join(', ')}.`,
        ],
        onConfirm: () => {
          void api.deleteData({ feature: id }).then((out) => {
            if (!out.ok) {
              setNotice(out.message);
              return;
            }
            for (const key of storeKeys) {
              try {
                window.localStorage.removeItem(key);
              } catch {
                // Storage blocked: nothing to clear.
              }
            }
            setNotice(
              `Deleted ${spec.label}'s data: ${out.removedFiles} item${out.removedFiles === 1 ? '' : 's'} (${formatBytes(out.removedBytes)}) moved to the Trash${storeKeys.length > 0 ? `, ${storeKeys.length} saved state cleared` : ''}.`,
            );
          });
        },
      });
    },
    [dialogs],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="features-page">
      <p className="px-1 text-xs text-muted-foreground">
        Switch off what you do not use. An off feature leaves the rail, the palette and its shortcuts, and stops its
        background work. Its data is kept until you delete it.
      </p>
      {notice ? (
        <p role="status" className="rounded-md border border-border/60 bg-foreground/[0.03] px-2 py-1.5 text-xs text-foreground">
          {notice}
        </p>
      ) : null}
      {sections.map((section) => {
        if (section.toggles.length === 0 && section.follows.length === 0 && section.alwaysOn.length === 0) return null;
        const offCount = section.toggles.filter(({ id }) => !isFeatureOn(disabled, id)).length;
        return (
          <SettingsAccordion
            key={section.key}
            title={section.title}
            icon={sectionIcon(section.key)}
            count={offCount || undefined}
            defaultOpen
          >
            <div className="flex flex-col divide-y divide-border/60 px-3 py-1" data-feature-group={section.key}>
              {section.toggles.map((entry) => {
                const { id } = entry;
                const on = isFeatureOn(disabled, id);
                const spec = featureToggle(id);
                return (
                  <div key={id} className="flex flex-col gap-1 py-1.5" data-feature-row={id}>
                    <SettingsSwitchRow
                      id={`feature-${id}`}
                      testId={`feature-switch-${id}`}
                      label={spec.label}
                      description={[railNote(entry), featureRowDescription(id)].filter(Boolean).join(' ')}
                      title={on ? `Turn off ${spec.label}` : `Turn on ${spec.label}`}
                      on={on}
                      onToggle={(_rowId, next) => toggle(id, next)}
                    />
                    {!on && (spec.data.files.length > 0 || spec.data.storeKeys.length > 0) ? (
                      <button
                        type="button"
                        data-testid={`feature-delete-${id}`}
                        onClick={() => void deleteData(id)}
                        className="h-6 w-fit rounded-md border border-destructive/50 px-2 text-xs text-destructive transition-colors hover:bg-destructive/10"
                      >
                        Delete this feature's data…
                      </button>
                    ) : null}
                  </div>
                );
              })}
              {section.follows.map(({ id, railLabels }) => {
                const spec = featureToggle(id);
                return (
                  <div key={id} className="flex flex-col py-1.5 text-xs" data-feature-follows={id}>
                    <span className="font-medium text-foreground">{railLabels.join(', ')}</span>
                    <span className="text-muted-foreground">
                      Switched with {spec.label} ({isFeatureOn(disabled, id) ? 'on' : 'off'}).
                    </span>
                  </div>
                );
              })}
              {section.alwaysOn.length > 0 ? (
                <div className="flex items-center gap-1.5 py-1.5 text-xs text-muted-foreground" data-feature-always-on={section.key}>
                  <LuLock aria-hidden className="h-3 w-3 shrink-0" />
                  <span>Always on: {section.alwaysOn.join(', ')}</span>
                </div>
              ) : null}
            </div>
          </SettingsAccordion>
        );
      })}
      <SettingsAccordion title="Always on" icon={<LuLock className="h-4 w-4" />} defaultOpen>
        <ul className="flex flex-col divide-y divide-border/60 px-3 py-1">
          {ALWAYS_ON.map((item) => (
            <li key={item.label} className="flex flex-col py-1.5 text-xs">
              <span className="font-medium text-foreground">{item.label}</span>
              <span className="text-muted-foreground">{item.why}</span>
            </li>
          ))}
        </ul>
      </SettingsAccordion>
    </div>
  );
}
