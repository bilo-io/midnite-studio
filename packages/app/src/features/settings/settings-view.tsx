import { lazy, Suspense } from 'react';

import { SettingsView as FrameSettingsView, useDisabledFeatures, type SettingsPageDef } from '@midnite/studio-frame';
import { featureForSettingsPage } from '@midnite/studio-shared';
import { optimizerSettingsPages } from '@midnite/studio-feature-optimizer/renderer';

import { FeatureOffState } from '../../components/feature-off-state';
import { LIVE_SETTING_SPECS, settingTryHints } from './setting-registry';
import { SETTINGS_PAGE_ICON } from '../../components/nav-icons';
import {
  SETTINGS_PAGES,
  useUiStore,
  type SettingsGroupId,
  type SettingsPageId,
} from '../../store/ui-store';
import { ForgejoSettingsView } from '@midnite/studio-feature-forge-host/renderer';
import { VanguardSettingsPage } from '@midnite/studio-feature-vanguard/renderer';


import { AccountPage } from './settings-pages/account/account-page';
import { AccountsPage } from './settings-pages/accounts-page';
import { ActivityPage } from './settings-pages/activity-page';
import { AgentPage } from './settings-pages/agent-page';
import { ApiClientPage } from './settings-pages/api-client-page';
import { AppearancePage } from './settings-pages/appearance-page';
import { WebAppsPage } from './settings-pages/web-apps-page';
import { BrowserPage } from './settings-pages/browser-page';
import { CliPage } from './settings-pages/cli-page';
import { CompanionPage } from './settings-pages/companion-page';
import { DiffPage } from './settings-pages/diff-page';
import { FeaturesPage } from './settings-pages/features-page';
import { GitSafetyPage } from './settings-pages/git-safety-page';
import { GraphPage } from './settings-pages/graph-page';
import { HealthPage } from './settings-pages/health-page';
import { STUDIO_MCP_TOOL_MANIFESTS } from '../../compose/mcp-tool-manifests';
import { McpToolsView } from '@midnite/studio-feature-mcp-tools/renderer';
import { useActiveWorktree } from '../../services/use-status';
import { MonitorPage } from './settings-pages/monitor-page';
import { OllamaSettingsPage } from './settings-pages/ollama-page';
import { PermissionsPage } from './settings-pages/permissions-page';
import { PrivacyPage } from './settings-pages/privacy-page';
import { ProjectsPage } from './settings-pages/projects-page';
import { ReviewsPage } from './settings-pages/reviews-page';
import { ScreenLockPage } from './settings-pages/screen-lock-page';
import { SearchSettingsPage } from './settings-pages/search-page';
import { SidebarPage } from './settings-pages/sidebar-page';
import { TerminalPage } from './settings-pages/terminal-page';
import { UpdatesPage } from './settings-pages/updates-page';
import { MediaSettingsPage } from './settings-pages/media-page';
import { WorkflowsPage } from './settings-pages/workflows-page';

/**
 * Settings, as pages behind an inner sidebar (Phase 16).
 *
 * The rail stays view navigation; this slim page list is one view's internal
 * structure — the VS Code split, and the shape that scales as pages accrue.
 * The pre-16 "Graph style" and "Appearance" sections became the first two
 * pages one-to-one; Terminal and Agent are new.
 */
/** Settings ▸ MCP Server: the server's switches, plus the active repository's MCP servers and their trust (Phase 121 Theme C). */
function StudioMcpPage() {
  const { repoId } = useActiveWorktree();
  return <McpToolsView manifests={STUDIO_MCP_TOOL_MANIFESTS} repoId={repoId} />;
}

// Lazy: the Startup module's settings carry its query client and catalog editor, which nothing else here needs.
const StartupSettingsPage = lazy(() => import('../startup/startup-settings-page'));

const PAGE_CONTENT: Record<SettingsPageId, () => React.ReactNode> = {
  appearance: () => <AppearancePage />,
  activity: () => <ActivityPage />,
  privacy: () => <PrivacyPage />,
  permissions: () => <PermissionsPage />,
  features: () => <FeaturesPage />,
  graph: () => <GraphPage />,
  diff: () => <DiffPage />,
  sidebar: () => <SidebarPage />,
  search: () => <SearchSettingsPage />,
  screenLock: () => <ScreenLockPage />,
  terminal: () => <TerminalPage />,
  agent: () => <AgentPage />,
  reviews: () => <ReviewsPage />,
  projects: () => <ProjectsPage />,
  workflows: () => <WorkflowsPage />,
  media: () => <MediaSettingsPage />,
  ollama: () => <OllamaSettingsPage />,
  gitSafety: () => <GitSafetyPage />,
  trashSafety: () => <optimizerSettingsPages.trashSafety />,
  apiClient: () => <ApiClientPage />,
  mcp: () => <StudioMcpPage />,
  companion: () => <CompanionPage />,
  monitor: () => <MonitorPage />,
  browser: () => <BrowserPage />,
  'web-apps': () => <WebAppsPage />,
  accounts: () => <AccountsPage />,
  // Phase 156 Theme D: the Midnyte Account (sign-in, plan, team) — not to be confused with forge Accounts above.
  account: () => <AccountPage />,
  vanguard: () => <VanguardSettingsPage />,
  // Phase 119: the local forge's start mode, shared with Midnite Git's own Settings.
  midniteGit: () => <ForgejoSettingsView />,
  // The Startup module's four settings pages, stacked (Company, Catalog, Agents, AI).
  startup: () => (
    <Suspense fallback={null}>
      <StartupSettingsPage />
    </Suspense>
  ),
  cli: () => <CliPage />,
  updates: () => <UpdatesPage />,
  health: () => <HealthPage />,
  // Contributed by the optimizer feature package (Phase 113 Theme C).
  optimizer: () => <optimizerSettingsPages.optimizer />,
};

/** Studio's settings: its own page list, state in the ui-store, rendered by the frame's `SettingsView`. */
const STUDIO_PAGES: SettingsPageDef[] = SETTINGS_PAGES.map((entry) => ({
  ...entry,
  scope: 'app' as const,
  icon: SETTINGS_PAGE_ICON[entry.id],
  Page: () => <GatedPage id={entry.id} />,
}));

/** A page whose feature is switched off draws the off state instead (Phase 135 Theme C). */
function GatedPage({ id }: { id: SettingsPageId }) {
  const disabled = useDisabledFeatures();
  const feature = featureForSettingsPage(id);
  if (feature !== undefined && disabled.includes(feature)) return <FeatureOffState feature={feature} />;
  return <>{PAGE_CONTENT[id]()}</>;
}

export function SettingsView() {
  const page = useUiStore((s) => s.settingsPage);
  const setPage = useUiStore((s) => s.setSettingsPage);
  const collapsed = useUiStore((s) => s.collapsedSettingsGroups);
  const toggleGroup = useUiStore((s) => s.toggleSettingsGroup);
  const layout = useUiStore((s) => s.layout);
  const setLayout = useUiStore((s) => s.setLayout);
  // "Try: …" only means something when there is a companion to say it to.
  const companionEnabled = useUiStore((s) => s.companionEnabled);
  const disabled = useDisabledFeatures();
  // A switched-off feature's pages leave the list — except the one already open, which shows why it is off.
  const pages = STUDIO_PAGES.filter((entry) => {
    const feature = featureForSettingsPage(entry.id as SettingsPageId);
    return feature === undefined || !disabled.includes(feature) || entry.id === page;
  });

  return (
    <FrameSettingsView
      pages={pages}
      activePage={page}
      onPageChange={(id) => setPage(id as SettingsPageId)}
      collapsedGroups={collapsed as SettingsGroupId[]}
      onToggleGroup={toggleGroup}
      navWidth={layout.settingsNavWidth}
      onNavWidthChange={(value) => setLayout('settingsNavWidth', value)}
      pageHints={companionEnabled ? (id) => settingTryHints(id) : undefined}
      searchSpecs={LIVE_SETTING_SPECS}
    />
  );
}
