import { BrandSlider, useDisabledFeatures, useEntitlements, useRemoteConfig } from '@midnite/studio-frame';
import { FEATURE_OFF_REASON, isViewOff } from '@midnite/studio-shared';
import { SettingsAccordion } from '../settings-section';
import { LuFilter, LuLayoutList, LuPanelLeft, LuRefreshCw } from 'react-icons/lu';

import { SettingsSwitchRow } from '../../../components/form/settings-switch-row';
import { Accordion as SectionAccordion } from '../../../components/accordion/accordion';
import { categoryIconFor } from '../../../components/nav-category-icons';
import { FORGE_GATED_VIEWS, useForgeViewAvailability } from '../../../components/forge-view-availability';
import { accessForRailItem } from '../../../components/module-access';
import {
  ALL_RAIL_ITEMS,
  CORE_NAV_ITEMS,
  orderRailGroups,
  railItemHref,
  railItemTab,
  type RailNavItem,
} from '../../../components/nav-groups';
import { isNavItemVisible, isOptimizerGatedOff } from '../../../components/nav-visibility';
import { useGitForgeKind } from '../../../components/use-git-forge-kind';
import { useUiStore, VIEW_IDS, type NavMode, type ViewId } from '../../../store/ui-store';
import {
  ALL_SECTIONS,
  childrenOf,
  filtersByDefault,
  VIEW_FILTERS,
  type SectionKey,
} from '../../repos/view-sections';
import { Choice, Field } from './controls';

/**
 * The repositories sidebar's settings page.
 *
 * The panel's funnel button flips one view's narrowing at a time, from inside
 * that view; this page is the same setting seen whole — every view's answer in
 * one column, plus the way back to the defaults. Both write
 * `sectionFilters`, so flipping a row here is immediately what the funnel
 * button reads, and vice versa.
 */

/** The rail's names for the views, so the two lists read as one vocabulary. */
const VIEW_LABELS: Record<ViewId, string> = {
  landing: 'Home',
  dashboard: 'Dashboard',
  books: 'Books',
  startup: 'Startup',
  notes: 'Notes',
  knowledge: 'Knowledge',
  chats: 'Chats',
  files: 'Explorer',
  search: 'Search',
  tests: 'Tests',
  database: 'Database',
  graph: 'Timeline',
  actions: 'Actions',
  reviews: 'Reviews',
  tasks: 'Tasks',
  history: 'History',
  'git-host': 'Self-Hosted',
  councils: 'Councils',
  workflows: 'Graphs',
  prompts: 'Prompts',
  media: 'Media',
  assets: 'Assets',
  environments: 'Environments',
  'game-engine': 'Game Engine',
  science: 'Science',
  health: 'Health',
  browser: 'Browser',
  models: 'Models',
  agents: 'Agents',
  sessions: 'Sessions',
  optimizer: 'Optimizer',
  monitor: 'Monitor',
  vault: 'Vault',
  capture: 'Capture',
  vanguard: 'Guardian',
  apiClient: 'API Client',
  settings: 'Settings',
};


/**
 * The sidebar's own section headings, reused as the filter's vocabulary.
 *
 * `branches` and `forge` are placeholders in the sense that `SectionKey`
 * widened for them in Phase 28 Theme A before any `VIEW_FILTERS` entry named
 * one directly — `Record<SectionKey, string>` makes an incomplete label map
 * a compile error rather than an `undefined` string. `branches` and `forge`
 * are used by `describeNarrowed` below, which reads the nesting these labels
 * imply. `stashes` was the same kind of placeholder until Phase 22 Theme B
 * gave it a body in `repos-panel.tsx`'s `SECTION_BODY`.
 */
const SECTION_LABELS: Record<SectionKey, string> = {
  local: 'Local',
  remotes: 'Remotes',
  tags: 'Tags',
  worktrees: 'Worktrees',
  branches: 'Branches',
  forge: 'Forge',
  stashes: 'Stashes',
  actions: 'Actions',
  reviews: 'Reviews',
  issues: 'Issues',
  tests: 'Tests',
};

/**
 * Collapses a set of leaf sections to parent names wherever every one of a
 * parent's children is present — "Branches", not "Local and Remotes" — and
 * leaves a section naming only some of a parent's children exactly as given.
 * Order-preserving against `ALL_SECTIONS`, so the result reads in tree order
 * regardless of the input's own order.
 *
 * A pure function of `SectionKey`s rather than of `ViewId` so it is testable
 * against inputs `VIEW_FILTERS` does not happen to produce today — no entry
 * currently names every child of a parent, which is exactly the case this
 * exists for.
 */
export function summarizeSections(sections: readonly SectionKey[]): readonly SectionKey[] {
  const admitted = new Set(sections);
  for (const key of ALL_SECTIONS) {
    const children = childrenOf(key);
    if (children.length > 0 && children.every((child) => admitted.has(child))) {
      children.forEach((child) => admitted.delete(child));
      admitted.add(key);
    }
  }
  return ALL_SECTIONS.filter((key) => admitted.has(key));
}

/**
 * What "narrowed" means for one view, in the sidebar's own section names —
 * spelt out from `VIEW_FILTERS` rather than written by hand, so a view whose
 * narrowing changes cannot leave a stale description here.
 */
function describeNarrowed(view: ViewId): string {
  const filter = VIEW_FILTERS[view];
  const names = summarizeSections(filter.sections)
    .map((key) => SECTION_LABELS[key])
    .join(' and ');
  return filter.dirtyOnly ? `${names} only, and only checkouts with changes` : `${names} only`;
}

/** Why the sidenav isn't showing a row whatever its switch says (`off`), or where that happens (`note`). */
type RowAvailability = { off?: string; note?: string };

/** The same gates `app.tsx`'s rail filter applies, beyond the user's own switches. */
function useRowAvailability(): (item: RailNavItem) => RowAvailability {
  const disabled = useDisabledFeatures();
  const optimizerEnabled = useUiStore((s) => s.optimizerEnabled);
  const isForgeViewAvailable = useForgeViewAvailability(useUiStore((s) => s.selectedRepoId));
  const remoteConfig = useRemoteConfig();
  const entitlements = useEntitlements();

  return (item) => {
    if (isViewOff(disabled, item.view)) return { off: FEATURE_OFF_REASON };
    if (isOptimizerGatedOff(item.view, optimizerEnabled)) return { off: 'Off until Settings ▸ Workspace Optimizer is on' };
    if (accessForRailItem(item, remoteConfig, entitlements).state === 'hidden') return { off: 'Not available yet' };
    // Not `off`: the choice still applies to repositories whose forge has it.
    if (FORGE_GATED_VIEWS.includes(item.view) && !isForgeViewAvailable(item.view)) {
      return { note: "Not offered by this repository's forge" };
    }
    return {};
  };
}

/**
 * One "Rail destinations" row, one per sidenav row — `SettingsSwitchRow` (the settings pages' shared full-row
 * switch), so the row is the whole hit target. Every row stays listed even when the sidenav is not showing it;
 * one the user can't bring back from here is disabled and says why, keeping their choice for when it returns.
 */
function SidenavRow({ item, availability }: { item: RailNavItem; availability: RowAvailability }) {
  const { view, label, description, icon: Icon } = item;
  const tab = railItemTab(item);
  const navVisibility = useUiStore((s) => s.navVisibility);
  const setNavViewVisible = useUiStore((s) => s.setNavViewVisible);
  const setNavItemVisible = useUiStore((s) => s.setNavItemVisible);
  const key = tab === undefined ? view : `${view}/${tab}`;

  return (
    <SettingsSwitchRow
      settingKey={`navVisibility.${key}`}
      id={key}
      label={label}
      description={description}
      note={availability.off ?? availability.note}
      disabled={availability.off !== undefined}
      icon={<Icon aria-hidden className="h-4 w-4 shrink-0" />}
      title={availability.off ?? `Show ${label} in the sidenav`}
      on={isNavItemVisible(navVisibility, view, tab)}
      onToggle={(_id, next) => (tab === undefined ? setNavViewVisible(view, next) : setNavItemVisible(view, tab, next))}
      className="min-h-8 !gap-2 !px-1.5 !py-1 !text-xs"
    />
  );
}

/** Accordion id for the persisted fold state — independent of the rail's own `collapsedNavSections`. */
export const RAIL_GROUPS_ACCORDION_ID = 'settings-rail-groups';

function RailDestinations() {
  // The rail's own order, so the two lists read alike; the groups are reordered by dragging them on the rail.
  const navGroupOrder = useUiStore((s) => s.navGroupOrder);
  const availabilityOf = useRowAvailability();
  const forgeKind = useGitForgeKind(useUiStore((s) => s.selectedRepoId));
  /*
    One bordered container, divided into blocks: the Core rows, then one
    block per group. Each block wears a faint foreground tint (a low-alpha
    token, so it reads on both themes) and every row inside is separated by a
    hairline. Group children are inset under the header's chevron + icon
    (`pl-6`) so they nest visibly and line up with each other; the Core rows
    have no header, so they sit at the container's plain inset.
  */
  return (
    <div
      data-testid="rail-destinations"
      className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-md border border-border/60"
    >
      <div className="divide-y divide-border/60 bg-foreground/[0.03] px-1.5">
        {CORE_NAV_ITEMS.map((item) => (
          <SidenavRow key={item.view} item={item} availability={availabilityOf(item)} />
        ))}
      </div>
      {orderRailGroups(navGroupOrder).map((group) => {
        const { Icon, color } = categoryIconFor(group.key, forgeKind);
        return (
          <div key={group.key} data-rail-group={group.key} className="bg-foreground/[0.03] px-1.5">
            <SectionAccordion
              id={RAIL_GROUPS_ACCORDION_ID}
              sections={[
                {
                  id: group.key,
                  title: group.title,
                  icon: <Icon aria-hidden className="h-4 w-4" style={{ color }} />,
                  children: (
                    <div className="ml-4 flex flex-col divide-y divide-border/60 border-t border-border/60 pl-2">
                      {group.items.map((item) => (
                        <SidenavRow key={railItemHref(item)} item={item} availability={availabilityOf(item)} />
                      ))}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        );
      })}
    </div>
  );
}

function ViewRow({ view }: { view: ViewId }) {
  const override = useUiStore((s) => s.sectionFilters[view]);
  const setSectionFilter = useUiStore((s) => s.setSectionFilter);
  const narrowedByDefault = filtersByDefault(view);
  const narrowed = override ?? narrowedByDefault;

  const options: [boolean, string, string][] = [
    [true, 'Narrowed', describeNarrowed(view)],
    [false, 'Everything', 'Every section, every checkout'],
  ];

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="min-w-0 truncate text-xs">
        {VIEW_LABELS[view]}
        {/*
          Which of the two the view would do on its own — visible, not just in
          the reset button's promise, or "back to defaults" is a jump into the
          dark for anyone who has flipped a few rows and forgotten which.
        */}
        <span className="ml-1.5 text-[11px] text-muted-foreground">
          {narrowedByDefault ? 'narrowed by default' : 'everything by default'}
        </span>
      </span>
      <div role="radiogroup" aria-label={VIEW_LABELS[view]} className="flex shrink-0 gap-1">
        {options.map(([value, label, title]) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={narrowed === value}
            title={title}
            onClick={() => setSectionFilter(view, value)}
            className={`h-6 rounded-md border px-2 text-xs transition-colors ${
              narrowed === value
                ? 'border-primary bg-primary/10 text-foreground'
                : 'border-border text-muted-foreground hover:bg-accent'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SidebarPage() {
  const overrides = useUiStore((s) => s.sectionFilters);
  const resetSectionFilters = useUiStore((s) => s.resetSectionFilters);
  const anyOverride = Object.keys(overrides).length > 0;
  /*
    Nav mode lives in the UI store, not the appearance store: it is the shape of
    the window rather than a theme token, and `AppFrame` reads it straight off
    `useUiStore` (see `app.tsx`). The rail's chevron is the same setting seen
    from the other side — a two-state pin between `auto` and `expanded` — so
    both controls write the one field and each reflects the other immediately.

    Moved here from Appearance: locking the nav is a sidebar decision, and this
    page is where someone looking for it looks. Locked closed really means
    closed — the rail never hover-expands in that mode; each item names itself
    in a tooltip instead (that behaviour is `AppFrame`'s, keyed off this value).
  */
  const navMode = useUiStore((s) => s.navMode);
  const setNavMode = useUiStore((s) => s.setNavMode);
  const autoFetchIntervalMs = useUiStore((s) => s.autoFetchIntervalMs);
  const setAutoFetchIntervalMs = useUiStore((s) => s.setAutoFetchIntervalMs);
  const autoFetchEnabled = useUiStore((s) => s.autoFetchEnabled);
  const setAutoFetchEnabled = useUiStore((s) => s.setAutoFetchEnabled);
  const navVisibility = useUiStore((s) => s.navVisibility);
  const resetNavVisibility = useUiStore((s) => s.resetNavVisibility);
  const hiddenNavCount = ALL_RAIL_ITEMS.filter(
    (item) => !isNavItemVisible(navVisibility, item.view, railItemTab(item)),
  ).length;

  return (
    <div className="flex flex-col gap-3">
      <SettingsAccordion title="Navigation" icon={<LuPanelLeft className="h-4 w-4" />} defaultOpen>
        <div className="p-3">
          <Choice<NavMode>
            settingKey="navMode"
            label="Side navigation"
            hint="Lock the nav open or closed, or let it stay collapsed and expand on hover."
            value={navMode}
            onChange={setNavMode}
            options={[
              ['auto', 'Auto', 'Collapsed; expands on hover'],
              ['expanded', 'Locked open', 'Always expanded'],
              [
                'collapsed',
                'Locked closed',
                'Always the icon bar — never expands, items show tooltips',
              ],
            ]}
          />
        </div>
      </SettingsAccordion>

      <SettingsAccordion
        title="Sidenav"
        icon={<LuLayoutList className="h-4 w-4" />}
        count={hiddenNavCount || undefined}
        defaultOpen
      >
        <div className="flex flex-col gap-4 p-3">
          <Field
            label="Rail destinations"
            hint="Show or hide each item in the left rail. Views with every item hidden are not reachable from their keyboard shortcuts either. Settings stays in the rail footer."
          >
            <RailDestinations />
          </Field>
          <Field label="Reset" hint="Show every rail destination again.">
            <button
              type="button"
              onClick={resetNavVisibility}
              disabled={hiddenNavCount === 0}
              className="h-6 w-fit rounded-md border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              Show all destinations
            </button>
          </Field>
        </div>
      </SettingsAccordion>

      <SettingsAccordion
        title="View filters"
        icon={<LuFilter className="h-4 w-4" />}
        count={Object.keys(overrides).length || undefined}
        defaultOpen
      >
        <div className="flex flex-col gap-4 p-3">
          <Field
            label="What each view shows"
            hint="Views that are a question about a subset — Changes, Actions, Tests — arrive narrowed to it; the rest start with the whole tree. This is the setting the panel's own filter button flips, one view at a time."
          >
            <div className="flex flex-col gap-1.5">
              {/*
                Every view but the landing page, which renders no repository
                sidebar at all — a narrowing row for it would be a control
                over nothing.
              */}
              {VIEW_IDS.filter((view) => view !== 'landing').map((view) => (
                <ViewRow key={view} view={view} />
              ))}
            </div>
          </Field>

          <Field
            label="Reset"
            hint="Forget every per-view choice above and let each view decide again."
          >
            <button
              type="button"
              onClick={resetSectionFilters}
              disabled={!anyOverride}
              className="h-6 w-fit rounded-md border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              Reset to view defaults
            </button>
          </Field>
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Repository Sync" icon={<LuRefreshCw className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-4 p-3">
          <SettingsSwitchRow
            settingKey="autoFetchEnabled"
            id="auto-fetch-enabled"
            label="Automatically fetch every listed repository"
            description="Runs in the background, in main — once for the whole app regardless of how many windows are open — paused while no window is visible or the machine is idle/locked (Phase 84 Theme B)."
            on={autoFetchEnabled}
            onToggle={(_id, next) => setAutoFetchEnabled(next)}
          />

          <Field
            settingKey="autoFetchIntervalMs"
            label="Auto fetch interval"
            hint="Fetch all listed repositories automatically. Range is 10s to 10m."
          >
            <div className="flex items-center gap-4">
              <BrandSlider
                min={10}
                max={600}
                step={1}
                disabled={!autoFetchEnabled}
                value={autoFetchIntervalMs ? Math.round(autoFetchIntervalMs / 1000) : 60}
                onValueChange={(next) => setAutoFetchIntervalMs(next * 1000)}
                className="flex-1 disabled:opacity-50"
              />
              <input
                type="number"
                min="10"
                max="600"
                disabled={!autoFetchEnabled}
                value={autoFetchIntervalMs ? Math.round(autoFetchIntervalMs / 1000) : 60}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  if (isNaN(val)) return;
                  setAutoFetchIntervalMs(Math.max(10, Math.min(600, val)) * 1000);
                }}
                className="w-20 rounded-md border border-border bg-background px-2 py-1 text-xs disabled:opacity-50"
              />
              <span className="text-xs text-muted-foreground">seconds</span>
            </div>
          </Field>
        </div>
      </SettingsAccordion>
    </div>
  );
}
