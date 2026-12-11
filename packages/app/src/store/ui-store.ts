import type { ThinkingStyle } from '../components/ai-thread/thinking-style';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  clampAutomateConcurrency,
  CHAT_WIDTH_MODES,
  DEFAULT_BROWSER_DISCARD_MS,
  DEFAULT_CHAT_WIDTH_MODE,
  DEFAULT_COMPANION_VOLUME,
  DEFAULT_SKILL_EXECUTION_MODE,
  VIEW_IDS,
  type AgentCommandId,
  type AgentMode,
  type AgentOllamaBinding,
  type ChatWidthMode,
  type WebAppId,
  type CompanionMicMode,
  type CompanionProfile,
  type CompanionSttEngine,
  type SttProviderId,
  VOICE_CONVERSATION_TRIGGERS,
  type VoiceConversationTrigger,
  type CompanionVoiceEngine,
  type CompanionVoiceSelection,
  type Ecosystem,
  type ForgeAccount,
  type CustomLoop,
  type FabTab,
  type LoopModel,
  type LoopRunOptions,
  type LoopSchedule,
  type LoopStopOn,
  createBlankCustomLoop,
  DEFAULT_LOOPS,
  duplicateLoopAsCustom,
  restartCustomLoop,
  type GameEngineTab,
  gameDevTargetForMediaTab,
  type MediaTab,
  MEDIA_TABS,
  type PageWindowRole,
  type PanelWindowRole,
  type SettingsPageId,
  type SkillExecutionMode,
  parseNavVisibility,
  type ViewId,
} from '@midnite/studio-shared';

import type { ActivityTimeframe } from '../components/commit-activity-timeline/activity-buckets';
import type {
  ActivityAreaLayout,
  ActivityBarLayout,
  ActivityTimelineOrientation,
  ActivityTimelineStyle,
} from '../components/commit-activity-timeline/commit-activity-timeline';
import {
  DEFAULT_GRAPH_COLUMN_VISIBILITY,
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_DENSITY,
  DEFAULT_GRAPH_THEME,
  DEFAULT_PROVENANCE_MARK_MODE,
  normalizeColumnVisibility,
  withColumnVisible,
  type DiffLayout,
  type GraphColumns,
  type GraphColumnVisibility,
  type GraphDensity,
  type GraphSelection,
  type GraphThemeId,
  type ProvenanceMarkMode,
} from '@midnite/studio-frame';

// The git graph's and diff's state shapes moved to the frame with them (Phase 113 Theme O).

/** `AgentProfileSchema`'s id shape (Phase 154): a migrated `primaryAgentProfileId` of any other shape becomes `null`. */
const AGENT_PROFILE_ID_PATTERN = /^profile-[A-Za-z0-9_-]+$/;
export {
  DEFAULT_GRAPH_COLUMNS,
  GRAPH_COLUMN_BOUNDS,
  type DiffLayout,
  type GraphColumns,
  type GraphSelection,
} from '@midnite/studio-frame';
import { DEFAULT_AGENT_SKILLS } from '@midnite/studio-frame';
import {
  DEFAULT_TERMINAL_FONT_SIZE,
  DEFAULT_TERMINAL_LINE_HEIGHT,
} from '../features/terminal/terminal-font';
import {
  DEFAULT_KEEP_RECENT_SESSIONS,
  DEFAULT_SESSION_DISPOSE_AFTER_MS,
} from '../features/terminal/session-mount-policy';
import { DEFAULT_EDITOR_FONT_SIZE, DEFAULT_EDITOR_TAB_SIZE } from '../lib/monaco/editor-prefs';
import {
  columnSkillKey,
  DEFAULT_PROJECT_VIEW,
  REPO_ISSUES_SOURCE_ID,
  touchCardSkill,
  touchProjectView,
  type ProjectViewState,
} from '@midnite/studio-feature-tasks/renderer/state';
import { useFileEditorStore } from './file-editor-store';

import { cycleBrowserLayout, type BrowserLayout } from '@midnite/studio-feature-browser/renderer/store';
import { bridge } from '../services/bridge';
import { adoptRenamedPersistKey } from './persist-rename';
import { migrateBuildPlanSkills, migrateSwarmFleetSkills, migratePrSkills, renameLegacySkillsIn } from './migrate-skill-renames';
import { debouncedStorage } from './debounced-storage';
import { migrateLoopSwitch } from './migrate-loop-switch';
import { mergeCustomLoops, migrateCustomLoops, omitKey } from './migrate-custom-loops';
import { migrateAppsToWebApps } from './migrate-web-apps';
import {
  INITIAL_SETUP_STATE,
  migrateSetupState,
  withPageSkipped,
  type SetupState,
} from './setup-state';

/**
 * Collapse/expand/lock behaviour of the nav rail, mirroring `AppFrame`'s
 * `navMode` prop.
 *
 * Declared here rather than imported: `@bilo-io/shell` exports the type from
 * its `contracts` module but does not re-export it from the package entry, and
 * its `exports` map exposes only `.` and `./appearance.css` — so there is no
 * legal deep import. Three string literals are a cheap thing to keep in step,
 * and `AppFrame` would reject a drifted value at the type level anyway.
 */
export type NavMode = 'auto' | 'expanded' | 'collapsed';

/**
 * A Knowledge canvas renderer's persisted id (Phase 89 Theme A).
 *
 * Declared here, not imported from `frame/src/knowledge/renderer-contract.ts`,
 * for the same reason as `NavMode` above is declared rather than imported —
 * except the constraint here is a bundling one, not a packaging one: that
 * file is reached only through `KnowledgeCanvas`'s own `React.lazy`/dynamic
 * `import()`, and `ui-store.ts` sits in the app's entry bundle. A plain
 * `string` alias keeps this store from pulling the Knowledge feature (and
 * its `react-icons` variant-registry icons) into that bundle. Kept in sync
 * with `renderer-contract.ts`'s own `DEFAULT_VARIANT_ID` by
 * `knowledge-filters-store.test.ts`, which is free to import both.
 */
export type KnowledgeVariantId = string;
/** Theme D renamed the registry's sole Theme A entry from `'sigma'` to `'atlas'` — see `renderer-contract.ts`'s own docblock for why. */
export const DEFAULT_KNOWLEDGE_VARIANT: KnowledgeVariantId = 'atlas';

/**
 * Phase 89 Theme E: which worker-computed layout the Knowledge canvas asks
 * for — `force-atlas2` (unchanged default), or one of the three this theme
 * adds. A plain `string`, mirroring `KnowledgeVariantId` above and for the
 * same reason: the desktop handler's `isLayoutId` is the actual validation,
 * falling back to `DEFAULT_KNOWLEDGE_LAYOUT` for an unknown or removed id
 * rather than this store having to know the live set.
 */
export type KnowledgeLayoutId = string;
export const DEFAULT_KNOWLEDGE_LAYOUT: KnowledgeLayoutId = 'force-atlas2';

/**
 * How much of a large knowledge graph the canvas mounts up front — one of
 * `frame/src/knowledge/knowledge-detail.ts`'s `DETAIL_LEVELS` (`core`,
 * `extended`, `all`). A plain `string` for the same reason the two ids
 * above are: `resolveDetailLevel` there is the validation, falling back to
 * the smallest budget for an unknown or removed id.
 */
export type KnowledgeDetailId = string;
export const DEFAULT_KNOWLEDGE_DETAIL: KnowledgeDetailId = 'core';

/** Which edge of the terminal pane the session list docks to. */
export type TerminalSidebarSide = 'left' | 'right';

/** How the browser pane divides the window — the browser feature's type since Phase 113 Theme L. */
export type { BrowserLayout } from '@midnite/studio-feature-browser/renderer/store';

/**
 * Where a link the app hands off should open — the embedded browser, or the
 * OS's default one (Phase 71 Theme A).
 *
 * Here rather than in `browser-store` because it governs behaviour OUTSIDE the
 * browser feature: a markdown link in a commit message, a hyperlink emitted by
 * a terminal, an "Open on GitHub" button in Reviews. All three exist with the
 * browser closed, and `browser-store` is scoped to tabs.
 */
export type LinkTarget = 'in-app' | 'system';

/**
 * Where the forge account switcher mounts (Phase 90 Theme L). The title-bar
 * pair sit on either side of the bar — right beside the sync controls (where
 * Theme B's avatar lived), left straight after `title-bar-nav.tsx`'s reload
 * and history cluster; the rail pair under the brand mark or in the footer
 * above the lock button. `'hidden'` mounts nothing, and the palette's
 * `account.switcher.open` falls back to Settings ▸ Accounts.
 */
export type ForgeSwitcherPlacement =
  | 'titlebar-right'
  | 'titlebar-left'
  | 'rail-top'
  | 'rail-bottom'
  | 'hidden';

export const FORGE_SWITCHER_PLACEMENTS: readonly ForgeSwitcherPlacement[] = [
  'titlebar-right',
  'titlebar-left',
  'rail-top',
  'rail-bottom',
  'hidden',
];

// Moved to `@midnite/studio-shared` (Phase 123 Theme G) so the loops feature can name them.
export type { BuiltinFabTab, FabTab } from '@midnite/studio-shared';

/** Every per-loop record keyed by loop id — cleared when a custom loop is deleted. */
const PER_LOOP_KEYS = [
  'fabSessions',
  'fabPrevSessions',
  'loopModifierDefaults',
  'loopModifierChecks',
  'loopChoices',
  'loopAgents',
  'loopAgentProfiles',
  'loopModels',
  'loopSchedules',
  'loopVerifySuite',
  'loopMaxIterations',
  'loopStopOn',
  'loopExtras',
  'loopEnabled',
  'loopModifierSkills',
  'loopRunOptions',
] as const;

/** How the commit inspector lists a commit's files. */
export type CommitFileView = 'tree' | 'list';

/**
 * The literal defaults for the four diff/file-view preferences (Phase 63), named
 * so `diff-page.tsx`'s "Reset to defaults" and this file's own initial state
 * cannot disagree about what "default" means.
 */
export const DIFF_PREF_DEFAULTS = {
  diffShowOldGutter: false,
  diffLayout: 'unified' as DiffLayout,
  commitFileView: 'tree' as CommitFileView,
  changesFileView: 'list' as CommitFileView,
};

/**
 * `ViewId`/`VIEW_IDS` and `SettingsPageId`/`SETTINGS_PAGE_IDS` moved to
 * `@midnite/studio-shared` (Phase 81 Theme A, Decision 3) so a closed
 * `z.enum` can be built over them — the companion's grammar, and Theme F's
 * `ui.navigate` MCP tool. Re-exported here so no existing
 * `import type { ViewId } from '../store/ui-store'` (or `VIEW_IDS`/
 * `SettingsPageId`) call site has to move. Labels and keywords are UI copy
 * and stay in `app` — `VIEW_LABELS`/`VIEW_KEYWORDS` in
 * `services/palette/providers.ts`, and `SETTINGS_PAGES` below.
 */
export type { ViewId, SettingsPageId } from '@midnite/studio-shared';
export { VIEW_IDS, SETTINGS_PAGE_IDS } from '@midnite/studio-shared';

/**
 * `AgentCommandId` moved to `@midnite/studio-shared` (Phase 94 Theme A) so
 * `AgentRunSchema.skillId` (`domain/agent-run.ts`) can be a closed `z.enum`
 * over it — `shared` cannot import `app`. Re-exported here so no existing
 * `import type { AgentCommandId } from '../store/ui-store'` call site has to
 * move. `DEFAULT_AGENT_SKILLS` below is UI copy and stays put, exactly as
 * `VIEW_LABELS`/`SETTINGS_PAGES` stayed put when `ViewId`/`SettingsPageId`
 * made the same move in Phase 81 Theme A.
 */
export type { AgentCommandId } from '@midnite/studio-shared';

/**
 * The categories the settings pages sort into, in UX priority order — the
 * shape midnite's own settings hub uses, brought across so the two apps read
 * as one product rather than two takes on a preferences screen.
 *
 * Groups, not a flat list, because a flat list stops scanning at about five
 * entries and this one is already there. The headers are collapsible (see
 * `collapsedSettingsGroups`) for the same reason the repositories panel's are:
 * a user who lives in one category should be able to fold the rest away.
 */
// Moved to the frame (Phase 123 Theme L.3): the groups belong to the settings view, which every app shares.
export { SETTINGS_GROUPS, type SettingsGroupId } from '@midnite/studio-frame';
import type { SettingsGroupId } from '@midnite/studio-frame';

/**
 * Order matters twice over: within a group it is the render order, and across
 * the array it is the tab order. `group` is the only addition to what this was
 * before — every consumer that wants the flat list still gets it.
 */
export const SETTINGS_PAGES: { id: SettingsPageId; label: string; group: SettingsGroupId }[] = [
  { id: 'appearance', label: 'Appearance', group: 'general' },
  { id: 'features', label: 'Features', group: 'general' },
  { id: 'activity', label: 'Activity', group: 'general' },
  { id: 'privacy', label: 'Privacy', group: 'general' },
  { id: 'permissions', label: 'Permissions', group: 'general' },
  { id: 'sidebar', label: 'Sidebar', group: 'general' },
  { id: 'search', label: 'Search', group: 'general' },
  { id: 'screenLock', label: 'Screen Lock', group: 'general' },
  { id: 'graph', label: 'Graph', group: 'git' },
  { id: 'diff', label: 'Diff', group: 'git' },
  { id: 'reviews', label: 'Reviews', group: 'git' },
  { id: 'gitSafety', label: 'Git Safety', group: 'git' },
  { id: 'trashSafety', label: 'Trash Safety', group: 'git' },
  { id: 'terminal', label: 'Terminal', group: 'tools' },
  { id: 'browser', label: 'Browser', group: 'tools' },
  { id: 'apiClient', label: 'API Client', group: 'tools' },
  { id: 'workflows', label: 'Workflows', group: 'tools' },
  { id: 'projects', label: 'Tasks', group: 'tools' },
  { id: 'media', label: 'Media', group: 'tools' },
  { id: 'ollama', label: 'Ollama', group: 'tools' },
  { id: 'agent', label: 'Agent', group: 'ai' },
  { id: 'companion', label: 'Companion', group: 'ai' },
  { id: 'mcp', label: 'MCP Server', group: 'ai' },
  { id: 'web-apps', label: 'Web apps', group: 'ai' },
  { id: 'accounts', label: 'Accounts', group: 'general' },
  { id: 'cli', label: 'CLI Integration', group: 'system' },
  { id: 'updates', label: 'App Updates', group: 'system' },
  { id: 'health', label: 'System Health', group: 'system' },
  { id: 'monitor', label: 'Monitor & Diagnostics', group: 'system' },
  { id: 'vanguard', label: 'Guardian', group: 'system' },
  { id: 'midniteGit', label: 'Midnyte Git', group: 'system' },
  { id: 'startup', label: 'Startup', group: 'tools' },
  { id: 'optimizer', label: 'Workspace Optimizer', group: 'system' },
];

/** Pixel sizes of the draggable panes. */
export type LayoutSizes = {
  reposWidth: number;
  terminalHeight: number;
  /** The terminal's width when docked on the right (`terminalDock: 'right'`). */
  terminalWidth: number;
  /** The terminal panel's session list, beside the active terminal. */
  terminalListWidth: number;
  detailWidth: number;
  /** The Files view's tree pane, left of the preview. */
  filesTreeWidth: number;
  /**
   * The commit inspector's file list, above its diff.
   *
   * A drag rather than the fixed 40% it used to be: a four-file commit wastes
   * the space and a forty-file one cannot use it, and which of the two panes you
   * want tall depends entirely on whether you are picking a file or reading one.
   */
  commitFilesHeight: number;
  /**
   * The Loops tab's form, above its run terminal, in px. `0` means "no
   * choice made": the form takes its natural content height. Any other value
   * is a dragged height, clamped to the pane on every render.
   */
  loopFormHeight: number;
  /**
   * The Actions run detail's jobs tree, above its log pane.
   */
  actionsJobsHeight: number;
  /** The Actions view's run list, left of the run detail. */
  actionsListWidth: number;
  /** The Tests view's suite tree, left of the suite detail. */
  testsListWidth: number;
  /** The Reviews view's PR list, left of the PR detail (Phase 20 Theme C). */
  reviewsListWidth: number;
  /** The Sessions view's closed-session list, left of the transcript pane (Phase 67 Theme C). */
  sessionsListWidth: number;
  /** The Chats view's explorer, left of the thread. */
  chatsListWidth: number;
  /** The Notes view's sidenav, left of the editor pane (Phase 86 Theme G). */
  notesListWidth: number;
  /** The Search view's results list, left of the detail preview (Phase 25 Theme C). */
  searchResultsWidth: number;
  /** The FAB panel width, on the right side of the content area. */
  fabPanelWidth: number;
  /**
   * The companion panel width, immediately LEFT of the FAB panel (Phase 79
   * Theme C). Its own persisted width and its own splitter — the two panels
   * are siblings that can both be open, not two tabs of one column, so a
   * shared width would make dragging one resize the other.
   */
  companionPanelWidth: number;
  /**
   * The browser pane's width in the side-by-side layouts.
   *
   * Only read while `browserLayout` is `left`/`right` — a full-screen browser
   * has no split to size. Pixels, like every other pane in here, so the
   * open/close tween has a number to travel to; the ceiling is a share of the
   * window (`BROWSER_MAX_SHARE`), not the `LAYOUT_BOUNDS` `max`.
   *
   * **`0` means "never dragged"**, and `app.tsx` resolves it to half the
   * window. The one pane in here that needs a sentinel: "side by side" means
   * an even split, and an even split is a share of a window whose width this
   * file cannot know — a fixed pixel default lands at 56% of a 1280 laptop
   * and 33% of a 1920 desktop, neither of which is what the words say.
   */
  browserWidth: number;
  /** Councils' left navigation rail (Phase 42 Theme B). */
  councilNavWidth: number;
  /** Councils' right configuration panel (Phase 42 Theme B). */
  councilConfigWidth: number;
  /** The API Client view's collection tree, left of the request pane (Phase 66 Theme B). */
  apiTreeWidth: number;
  /** The API Client view's request builder (method/URL bar + tabs), above the response viewer (Phase 66 Theme D). */
  apiBuilderHeight: number;
  /** The Knowledge view's filter sidebar (Phase 87). */
  knowledgeFiltersWidth: number;
  /** The Knowledge view's node or community detail panel (Phase 87). */
  knowledgeDetailWidth: number;
  /**
   * Media page (Phase 99 Theme A) — each tab's explorer (left) and detail
   * (right) pane, remembered per tab. The Video pair replaced Phase 44's
   * `videoProjectListWidth`/`videoDetailWidth` (v29 migration). Read them
   * through `mediaLayoutKeys(tab)` rather than naming the keys.
   */
  mediaDocExplorerWidth: number;
  mediaDocDetailWidth: number;
  mediaImageExplorerWidth: number;
  mediaImageDetailWidth: number;
  mediaVideoExplorerWidth: number;
  mediaVideoDetailWidth: number;
  mediaAudioExplorerWidth: number;
  mediaAudioDetailWidth: number;
  mediaSfxExplorerWidth: number;
  mediaSfxDetailWidth: number;
  mediaModelExplorerWidth: number;
  mediaModelDetailWidth: number;
  mediaTerrainExplorerWidth: number;
  mediaTerrainDetailWidth: number;
  mediaAnimationExplorerWidth: number;
  mediaAnimationDetailWidth: number;
  mediaSpriteExplorerWidth: number;
  mediaSpriteDetailWidth: number;
  mediaMapExplorerWidth: number;
  mediaMapDetailWidth: number;
  mediaGameExplorerWidth: number;
  mediaGameDetailWidth: number;
  // Phase 113 Theme R — Media ▸ Library's explorer (roots and kinds) and item detail.
  mediaLibraryExplorerWidth: number;
  mediaLibraryDetailWidth: number;
  /** The Workflows view's workflow list, left of the canvas (Phase 43). */
  workflowListWidth: number;
  /** The Workflows view's detail panel (inspector / history), right of the canvas (Phase 43). */
  workflowDetailWidth: number;
  /** The Workflows canvas's node palette, left of the canvas (Phase 95 Theme I). */
  workflowPaletteWidth: number;
  /** The Workflows canvas's collapsible run panel (Nodes / Logs), below the canvas (Phase 95 Theme I). */
  workflowRunPanelHeight: number;
  /** The Database view's connections list, left of the query workspace (Ad hoc). */
  databaseConnectionsWidth: number;
  /** Settings' inner page nav, left of the active settings page (Ad hoc). */
  settingsNavWidth: number;
  /**
   * The git graph's inline panel (a commit's details, or the working copy),
   * expanded under its row. One height for both kinds, so the panel is the
   * same size whichever row you open. Clamped again at render time to a share
   * of the graph, which these absolute bounds cannot know.
   */
  graphInlineHeight: number;
  /** The inline panel's left column (details and the file list), left of the diff. */
  graphInlineListWidth: number;
};


export const DEFAULT_LAYOUT: LayoutSizes = {
  // Wide enough for a repository row's full contents: name, ahead/behind pair,
  // the three sync buttons and the row's three menus. At 256 the name was the
  // thing that truncated, which is the one part of the row that identifies it.
  //
  // 312, not the 288 this was, and the 24 is the midnite menu's own footprint:
  // 288 was measured against a row with two menus, and a folded row at that
  // width was already spending its last pixels on the branch name — a third
  // control took the name's first character with it. A persisted width still
  // wins, so this moves only the installs that never dragged the panel.
  reposWidth: 312,
  terminalHeight: 288,
  terminalWidth: 480,
  // Matches the list's old fixed `w-44`, so switching to a drag changes
  // nothing about how the panel looks until someone actually drags it.
  terminalListWidth: 176,
  detailWidth: 384,
  filesTreeWidth: 320,
  commitFilesHeight: 200,
  loopFormHeight: 0,
  actionsJobsHeight: 200,
  // Wider than the files tree: a run row carries a status pill, a workflow
  // name, a branch and an age, and the branch is the part that truncates first.
  actionsListWidth: 360,
  testsListWidth: 320,
  // A PR row carries two status pills, a title, a number, a branch and an
  // author — the widest row of any list pane in the app.
  reviewsListWidth: 380,
  // Matches the old Issues list's 360px row width — a dot, a label, an agent icon and a
  // duration/age pair is the same footprint as a status pill, title and number.
  sessionsListWidth: 360,
  // Same row shape as Sessions': an icon, a title and an age, plus hover actions.
  chatsListWidth: 360,
  // A checkbox, a drag handle and a body preview — narrower than Sessions'
  // own row, which also carries a duration/age pair.
  notesListWidth: 320,
  searchResultsWidth: 420,
  fabPanelWidth: 320,
  // Wider than the Loops panel's 320: this column holds wrapped prose the user
  // reads rather than a terminal they scan, and a chat bubble under ~340px
  // starts breaking sentences every four or five words.
  companionPanelWidth: 360,
  // The "never dragged" sentinel — half the window, resolved against the real
  // one in `app.tsx`. See `LayoutSizes.browserWidth`.
  browserWidth: 0,
  // A council card carries a name and a member count — narrower than most
  // list panes is enough to read both.
  councilNavWidth: 260,
  // Wide enough for the member editor's three stacked controls (name,
  // provider select, role textarea) at a comfortable reading width.
  councilConfigWidth: 320,
  // Same width as the other collection/tree panes (filesTreeWidth).
  apiTreeWidth: 320,
  // Tall enough for the method/URL bar, the four-tab row and a handful of
  // key/value rows without the response viewer being squeezed to nothing.
  apiBuilderHeight: 260,
  knowledgeFiltersWidth: 288,
  knowledgeDetailWidth: 384,
  // Media (Phase 99 Theme A). Video keeps Phase 44's 224/320 (the old
  // project list `w-56` and detail `w-80`); the right-hand prompt panels of
  // Images and Audio want a little more room for their forms.
  mediaDocExplorerWidth: 240,
  mediaDocDetailWidth: 340,
  mediaImageExplorerWidth: 224,
  mediaImageDetailWidth: 360,
  mediaVideoExplorerWidth: 224,
  mediaVideoDetailWidth: 320,
  mediaAudioExplorerWidth: 224,
  mediaAudioDetailWidth: 360,
  mediaSfxExplorerWidth: 224,
  mediaSfxDetailWidth: 340,
  mediaModelExplorerWidth: 224,
  mediaModelDetailWidth: 360,
  mediaTerrainExplorerWidth: 224,
  mediaTerrainDetailWidth: 360,
  mediaAnimationExplorerWidth: 224,
  mediaAnimationDetailWidth: 340,
  mediaSpriteExplorerWidth: 224,
  mediaSpriteDetailWidth: 380,
  mediaMapExplorerWidth: 240,
  mediaMapDetailWidth: 300,
  mediaGameExplorerWidth: 240,
  mediaGameDetailWidth: 380,
  mediaLibraryExplorerWidth: 240,
  mediaLibraryDetailWidth: 360,
  // Workflows (Phase 43) — list left, inspector / history right.
  workflowListWidth: 224,
  workflowDetailWidth: 320,
  // Workflows canvas (Phase 95 Theme I) — palette left, run panel below.
  workflowPaletteWidth: 216,
  workflowRunPanelHeight: 220,
  // Matches the connections list's old fixed w-72.
  databaseConnectionsWidth: 288,
  // Matches the page nav's old fixed w-56.
  settingsNavWidth: 224,
  // Room for a commit message's first paragraph, the file list and a
  // screenful of diff, while leaving the rows around it on screen.
  graphInlineHeight: 440,
  // The old Changes view's list width — the same list, in the same place.
  graphInlineListWidth: 384,
};

/** Drag bounds, colocated with the defaults so nothing can clamp to a stale pair. */
export const LAYOUT_BOUNDS = {
  reposWidth: { min: 180, max: 560 },
  terminalHeight: { min: 120, max: 720 },
  terminalWidth: { min: 280, max: 960 },
  // Up to 560, like the repos sidebar: an agent session's name is a summary
  // of the task it was given ("Git actions dropdown icon buttons"), so this
  // is the one list pane whose rows get longer the more useful they are.
  terminalListWidth: { min: 120, max: 560 },
  detailWidth: { min: 280, max: 720 },
  filesTreeWidth: { min: 200, max: 640 },
  // Absolute pixels, like its neighbours — but the inspector additionally caps
  // the rendered height at a share of the pane, because these bounds cannot know
  // how tall the window is and a 720px file list in a short one would leave the
  // message above and the diff below with no room at all.
  commitFilesHeight: { min: 80, max: 720 },
  // Static bounds only seed the type; the tab computes the real range from
  // its own height (see `loop-form-size.ts`).
  loopFormHeight: { min: 96, max: 2000 },
  actionsJobsHeight: { min: 80, max: 720 },
  actionsListWidth: { min: 240, max: 640 },
  testsListWidth: { min: 240, max: 640 },
  reviewsListWidth: { min: 280, max: 640 },
  sessionsListWidth: { min: 240, max: 640 },
  chatsListWidth: { min: 240, max: 640 },
  notesListWidth: { min: 220, max: 560 },
  searchResultsWidth: { min: 280, max: 900 },
  /*
    Max is NOT this number — see `FAB_PANEL_MAX_SHARE`. The panel's ceiling is a
    share of the window, computed in `app.tsx`, and this entry exists for its
    `min` plus a fallback for a render with no window to measure.
  */
  fabPanelWidth: { min: 240, max: 640 },
  /*
    A real ceiling, unlike its two neighbours: the companion is a chat thread,
    and past ~720px a line of speech is too long to track back to the start of
    the next one. Nothing here wants the whole window, so there is no share to
    compute — which is also why `app.tsx` passes this `max` through unchanged
    rather than deriving one from the viewport.
  */
  companionPanelWidth: { min: 280, max: 720 },
  /*
    Max is NOT this number — see `BROWSER_MAX_SHARE`, the same arrangement the
    FAB panel has and for the same reason: a browser wants as much of the
    window as the user will part with, and these bounds cannot know how wide
    the window is.
  */
  browserWidth: { min: 320, max: 1600 },
  councilNavWidth: { min: 200, max: 420 },
  councilConfigWidth: { min: 240, max: 480 },
  apiTreeWidth: { min: 200, max: 640 },
  apiBuilderHeight: { min: 140, max: 640 },
  knowledgeFiltersWidth: { min: 220, max: 500 },
  knowledgeDetailWidth: { min: 280, max: 640 },
  mediaDocExplorerWidth: { min: 180, max: 480 },
  mediaDocDetailWidth: { min: 260, max: 640 },
  mediaImageExplorerWidth: { min: 180, max: 480 },
  mediaImageDetailWidth: { min: 260, max: 640 },
  mediaVideoExplorerWidth: { min: 180, max: 480 },
  mediaVideoDetailWidth: { min: 260, max: 600 },
  mediaAudioExplorerWidth: { min: 180, max: 480 },
  mediaAudioDetailWidth: { min: 260, max: 640 },
  mediaSfxExplorerWidth: { min: 180, max: 480 },
  mediaSfxDetailWidth: { min: 260, max: 640 },
  mediaModelExplorerWidth: { min: 180, max: 480 },
  mediaModelDetailWidth: { min: 260, max: 640 },
  mediaTerrainExplorerWidth: { min: 180, max: 480 },
  mediaTerrainDetailWidth: { min: 260, max: 640 },
  mediaAnimationExplorerWidth: { min: 180, max: 480 },
  mediaAnimationDetailWidth: { min: 260, max: 680 },
  mediaSpriteExplorerWidth: { min: 180, max: 480 },
  mediaSpriteDetailWidth: { min: 280, max: 680 },
  mediaMapExplorerWidth: { min: 180, max: 480 },
  mediaMapDetailWidth: { min: 240, max: 520 },
  mediaGameExplorerWidth: { min: 180, max: 480 },
  mediaGameDetailWidth: { min: 300, max: 680 },
  mediaLibraryExplorerWidth: { min: 180, max: 480 },
  mediaLibraryDetailWidth: { min: 280, max: 640 },
  workflowListWidth: { min: 180, max: 480 },
  workflowDetailWidth: { min: 260, max: 600 },
  workflowPaletteWidth: { min: 160, max: 360 },
  workflowRunPanelHeight: { min: 120, max: 480 },
  // Matches the pre-resizable component's own explicit min/max (Ad hoc).
  databaseConnectionsWidth: { min: 220, max: 480 },
  settingsNavWidth: { min: 180, max: 360 },
  graphInlineHeight: { min: 200, max: 1200 },
  graphInlineListWidth: { min: 240, max: 720 },
} as const;

/**
 * How much of the window the FAB panel may take, dragged all the way out.
 *
 * One of two pane bounds in the app expressed as a share rather than a pixel
 * count (`BROWSER_MAX_SHARE` is the other). Every other pane holds a list whose
 * rows have a natural width, so an absolute ceiling is the right answer for
 * them; this one holds documents, chat and loop output, which want as much of
 * the window as the user will part with — and what "as much as you can spare"
 * is in pixels depends entirely on the display.
 */
export const FAB_PANEL_MAX_SHARE = 0.6;

/**
 * How much of the window the split browser may take, dragged all the way out.
 *
 * Further than the FAB panel, because the thing on the other side of this
 * splitter is a whole app view rather than a chat column — and a user who
 * drags a browser to 80% is asking for a browser with a strip of context, which
 * is a legitimate shape. Past that, `browserLayout: 'full'` is the honest
 * answer and is one keystroke away.
 */
export const BROWSER_MAX_SHARE = 0.8;

/** Where the terminal panel docks: under the view, or as a column to its right. */
export type TerminalDock = 'bottom' | 'right';

/**
 * The strip of the view a dragged terminal may never cover, in px.
 *
 * The terminal's `LAYOUT_BOUNDS.terminalHeight.max` is a floor for this rather
 * than the real ceiling: the panel drags to the full height of the column
 * minus this, so on a tall window it goes far past 720. The remaining strip is
 * what keeps a plain drag distinguishable from maximizing — cross it and the
 * splitter snaps to maximized instead, which is a different, reversible state
 * with its own restore button rather than a height that happens to be tall.
 */
export const TERMINAL_VIEW_RESERVE = 88;


/**
 * One project board's view state (Phase 52 Theme D) — declared by the Tasks
 * feature since Phase 113 Theme O, re-exported so this store's importers do not
 * move. The persisted shape is unchanged.
 */
export { DEFAULT_PROJECT_VIEW, type ProjectViewState };

/**
 * UI state: what's selected, what's open, how the panes are sized.
 *
 * Deliberately separate from TanStack Query (which owns main-process data) and
 * from the graph store (which owns streamed rows): this is the state that
 * belongs to the window, survives no refetch, and is written from event
 * handlers all over the tree.
 *
 * Persisted selectively — see `partialize` below.
 */
/**
 * Default collapsed repo sections: everything collapsed except `tags` and `forge`.
 * Shared as one config across both single-repo view and all-repos view.
 */
export const DEFAULT_COLLAPSED_REPO_SECTIONS: readonly string[] = [
  'worktrees',
  'branches',
  'local',
  'remotes',
  'stashes',
];

export type UiState = {
  activeView: ViewId;
  /**
   * Browser-style back/forward stack over `activeView`, for the title bar's
   * history buttons — session-only, like `activeView` itself, so a restart
   * does not hand the user a "back" button to a view from last time.
   *
   * An array + cursor rather than two stacks: `goBack`/`goForward` just move
   * the cursor, and `setActiveView` truncates everything past it before
   * pushing — the same shape `window.history` uses, and it is what makes
   * "go back twice, then navigate somewhere new" drop the old forward branch
   * instead of leaving it dangling.
   */
  viewHistory: ViewId[];
  viewHistoryIndex: number;
  /** Which settings page is showing. A preference — reopening Settings should
   *  land where you last were, so it persists. */
  settingsPage: SettingsPageId;
  selectedRepoId: string | null;
  selectedWorktreePath: string | null;
  /**
   * What the graph's detail panel shows — a commit or a stash entry, never
   * both. A discriminated union rather than two independent nullable fields
   * (Phase 22 Theme D): two fields can both be non-null at once, which is a
   * state nothing renders correctly, and the panel would have to invent a
   * tie-break rule for which one wins. One field with a `kind` tag makes that
   * state unrepresentable instead.
   */
  graphSelection: GraphSelection;
  /**
   * Bumped by `openWorkingCopyInGraph` — a request, not a value: the graph
   * view watches it and brings the working-copy row (and its expanded panel)
   * into view each time it changes. Not persisted.
   */
  graphWorkingCopyReveal: number;
  /**
   * Whether the repositories sidebar is shown at all.
   *
   * Distinct from `sectionFilters`, which narrows what the panel LISTS: this is
   * the panel's existence, and the two compose — a narrowed panel can still be
   * hidden outright to give the graph the full window.
   *
   * Open by default. It is the app's primary object list, and a fresh install
   * that started with no repository picker would look broken.
   */
  reposOpen: boolean;
  /**
   * Whether the Git Repos sidebar lists every registered repository or only the
   * active one (`selectedRepoId`). Defaults to `false` on fresh load.
   */
  showAllRepos: boolean;
  terminalOpen: boolean;
  /** Terminal fills everything below the title bar, hiding the graph. */
  terminalMaximized: boolean;
  /** Which edge the whole terminal panel docks to. */
  terminalDock: TerminalDock;
  /** Which edge of the terminal pane the session list docks to. */
  terminalSidebarSide: TerminalSidebarSide;
  /**
   * Whether the session list is shown beside the active terminal.
   *
   * Still only rendered past one session — a list of one names nothing the
   * header does not — so this is the second half of that condition rather
   * than a replacement for it.
   */
  terminalListOpen: boolean;
  /**
   * Whether the browser pane covers the content row.
   *
   * A flat boolean like `reposOpen`/`terminalOpen`, not a per-repo flag: the
   * pane holds no per-repo state (no engine, nothing loaded) to protect, so
   * there is nothing for a repo switch to disagree about.
   */
  browserOpen: boolean;
  /**
   * Which layout the pane takes when it opens — full screen, or a
   * side-by-side split on either side. Persisted, because it is the answer
   * the launcher below pre-selects: the layout you chose last time is
   * overwhelmingly the one you want next time.
   */
  browserLayout: BrowserLayout;
  /**
   * What a plain click on a hand-off link falls back to when Midnite has no
   * native view for it — see {@link LinkTarget}.
   *
   * `'in-app'` out of the box: a browser nobody's links reach is a browser
   * nobody uses. Mod/Ctrl and Shift always leave for the system browser, and
   * Alt/Option always opens the embedded one, regardless of this value — see
   * `open-in-midnite.ts`'s module docblock for the full precedence (ad hoc
   * click-modifier theme, on top of Phase 71's original two-destination
   * version of this field). Read through `openInMidnite`, never inline at a
   * call site.
   */
  linkTarget: LinkTarget;
  /**
   * Whether the layout launcher is up.
   *
   * The browser is the one panel in the app that cannot simply appear: where
   * it goes changes the shape of everything else, so `toggleBrowser` from
   * closed asks first. NOT persisted — a modal restored on launch is a modal
   * nobody asked for.
   */
  browserLauncherOpen: boolean;
  /** Whether the Mod+B browser switcher HUD overlay is up. Unpersisted. */
  browserSwitcherOpen: boolean;
  /** Currently selected layout in the Mod+B browser switcher overlay. */
  browserSwitcherSelected: BrowserLayout;
  /**
   * Whether the Mod+T terminal/agent switcher HUD overlay is up. Unpersisted,
   * same as `browserSwitcherOpen` above — a HUD restored on launch is a HUD
   * nobody asked for.
   */
  terminalSwitcherOpen: boolean;
  /**
   * Index of the highlighted option in the Mod+T switcher overlay.
   * `TerminalSwitcherOverlay` builds the option list itself (index 0 is
   * always "Terminal", every index after it an installed agent, in render
   * order) — the store only tracks *where* the highlight sits, not what it
   * points at, since the option list depends on which agents are installed
   * on this machine and the store has no business knowing that.
   */
  terminalSwitcherIndex: number;
  /** Whether the Notes modal is open. Unpersisted. */
  notesOpen: boolean;
  setNotesOpen: (open: boolean) => void;
  toggleNotes: () => void;
  /** Whether the Quick Access menu is open. Unpersisted. */
  quickAccessOpen: boolean;
  setQuickAccessOpen: (open: boolean) => void;
  toggleQuickAccess: () => void;
  /** Whether the FAB panel is open. */
  fabPanelOpen: boolean;
  /**
   * Whether the companion panel is open (Phase 79 Theme C).
   *
   * **Deliberately not persisted**, unlike `fabPanelOpen` beside it: opening
   * the companion is what makes it greet you (Theme D), and a greeting on
   * every launch is a nuisance nobody asked for. The *width* persists; the
   * open flag does not.
   */
  companionPanelOpen: boolean;
  setCompanionPanelOpen: (open: boolean) => void;
  toggleCompanionPanel: () => void;
  /**
   * Which of the two — Loops or the Companion — was opened most recently.
   *
   * `fabPanelOpen` and `companionPanelOpen` are independent flags and both
   * can be `true` at once (Decision 4, `companion-panel.tsx`'s own doc), but
   * the statusbar's mini-FAB slot (`AssistantMenu`) is a single button: with
   * both panels showing, a click has to close ONE of them, so something has
   * to say which. Recency is the one answer that needs no new UI to explain
   * itself — whichever panel the user just opened is the one still on their
   * mind. `null` until either has ever been opened this session.
   *
   * NOT persisted: `companionPanelOpen` itself resets to `false` on every
   * launch (see its own comment above), so at most one of the two panels can
   * be open at boot and there is nothing yet to disambiguate.
   */
  lastOpenedPanel: 'fab' | 'companion' | null;
  /**
   * Whether each of the five detachable panels (Phase 55, plus Phase 79's
   * companion) is currently
   * showing in its own popout window rather than docked in the main one.
   * Main-window-local — a popout's own `ui-store` instance never reads these.
   *
   * IS persisted, and seeded `false` on load (the v7→v8 `migrate` arm does
   * this explicitly). That answers the staleness objection a popout otherwise
   * raises — same reasoning `browserLauncherOpen` above gives for staying
   * unpersisted, except this quartet was decided the other way, later, and a
   * saved `true` is never trusted: `use-window-sync.ts` corrects these from
   * main's own window registry at runtime, but only after an async round
   * trip, so starting from anything but `false` would flash a spurious
   * "detached" placeholder over a panel that is actually docked until that
   * correction lands (Phase 63 Theme C — this comment previously, and
   * wrongly, said these were not persisted at all).
   */
  terminalDetached: boolean;
  reposDetached: boolean;
  fabDetached: boolean;
  /**
   * The companion panel's own popout (Phase 79 Theme C) — the fifth panel role.
   *
   * **The one of the five that is NOT persisted**, and for a reason that
   * follows from `companionPanelOpen` above rather than from a different
   * opinion about staleness. The quartet is persisted because each flag gates
   * whether its docked slot renders at all, so a wrong value there is a
   * missing panel on the frame after boot. The companion's docked slot is
   * gated by `companionPanelOpen`, which starts `false` every launch — there
   * is nothing for a persisted `true` here to gate, and `use-window-sync.ts`
   * corrects it from main's registry on the first round trip regardless.
   */
  companionDetached: boolean;
  browserDetached: boolean;
  setDetached: (role: PanelWindowRole, detached: boolean) => void;
  /**
   * Which *pages* currently have a popout window of their own — the five
   * `PageWindowRole`s, as a plain array so it stays structurally comparable
   * and cheap to relay.
   *
   * Deliberately NOT persisted, unlike the four panel flags above. A panel's
   * flag has to survive a reload because it gates whether the docked slot
   * renders at all, and a wrong value there is a missing panel. A page's does
   * not gate anything — the main window renders the view either way — so the
   * only thing a stale entry could do is draw the mark as "focus the detached
   * window" for a window that no longer exists. `use-window-sync.ts` corrects
   * it from main's registry on the first round trip regardless.
   */
  detachedPages: readonly PageWindowRole[];
  setPageDetached: (role: PageWindowRole, detached: boolean) => void;
  /**
   * Whether the commit-activity timeline is shown. A flat boolean like
   * `browserOpen`; WHERE it shows is `activityTimelineOrientation`'s call —
   * a vertical panel beside the repositories, or a strip above the status bar.
   */
  activityTimelineOpen: boolean;
  /** Which of the timeline's three drawings is used. A preference, so it persists. */
  activityTimelineStyle: ActivityTimelineStyle;
  /** Vertical panel beside the repositories, or a horizontal strip above the status bar. */
  activityTimelineOrientation: ActivityTimelineOrientation;
  /** How far back the timeline looks: 24 hours, 7 days or 30. */
  activityTimeframe: ActivityTimeframe;
  /**
   * Whether the timeline draws rules across its time axis. Off by default:
   * the panel is under 70px of chart in either orientation, and the rules only
   * earn their ink once you are reading a *particular* bucket rather than the
   * window's overall shape.
   */
  activityTimelineGridlines: boolean;
  /**
   * Diverging off a centre baseline, or the two churn bars side by side.
   * Named with the `activityTimeline` prefix its three siblings share — a
   * persisted key is forever, so it agrees with them from the start.
   */
  activityTimelineBarLayout: ActivityBarLayout;
  /**
   * Overlaid off one baseline, or additions stacked on deletions. The `Area`
   * style's counterpart to `activityTimelineBarLayout` — a separate field
   * because the two styles answer different questions and a reader who wants
   * side-by-side bars has said nothing about how areas should stack.
   */
  activityTimelineAreaLayout: ActivityAreaLayout;
  /** Active tab in the FAB panel. */
  activeFabTab: FabTab;
  /**
   * The terminal session each FAB tab currently owns (Phase 35), keyed by tab
   * id. Persisted so a relaunch reattaches each tab to its own (asleep)
   * session — the session rows themselves live in `terminals.json`; this is
   * just the tab → session pairing only the renderer knows.
   */
  fabSessions: Record<string, string>;
  setFabSession: (tab: FabTab, sessionId: string | undefined) => void;
  /**
   * The session a tab has just superseded — at most one per tab.
   *
   * Start always begins a *fresh* run, but killing the predecessor at that
   * instant would yank the transcript out from under whoever is reading it.
   * So the outgoing session lingers here, invisible to every surface, and is
   * closed when the tab is switched away from. One slot per tab caps the
   * lingering at four sessions, so `terminals.json` cannot grow without
   * bound the way an unpruned list would.
   *
   * NOT persisted: a parked session is a courtesy to whoever is mid-read, and
   * that reader is gone by the next launch. Persisting it only rehydrated a
   * hidden dead session that nothing would collect until you happened to
   * switch tabs.
   */
  fabPrevSessions: Record<string, string>;
  setFabPrevSession: (tab: FabTab, sessionId: string | undefined) => void;
  /**
   * Which of a loop's composer checkboxes a *fresh* run starts with, keyed
   * loopId → modifierId. This is the user-editable half (Settings ▸ Agent ▸
   * Loops) and the only half that persists; an absent entry falls back to the
   * modifier's own declared `defaultOn`.
   *
   * The boxes a run actually carries are ephemeral to the tab — see
   * {@link loopModifierChecks} — so tweaking one run never silently rewrites
   * what the next one starts from.
   */
  loopModifierDefaults: Record<string, Record<string, boolean>>;
  setLoopModifierDefault: (loopId: string, modifierId: string, on: boolean) => void;
  /**
   * The per-run checkbox state, seeded from {@link loopModifierDefaults} on
   * first read. Deliberately NOT persisted: a loop you ran once with
   * `--triage-only` should not quietly stay in triage mode next week. It
   * survives the panel closing (the store outlives the component) and dies
   * with the window, which is what "ephemeral to the tab" means here.
   */
  loopModifierChecks: Record<string, Record<string, boolean>>;
  setLoopModifierCheck: (loopId: string, modifierId: string, on: boolean) => void;
  /**
   * Which radio a loop's one-of-N settings sit on, keyed loopId → choiceId →
   * optionId. Persisted, and with no ephemeral twin: a radio has no "off", so
   * an unpersisted one would snap back to its declared default every launch
   * and quietly change what the loop is told. An id naming no option resolves
   * to the default (`resolveLoopChoice`) rather than leaving the group blank.
   */
  loopChoices: Record<string, Record<string, string>>;
  setLoopChoice: (loopId: string, choiceId: string, optionId: string) => void;
  /**
   * Which provider (roster agent) each loop runs on, when it is not the one
   * the loop declares. Persisted alongside the model for the same reason: the
   * pair is one decision, and half of it surviving a relaunch would be worse
   * than neither.
   *
   * Keyed loopId → roster agent id, and resolved against the live roster on
   * read (`LoopTab`) — an id naming no agent falls back to `loop.agentId`
   * rather than launching a command that does not exist.
   */
  loopAgents: Record<string, string>;
  setLoopAgent: (loopId: string, agentId: string) => void;
  /**
   * #1699: loopId → the custom agent the loop runs as, beside its roster pick in `loopAgents` (which then
   * holds the agent's base, and is what runs once the agent is deleted). `null` clears it.
   */
  loopAgentProfiles: Record<string, string>;
  setLoopAgentProfile: (loopId: string, profileId: string | null) => void;
  /**
   * Which Claude each loop runs on. Persisted for the same reason as the
   * radios above, and for one more: a model is a cost decision, and one made
   * on Monday should still hold on Tuesday.
   */
  loopModels: Record<string, LoopModel>;
  setLoopModel: (loopId: string, model: LoopModel) => void;
  /**
   * The working window each loop is told to keep. Persisted — "only work
   * office hours" is a standing preference, not a property of one run.
   */
  loopSchedules: Record<string, LoopSchedule>;
  setLoopSchedule: (loopId: string, schedule: LoopSchedule) => void;
  /**
   * Phase 94 Theme B: loop id -> the `TestSuite.id` its Check runs when an iteration ends (`null` =
   * No check). A suite id, never a command string: the trust store's grant is keyed on the suite's
   * command fingerprint, and a free-text command would route straight around it.
   */
  loopVerifySuite: Record<string, string | null>;
  setLoopVerifySuite: (loopId: string, suiteId: string | null) => void;
  /**
   * Phase 94 Theme C: the loop driver's per-loop limits. Read only when the user arms a loop — an
   * unarmed loop behaves exactly as before. `loopMaxIterations` 0 (or absent) is unbounded;
   * `loopStopOn` absent is `'never'`.
   */
  loopMaxIterations: Record<string, number>;
  setLoopMaxIterations: (loopId: string, max: number) => void;
  loopStopOn: Record<string, LoopStopOn>;
  setLoopStopOn: (loopId: string, stopOn: LoopStopOn) => void;
  /** Per-loop free-text extras — ephemeral, on the same reasoning as above. */
  loopExtras: Record<string, string>;
  setLoopExtras: (loopId: string, text: string) => void;
  /**
   * The FAB tab bar's "Loop" switch, per loop — ON by default (a missing entry
   * reads as on). It is the single control for `/loop` in the composed prompt:
   * on composes `/loop …`, off a once-off run. Persisted
   * alongside the model/schedule/agent choices above: it is a standing
   * decision about that tab (its whole point is to still be on the next time
   * you look), not a per-run flag.
   */
  loopEnabled: Record<string, boolean>;
  setLoopEnabled: (loopId: string, on: boolean) => void;
  /**
   * The skill picked in a composer option's skill field, keyed loopId →
   * modifierId → the text as typed (`composeLoopPrompt` normalises it).
   * Persisted beside `loopModifierDefaults`: "Patrol reviews with
   * /ekko-pr-review" is a standing answer about the repo you work in, not one
   * run's whim. An absent or empty entry means the option's own default
   * fragment, so a profile saved before the field existed composes unchanged.
   */
  loopModifierSkills: Record<string, Record<string, string>>;
  setLoopModifierSkill: (loopId: string, modifierId: string, skill: string) => void;
  /**
   * Per-loop run options the composer grew from PR #870: the Users filter,
   * and the auto-rotate slider. Persisted, like the
   * model and schedule. Every field is optional and resolved on read
   * (`LoopTab`): no users, `LOOP_AUTO_ROTATE.default`. (The former `repeat` field was folded
   * into `loopEnabled` by the v34 → v35 migration.)
   */
  loopRunOptions: Record<string, LoopRunOptions>;
  setLoopRunOptions: (loopId: string, patch: LoopRunOptions) => void;
  /**
   * The user's own loops — tabs after the six built-ins, authored in the FAB
   * panel's Edit mode. Persisted app-wide, per user (this blob, never a repo
   * file): a loop is a way of working, not a property of one checkout.
   * Validated with `CustomLoopSchema` on load (`merge`), so one broken row
   * drops only itself.
   */
  customLoops: CustomLoop[];
  /**
   * Make a blank custom loop, put the panel on its tab and open it in Edit
   * mode with the "Start from" picker showing. Returns the new id.
   */
  createCustomLoop: () => FabTab;
  /**
   * The "Start from" picker: refill a loop from a blank template (`null`) or
   * as a copy of a built-in (its id), keeping the loop's own id. The copied
   * base prompt is the built-in's as resolved now — a Settings ▸ Agent edit
   * included.
   */
  startCustomLoopFrom: (loopId: string, sourceLoopId: string | null) => void;
  /** Replace one custom loop with `edit(current)`. Any edit retires the "Start from" picker. */
  updateCustomLoop: (loopId: string, edit: (loop: CustomLoop) => CustomLoop) => void;
  /**
   * Remove a custom loop and every per-loop record keyed by its id. Closing
   * its terminal session is the caller's job (the terminal store lives
   * downstream of this one); the tab falls back to its left neighbour.
   */
  deleteCustomLoop: (loopId: string) => void;
  /** Which custom loop is in Edit mode, if any. Not persisted. */
  customLoopEditing: string | null;
  setCustomLoopEditing: (loopId: string | null) => void;
  /** The loop just made by "+", until its first edit — what shows "Start from". Not persisted. */
  customLoopFresh: string | null;
  updatesAutoCheck: boolean;
  updateChannel: 'stable' | 'beta';
  occluders: number;
  incrementOccluders: () => void;
  decrementOccluders: () => void;
  setUpdatesAutoCheck: (autoCheck: boolean) => void;
  setUpdateChannel: (channel: 'stable' | 'beta') => void;
  /**
   * The setup overlay's one gate (Phase 98 Theme A) — see `setup-state.ts`.
   * Replaced `onboardedAt`, `showOnboarding` and `onboardingSkippedStepIds`
   * in v28; the migration folds all three into it.
   */
  setupState: SetupState;
  updateSetupState: (patch: Partial<SetupState>) => void;
  /**
   * Record or clear one Skip. Not cleared when the overlay closes —
   * `accounts-page.tsx` reads it to say "you skipped this" and offer the page
   * again, and a skip the app forgets is a page the user can never find.
   */
  setSetupPageSkipped: (pageId: string, skipped: boolean) => void;
  /** Councils' right configuration panel, collapsed to a rail (Phase 42 Theme B). */
  councilConfigCollapsed: boolean;
  setCouncilConfigCollapsed: (collapsed: boolean) => void;
  /** The Workflows canvas's node palette, collapsed to a rail (Phase 95 Theme I). */
  workflowPaletteCollapsed: boolean;
  setWorkflowPaletteCollapsed: (collapsed: boolean) => void;
  /**
   * The Workflows editor's right-hand inspector, collapsed to zero width. Kept
   * beside `workflowPaletteCollapsed` and persisted the same way, but the
   * editor re-derives it whenever the canvas selection changes (open on a
   * selection, closed on none — `use-inspector-collapse.ts`), so a persisted
   * value only survives until the first selection change after launch.
   */
  workflowInspectorCollapsed: boolean;
  setWorkflowInspectorCollapsed: (collapsed: boolean) => void;
  /** The Workflows canvas's bottom run panel, collapsed to its header bar (Phase 95 Theme I). */
  workflowRunPanelCollapsed: boolean;
  setWorkflowRunPanelCollapsed: (collapsed: boolean) => void;

  layout: LayoutSizes;
  graphColumns: GraphColumns;
  /** Which optional graph columns show (header columns menu). See `features/graph/column-visibility.ts`. */
  graphColumnVisibility: GraphColumnVisibility;
  navMode: NavMode;
  collapsedNavSections: string[];
  /**
   * The rail's category accordions in the user's dragged order (Core is not in it: it always heads the rail).
   * Raw ids; `normalizeRailGroupOrder` (`components/nav-groups.ts`) makes it whole at read time, so `[]` is the
   * default order and an unknown or newly added group id never breaks the rail.
   */
  navGroupOrder: string[];
  setNavGroupOrder: (order: readonly string[]) => void;
  /** The Chats thread's width mode (default / wider / full), persisted. */
  chatsWidthMode: ChatWidthMode;
  setChatsWidthMode: (mode: ChatWidthMode) => void;
  /** Media page (Phase 99 Theme A) — the active tab, persisted. */
  mediaTab: MediaTab;
  /** Media ▸ Video's right-hand panel tab. */
  mediaVideoPanelTab: VideoPanelTab;
  setMediaVideoPanelTab: (tab: VideoPanelTab) => void;
  setMediaTab: (tab: MediaTab) => void;
  /**
   * The Game Engine view's active tab (Levels, Editor, Preview). Session-only: a deep link or the rail sets it,
   * and it is not persisted (it is not in `PersistedUi`).
   */
  gameEngineTab: GameEngineTab;
  setGameEngineTab: (tab: GameEngineTab) => void;
  /**
   * Navigate to Media, optionally switching tab — what `view.video`/`media.tab.*` call. A tab that moved to the
   * GameDev rail group (sprite, model, animation, terrain, map, game) opens its Assets or Game Engine tab instead.
   */
  openMedia: (tab?: MediaTab) => void;
  /** Navigate to the Assets view on one of its tabs (the media tabs sprite, model, animation, terrain, map). */
  openAssets: (tab?: MediaTab) => void;
  /** Navigate to the Game Engine view, optionally on one tab. */
  openGameEngine: (tab?: GameEngineTab) => void;
  /** Per-tab collapsed side panes; absent = open. Double-click a divider to toggle. */
  mediaPaneCollapsed: Partial<Record<MediaTab, Partial<Record<MediaPane, boolean>>>>;
  setMediaPaneCollapsed: (tab: MediaTab, pane: MediaPane, collapsed: boolean) => void;
  /** Settings ▸ Media ▸ General — the save dialog's starting folder; `null` = OS default. */
  mediaExportDir: string | null;
  /** The doc most recently *edited* in Media ▸ Docs, per repo — what Docs reopens on entry. */
  mediaLastDoc: Record<string, { project: string; path: string }>;
  setMediaLastDoc: (repoId: string, doc: { project: string; path: string }) => void;
  /** The video project most recently selected in Media ▸ Video, per repo — what Video reselects on entry. */
  mediaLastVideoProject: Record<string, string>;
  setMediaLastVideoProject: (repoId: string, projectId: string) => void;
  /** Whether Media threads (image/audio/doc) speak a simplified version of each reply. Default off. */
  mediaSpeechOn: boolean;
  /** Settings ▸ Media ▸ Maps — how the measure tools print distance and area (Phase 108 Theme G). */
  mapUnits: 'metric' | 'imperial';
  setMapUnits: (units: 'metric' | 'imperial') => void;
  setMediaSpeechOn: (on: boolean) => void;
  setMediaExportDir: (dir: string | null) => void;
  /**
   * `Accordion` sections folded shut, by `<accordionId>:<sectionId>` — the
   * same closed-set inversion as `collapsedNavSections`, so a section added
   * later starts open with no migration.
   */
  collapsedAccordionSections: string[];
  toggleAccordionSection: (key: string) => void;
  /**
   * Which settings categories the user has folded shut, by `SettingsGroupId`.
   *
   * A list of the collapsed ones rather than a record of every group's state,
   * so a category added later starts open without a migration — the same
   * inversion `collapsedNavSections` uses for the nav rail.
   */
  collapsedSettingsGroups: string[];
  /**
   * Which of a repo's sidebar sections are folded shut, by repo id.
   *
   * Same closed-set inversion as `collapsedNavSections`, one level down: a
   * section added later starts open with no migration, and a repo opened for
   * the first time has no entry at all rather than an explicit empty one —
   * that's what lets {@link pruneRepoSections} tell "closed everything" apart
   * from "never had an opinion".
   *
   * The value type is `string[]`, not `SectionKey[]`: `RemoteGroup`'s own fold
   * state joins this map too, under a composite `remotes:<name>` key that is
   * not a member of `SectionKey`. Callers that only ever pass a real
   * `SectionKey` get that guarantee from `toggleRepoSection` in
   * `features/repos/view-sections.ts`, which wraps the untyped
   * {@link toggleRepoSectionKey} below — kept here rather than typed against
   * `SectionKey` directly because `view-sections.ts` already imports from this
   * store, and the reverse import would cycle.
   */
  /**
   * Shared set of closed section keys for the Git Repos tree (`worktrees`,
   * `branches`, `local`, `remotes`, `tags`, `stashes`, `forge`, `remotes:<name>`).
   * Stored as one config applied to whichever repo is shown in single-repo view
   * and to all repos simultaneously in all-repos view.
   *
   * Defaults to everything collapsed except `tags` and `forge`.
   */
  collapsedRepoSections: string[];
  /**
   * Per-view override of whether the repositories sidebar is narrowed to what
   * the view is about — the "Show all sections" escape hatch.
   *
   * A sparse map, not a full record: an absent entry means "whatever this view
   * does by default" (see `features/repos/view-sections.ts`), so a view added
   * later starts from its own default rather than from a stale `false` written
   * before it existed.
   *
   * Keyed by view because the answer is per-view. Filtering Actions down to its
   * two sections and then wanting the whole tree in Graph are unrelated
   * decisions, and one flag for both would make each undo the other.
   */
  sectionFilters: Partial<Record<ViewId, boolean>>;
  /**
   * Which rail views are hidden — Settings ▸ Sidebar ▸ Sidenav. Sparse: absent
   * means visible (default on for every view). Only `false` entries persist.
   */
  navVisibility: Partial<Record<ViewId, boolean>>;
  setNavViewVisible: (view: ViewId, visible: boolean) => void;
  resetNavVisibility: () => void;
  /** Ordered list of user-created repo groups. */
  repoGroups: RepoGroup[];
  /**
   * Maps each repo id to the group it belongs to.
   *
   * A repo absent from this map is ungrouped — it renders in the flat list
   * above the groups, which is the default for every repo the user has opened.
   */
  repoGroupMembership: Record<string, string>;
  /** Group ids that are collapsed (same closed-set inversion as repo folds). */
  collapsedRepoGroups: string[];
  /** Workspace ids (and 'favourites') that are collapsed (Phase 155 Theme B). */
  collapsedWorkspaces: string[];
  /** User-dragged order of workspace ids in the repos panel (Phase 155 Theme B). */
  workspaceOrder: string[];
  /** Currently active workspace id whose folder is the default terminal cwd (Phase 155 Theme C). */
  activeWorkspaceId: string | null;
  /** Repos marked as favourites, pinned to the top Favourites group in the sidebar. */
  favouriteRepoIds: string[];
  /** Which of the graph styles is drawn. A preference, so it persists. */
  graphTheme: GraphThemeId;
  /**
   * Phase 89 Theme A: which Knowledge canvas renderer is active — sigma
   * today, one alternative library per later theme. A plain `string`, not
   * the feature's own `KnowledgeVariantId` union, so this store never has
   * to statically import `frame/src/knowledge/renderer-contract.ts` — that
   * file's whole point is staying behind a `Suspense`/`lazy` boundary, and
   * `ui-store.ts` is part of the app's entry bundle. `resolveVariant` (in
   * that file) is what actually validates an id against the live registry
   * and falls back to `DEFAULT_KNOWLEDGE_VARIANT` for an unknown or removed
   * one (Decision 1) — this store just persists whatever string it is told.
   */
  rendererVariant: KnowledgeVariantId;
  /**
   * Phase 89 Theme E: which worker-computed layout is active, for the same
   * reason `rendererVariant` is persisted here rather than in
   * `knowledge-filters-store.ts` directly — see that field's own docblock.
   */
  layoutId: KnowledgeLayoutId;
  /**
   * The Knowledge canvas's detail budget — persisted here, mirrored into
   * `knowledge-filters-store.ts`, exactly as `layoutId` above is.
   */
  knowledgeDetailId: KnowledgeDetailId;
  /**
   * How much vertical room a commit row takes.
   *
   * A second axis rather than five more styles: "which graph do I like" and
   * "how much history fits on this screen" are different questions, and the
   * answer to the second changes with the display rather than with taste.
   */
  graphDensity: GraphDensity;
  /** Fully-qualified refs the graph is limited to; empty means every ref. */
  graphRefFilter: string[];
  /** Lowercased author emails to highlight; empty means every author. */
  graphAuthorFilter: string[];
  /** Filter graph by session id; null means no session filter. */
  graphSessionFilter: string | null;
  /** Filter graph by explicit commit shas; null means no sha filter. */
  graphShaFilter: string[] | null;
  setGraphSessionFilter: (sessionId: string | null) => void;
  setGraphShaFilter: (shas: string[] | null) => void;
  /** Provenance filter: 'all' | 'humans' | 'agents' | `agent:${id}`; defaults to 'all' (Phase 78 Theme C). */
  graphProvenanceFilter: string;
  /**
   * How the agent provenance mark is drawn on a graph node — corner badge,
   * its own slot beside the node, or alternating with the author's face.
   *
   * A preference about appearance, so it persists alongside the style and the
   * density; see `features/graph/provenance-display.ts` for what each mode is
   * for. Independent of `graphProvenanceFilter`, which decides WHICH commits
   * are lit rather than how the ones that are get drawn.
   */
  graphProvenanceMark: ProvenanceMarkMode;
  /**
   * Show the graph's CI column — one status mark per commit that has workflow
   * runs, between the branch/tag column and the lanes. On by default: it costs
   * nothing on a repository with no forge, and the column is one icon wide.
   * `Settings ▸ Graph ▸ Columns`.
   */
  graphShowCi: boolean;
  setGraphShowCi: (show: boolean) => void;
  /**
   * Show the pre-image line-number column in a diff.
   *
   * Off by default: the inspector is a side panel, and two monospace gutters
   * eat width that the code itself needs. On when the user wants to answer
   * "which line is this in HEAD".
   */
  diffShowOldGutter: boolean;
  /** Layout preference for diff rendering: unified (single column) or split (side-by-side) */
  diffLayout: DiffLayout;
  setDiffLayout: (layout: DiffLayout) => void;
  toggleDiffLayout: () => void;

  /**
   * How the commit inspector lists a commit's files.
   *
   * A preference, not a per-commit choice: whichever of "where does this live"
   * and "what actually moved" you are asking, you tend to keep asking it. So it
   * persists, and it survives a repo switch.
   */
  commitFileView: CommitFileView;
  /**
   * Is the commit inspector's metadata accordion open?
   *
   * Open by default — the author, the message and the parents are what the
   * inspector is for. Closed, the panel is a file list over a full-height diff,
   * which is the shape you want once you are reading the change rather than
   * the commit. Persisted for the same reason `commitFileView` is: it tracks
   * which of those two jobs you are doing, and that does not change per commit.
   */
  commitMetaOpen: boolean;
  /**
   * How the Changes panel lists a checkout's files.
   *
   * Its own preference rather than a share of `commitFileView`: the questions
   * differ. A commit's list answers "what moved"; the Changes panel's answers
   * "what do I stage next", which is a question about where files live far more
   * often than about how big they are.
   */
  changesFileView: CommitFileView;

  setActiveView: (view: ViewId) => void;
  /** Step the view history back one entry; a no-op at its start. */
  goBack: () => void;
  /** Step the view history forward one entry; a no-op at its end. */
  goForward: () => void;
  setSettingsPage: (page: SettingsPageId) => void;
  selectRepo: (repoId: string | null) => void;
  selectWorktree: (path: string | null) => void;
  selectCommit: (sha: string | null) => void;
  /** Expand (`true`) or collapse (`false`) the graph's inline working-copy panel. */
  selectWorkingTree: (open: boolean) => void;
  /**
   * The one way to "show the pending changes": go to the git graph with the
   * working-copy row's inline panel expanded and scrolled into view. It
   * replaced the standalone Changes view, so every former entry point to that
   * view — Mod+2, the palette, the status bar, the repo actions — calls this.
   * `repoId`/`worktreePath` retarget the selection first, for a caller naming
   * a specific checkout (a sidebar row's "View all changes").
   */
  openWorkingCopyInGraph: (target?: { repoId?: string; worktreePath?: string | null }) => void;
  /** Select a stash entry — clears any commit selection (Phase 22 Theme D). */
  selectStash: (selector: string | null) => void;
  /** Open the Conflict Resolution Studio for one path (Phase 47 Theme D). */
  selectConflict: (path: string | null) => void;
  toggleRepos: () => void;
  setReposOpen: (open: boolean) => void;
  toggleShowAllRepos: () => void;
  toggleTerminal: () => void;
  setTerminalOpen: (open: boolean) => void;
  toggleTerminalMaximized: () => void;
  setTerminalMaximized: (maximized: boolean) => void;
  toggleTerminalHalfMaximized: () => void;
  setTerminalSidebarSide: (side: TerminalSidebarSide) => void;
  setTerminalDock: (dock: TerminalDock) => void;
  toggleTerminalDock: () => void;
  toggleTerminalList: () => void;
  toggleBrowser: () => void;
  setBrowserOpen: (open: boolean) => void;
  /** Open the pane in a given layout, dismissing the launcher. */
  openBrowser: (layout: BrowserLayout) => void;
  /** Change the layout of an already-open pane (the toolbar's picker). */
  setBrowserLayout: (layout: BrowserLayout) => void;
  setLinkTarget: (target: LinkTarget) => void;
  /** The `link.toggleTarget` palette command — flips the preference, nothing else. */
  toggleLinkTarget: () => void;
  closeBrowserLauncher: () => void;
  /** Open the Mod+B browser view switcher overlay. */
  openBrowserSwitcher: (initial?: BrowserLayout) => void;
  /** Cycle the selected layout in the browser view switcher overlay. */
  cycleBrowserSwitcher: (step?: number) => void;
  /** Commit the selected layout from the switcher and open the browser. */
  commitBrowserSwitcher: () => void;
  /** Close the browser view switcher overlay without switching. */
  closeBrowserSwitcher: () => void;
  /** Open the Mod+T terminal/agent switcher overlay, highlighted on "Terminal" (index 0). */
  openTerminalSwitcher: () => void;
  /** Cycle the highlighted option by `step` within `count` entries, wrapping. */
  cycleTerminalSwitcher: (step: number, count: number) => void;
  /** Jump the highlight straight to `index` — digit keys, mouse hover/click. */
  setTerminalSwitcherIndex: (index: number) => void;
  /** Close the Mod+T switcher overlay without starting anything. */
  closeTerminalSwitcher: () => void;
  toggleFabPanel: () => void;
  setFabPanelOpen: (open: boolean) => void;
  toggleActivityTimeline: () => void;
  setActivityTimelineStyle: (style: ActivityTimelineStyle) => void;
  setActivityTimelineOrientation: (orientation: ActivityTimelineOrientation) => void;
  setActivityTimeframe: (timeframe: ActivityTimeframe) => void;
  toggleActivityTimelineGridlines: () => void;
  setActivityTimelineGridlines: (on: boolean) => void;
  setActivityTimelineBarLayout: (layout: ActivityBarLayout) => void;
  setActivityTimelineAreaLayout: (layout: ActivityAreaLayout) => void;
  setActiveFabTab: (tab: FabTab) => void;
  onFabTabClick: (tab: FabTab) => void;
  /**
   * Open the panel *on* a tab, in one action — what a "loop is waiting"
   * notification does when it is clicked. Two separate setters would render
   * an intermediate frame on whichever tab was last active.
   */
  openFabTab: (tab: FabTab) => void;

  setLayout: <K extends keyof LayoutSizes>(key: K, value: number) => void;
  setGraphColumn: <K extends keyof GraphColumns>(key: K, value: number) => void;
  setGraphColumnVisible: (column: string, visible: boolean) => void;
  setNavMode: (mode: NavMode) => void;
  toggleSettingsGroup: (key: SettingsGroupId) => void;
  toggleNavSection: (key: string) => void;
  /**
   * The untyped primitive: any string key, for `RemoteGroup`'s composite
   * `remotes:<name>` keys as well as real `SectionKey`s. Prefer
   * `toggleRepoSection` (`features/repos/view-sections.ts`) at a normal
   * `SectionKey` call site — this exists for the one caller that cannot use it.
   */
  toggleRepoSectionKey: (key: string) => void;
  /** Flip one view's sidebar between "what this view needs" and the whole tree. */
  setSectionFilter: (view: ViewId, filtered: boolean) => void;
  /**
   * Drop every per-view override, returning each view to its own default.
   *
   * Empties the map rather than writing each view's default back as an explicit
   * entry: an absent entry means "whatever this view does by default", so a
   * view whose default changes in a later release follows it — a written-out
   * default would freeze today's answer forever.
   */
  resetSectionFilters: () => void;
  createRepoGroup: (name: string) => string;
  renameRepoGroup: (groupId: string, name: string) => void;
  setRepoGroupColor: (groupId: string, color?: string) => void;
  deleteRepoGroup: (groupId: string) => void;
  reorderRepoGroups: (ids: string[]) => void;
  assignRepoToGroup: (repoId: string, groupId: string) => void;
  removeRepoFromGroup: (repoId: string) => void;
  toggleRepoGroup: (groupId: string) => void;
  toggleWorkspace: (workspaceId: string) => void;
  setWorkspaceOrder: (ids: string[]) => void;
  setActiveWorkspace: (id: string | null) => void;
  toggleFavouriteRepo: (repoId: string) => void;
  setGraphTheme: (theme: GraphThemeId) => void;
  setRendererVariant: (variant: KnowledgeVariantId) => void;
  setLayoutId: (layoutId: KnowledgeLayoutId) => void;
  setKnowledgeDetailId: (detailId: KnowledgeDetailId) => void;
  setGraphDensity: (density: GraphDensity) => void;
  setGraphRefFilter: (refs: string[]) => void;
  setGraphAuthorFilter: (emails: string[]) => void;
  setGraphProvenanceFilter: (filter: string) => void;
  setGraphProvenanceMark: (mode: ProvenanceMarkMode) => void;
  toggleDiffOldGutter: () => void;
  setCommitFileView: (view: CommitFileView) => void;
  toggleCommitMeta: () => void;
  setChangesFileView: (view: CommitFileView) => void;
  autoFetchIntervalMs: number | null;
  setAutoFetchIntervalMs: (ms: number | null) => void;
  /**
   * The on/off switch alongside the interval (Phase 84 Theme B.4) — separate
   * from `autoFetchIntervalMs` rather than folded into it as a `null` sentinel,
   * because the interval field is what the range/number inputs bind to and a
   * `null` there used to mean "not yet set" as much as "off". Both push to
   * main together over `settingsSync` (`use-settings-sync.ts`); main's own
   * scheduler is what actually runs the fetch now.
   */
  autoFetchEnabled: boolean;
  setAutoFetchEnabled: (enabled: boolean) => void;
  /**
   * Whether the Reviews view may act on a pull request (Phase 20 Themes F/G).
   *
   * Off until a human turns it on, in Settings → Reviews. One machine-wide
   * switch, deliberately NOT Phase 18's per-repository trust prompt, and the
   * difference is what is being consented to: running a repo's own linter
   * executes arbitrary code that repository chose, so consent for one says
   * nothing about another. Nothing behind this flag executes anyone's code — it
   * calls the user's own already-authenticated `gh`, against a repository they
   * opened, doing things they could equally type into a terminal.
   *
   * So this is a guard against the accidental click and a place to see in one
   * screen what the app may change on your behalf — not a security boundary,
   * and the page says so rather than implying a protection it does not give.
   *
   * The gate lives at the controls rather than inside the mutations: a disabled
   * button whose tooltip names the setting is somewhere to go, while a mutation
   * that silently refused would be a dead click with nothing to read.
   */
  forgeWritesEnabled: boolean;
  setForgeWritesEnabled: (enabled: boolean) => void;
  /**
   * The API Client's own quick-switcher selection, per repo (Phase 70 Theme
   * A) — `null` for "no environment", the default for a repo with no entry.
   * Persisted for the same reason `projectBoardByRepo` is just below: coming
   * back to a repo and finding yourself pointed at prod because the app
   * forgot which environment you had selected is the failure mode. Classified
   * as session state rather than a Settings-page preference in
   * `persisted-keys.ts` — a `Record<string, string | null>` keyed by an
   * open-ended `repoId` has no sensible generic Settings row, exactly the
   * same call `projectBoardByRepo`/`projectsMode` already make for the
   * identical shape of "last choice, remembered per repo".
   */
  activeEnvironmentByRepo: Record<string, string | null>;
  setActiveEnvironment: (repoId: string, environmentId: string | null) => void;
  /**
   * The last ProjectV2 board opened per repo (Phase 40 Theme D).
   *
   * A top-level persisted key, like `repoGroupMembership`, rather than nested
   * under `layout` — it is not a pane size, and the Projects view's board
   * picker reads it directly by `repoId`. A repo with no entry has simply
   * never had a board picked, which the view reads as "show the picker".
   */
  projectBoardByRepo: Record<string, string>;
  /**
   * Phase 101 Theme A: which of Media ▸ Audio's Editor | Generator tabs a repo
   * last had open. Absent = Generator, so existing users land where they did.
   */
  audioTabByRepo: Record<string, 'editor' | 'generator'>;
  setAudioTab: (repoId: string, tab: 'editor' | 'generator') => void;
  setProjectBoard: (repoId: string, projectId: string) => void;
  /**
   * Tasks, on its built-in Repo issues source for the selected repo — what
   * `view.issues` (Mod+Shift+i) and every other "go to Issues" entry point
   * became once the Issues view folded into Tasks.
   */
  openRepoIssues: () => void;
  /**
   * Table or board, per repo (Phase 41 Theme A).
   *
   * The board is a *mode* inside the Projects view, not a route — `ViewId`
   * and `FORGE_GATED_VIEWS` change nothing — so this lives beside
   * `projectBoardByRepo` rather than under `layout`, for the same reason:
   * it is per-repo view state, not a pane size. A repo with no entry reads
   * as `'table'`, the phase's existing default.
   */
  projectsMode: Record<string, 'table' | 'board' | 'graph'>;
  setProjectsMode: (repoId: string, mode: 'table' | 'board' | 'graph') => void;
  /**
   * How you are looking at one project board (Phase 52 Theme D): its filter,
   * which field it groups by, the table's sort, and which board columns are
   * collapsed. Keyed by `projectId`, **not** `repoId` — the trap this theme
   * is written around: `keys.forgeProjectItems(projectId)` is already
   * repo-agnostic, and one project is reachable from several repos, so a
   * repo-keyed map would show the same board two different ways depending on
   * which repo you opened it from. `projectBoardByRepo`/`projectsMode` answer
   * a different question ("which board is this repo looking at") and are
   * correctly repo-keyed for it; this one answers "how am I looking at this
   * board", which is a property of the board itself. Bounded by
   * `touchProjectView`'s LRU so a user who opens many projects over time does
   * not accumulate this map forever.
   */
  projectViewByProject: Record<string, ProjectViewState>;
  setProjectView: (projectId: string, patch: Partial<ProjectViewState>) => void;
  /**
   * Case-insensitive project-field name the dependency graph's `field` layer
   * checks (Phase 75 Theme H) — `resolveForgeGraph`'s own default
   * (`'Blocked by'`, what GitHub's own dependency UI calls the relation)
   * when this reads as its initial value. A global preference, not
   * per-project: which board is open is navigation state, but the field a
   * whole install's boards happen to use for this is a stable choice about
   * how every board is read, the same way `projects-page.tsx` already
   * argues for not repeating the board picker here.
   */
  blockedByFieldName: string;
  setBlockedByFieldName: (blockedByFieldName: string) => void;
  /**
   * Which skill a Projects card's own Play button launches (Phase 92 Theme
   * C), keyed by the same composite `` `${projectId}:${itemId}` `` string
   * `useCardPlay`'s `taskRef` already carries — there is no single id that
   * identifies a task across a possible cross-repo project, the identical
   * trap `projectViewByProject` is keyed around `projectId` for. Renderer-
   * local, deliberately: no `ForgeProjectField`, no GitHub write, no IPC
   * channel (see the phase doc's own Decisions). Absent for a key is the one
   * true "unset" — Theme D's fork on whether a skill is chosen reads the key's
   * absence, not an empty string, so "Not set" in the picker clears the entry
   * rather than writing one. Bounded by `touchCardSkill`'s LRU
   * (`card-skill-lru.ts`) for the same reason `projectViewByProject` is.
   */
  cardSkillByTask: Record<string, string>;
  /**
   * `skill` of `undefined` (or blank) clears the entry — the real "Not set",
   * not an empty string written in its place. A value is the picker's own
   * free text, verbatim (`/midnite-create 98 D`); an entry persisted before
   * the picker became a combobox may still hold a legacy `AgentCommandId`
   * (`execAdhoc`), which `resolveCardSkillText` (`card-skill.ts`) maps to
   * its template at read time rather than through a store migration.
   */
  setCardSkill: (taskKey: string, skill: string | undefined) => void;
  /**
   * The column → skill map behind a drag-to-skill drop (Phase 95 Theme G),
   * keyed by `projectId` (so "editable per project" reads off whichever
   * board's `Settings ▸ Projects` section is showing today's active
   * project, the same "no board picker here, follows the Projects view"
   * rule `ProjectsPage`'s own docblock already states — see
   * `resolveActiveColumnSkillProjectId` in `projects-page.tsx`), then by
   * `columnSkillKey(columnName)` (`board-derive.ts`) — case-insensitive, the
   * same normalisation `blockedByFieldName`'s own matching uses.
   *
   * A key's value is a free-form skill template exactly like `agentSkills`'
   * own values, not an `AgentCommandId` — `/midnite-review` (this theme's
   * own default for "In review") is not one of this app's six task skills,
   * so the map has to accept anything a user types, the same reason
   * `agentSkills` does.
   *
   * `''` is the real "explicitly un-mapped", overriding
   * `DEFAULT_COLUMN_SKILLS`' own default for that column name without
   * picking a replacement; the key being absent instead falls through to
   * the default (`resolveColumnSkill`, `board-derive.ts`, is the one place
   * that distinction is read). Bounded by `touchProjectView`'s LRU, reused
   * here rather than a fourth copy of the identical eviction logic —
   * `project-view-lru.ts`'s own `touchProjectView<T>` is already generic
   * over the stored value, and this map is keyed by `projectId` the same
   * way `projectViewByProject` is.
   */
  columnSkillByProject: Record<string, Record<string, string>>;
  /** `template` of `undefined` removes the override, falling back to
   *  `DEFAULT_COLUMN_SKILLS`; `''` keeps the key but disables it. */
  setColumnSkill: (projectId: string, columnName: string, template: string | undefined) => void;
  /**
   * Auto-mate's own on/off switch (Phase 95 Theme H), keyed by `projectId` —
   * the same "editable per project, for whichever board is open" rule
   * `columnSkillByProject` already follows, since Auto-mate walks one board's
   * own Todo column. Absent means off, the same "absence is the true unset"
   * convention `cardSkillByTask` uses.
   */
  automateEnabledByProject: Record<string, boolean>;
  setAutomateEnabled: (projectId: string, enabled: boolean) => void;
  /**
   * Auto-mate's concurrency cap (Phase 95 Theme H) — 1 to 5, default 1 (the
   * phase doc's own numbers, `clampAutomateConcurrency` in
   * `@midnite/studio-shared`). Absent means the default; only ever written
   * with an already-clamped value, so a stale persisted blob from a future,
   * wider range cannot leave this reading garbage.
   */
  automateCapByProject: Record<string, number>;
  setAutomateCap: (projectId: string, cap: number) => void;
  /**
   * The kill switch modal's open/closed state — transient, not persisted:
   * reopening the app to a modal already open over nothing it was looking at
   * would be a worse first frame than just starting closed, the same reason
   * `screensaverOpen` is not persisted either.
   */
  killSwitchOpen: boolean;
  /**
   * The workflow the kill switch was opened FOR (Phase 95 Theme J) — set only
   * when opened from a workflow-run's own terminal accordion group header
   * (`sessions-view.tsx`), so the modal's `flow` scope has a real
   * `{workflowId}` to key on instead of the `null` every other opener leaves
   * it at (`kill-switch-modal.tsx`'s own note on why `flow` rendered
   * disabled before this theme). Cleared on close so a later open from the
   * command palette or a project board's own toggle does not inherit a
   * stale workflow.
   */
  killSwitchFlowWorkflowId: string | null;
  /**
   * The specific run the kill switch was opened FOR (Phase 97 Theme D) —
   * alongside `killSwitchFlowWorkflowId`, so the `flow` scope's Confirm can
   * cancel the run itself (`bridge().workflow.cancel`), not only close its
   * terminal sessions. A `gate` node has no pty at all, so closing sessions
   * alone left a waiting gate completely unstoppable via this modal before
   * this field existed. Cleared on close for the identical reason the
   * workflow id is.
   */
  killSwitchFlowRunId: string | null;
  openKillSwitch: (flow?: { workflowId: string; runId?: string }) => void;
  closeKillSwitch: () => void;
  /**
   * Which skill each entry of the sidebar's midnite menu invokes.
   *
   * A setting rather than a constant because a skill is a *file in the user's
   * `~/.claude`* (or its `.agents`/`.codex` siblings)*, not something this app
   * ships: `/midnite-create`, `/midnite-ideate`, `/midnite-refine`,
   * `/midnite-release-prep` and `/midnite-release-complete` are this
   * repository's own project skills, `/loop-pr-reviews` and `/loop-pr-feedback`
   * are personal commands, and `/loop /midnite-create` / `/loop /midnite-ideate`
   * wrap the generic `/loop` skill around two of the entries above — any of
   * them can be renamed, forked or replaced without the app knowing.
   * Hard-coding them would make the menu silently open a terminal on a command
   * that no longer exists.
   *
   * The values are whole prompts, not bare skill names, so a caller can point
   * an entry at anything the agent accepts — `/midnite-create`,
   * `/midnite-create --dry-run`, or a plain sentence — and the menu keeps
   * working. Stored with the Claude/Antigravity `/name` prefix; when
   * {@link primaryAgent} is Codex, `startAgent` (`features/terminal/
   * start-agent.ts`) rewrites the leading `/` of each token to Codex's `$name`
   * convention before typing it in — the setting itself never needs to know.
   */
  agentSkills: Record<AgentCommandId, string>;
  setAgentSkill: (id: AgentCommandId, skill: string) => void;
  /**
   * The agent the midnite menu launches — an id from the roster
   * (`BUILTIN_AGENTS` in `@midnite/studio-shared`, e.g. `'claude'`, `'agy'`,
   * `'codex'`), not a closed union: the roster is user-extensible via
   * `agents.json`, and this setting just names one of its entries.
   */
  primaryAgent: string;
  setPrimaryAgent: (id: string) => void;
  /**
   * Currently selected model per agent (Phase 111 Theme A).
   * Maps agent id (e.g. `'claude'`, `'codex'`, `'agy'`) to a model id or null (default).
   */
  primaryModelByAgent: Record<string, string | null>;
  setPrimaryModel: (agentId: string, modelId: string | null) => void;
  setPrimaryAgentAndModel: (agentId: string, modelId?: string | null) => void;
  /**
   * The custom agent (Phase 154 Theme H) the companion thinks through, or `null` for {@link primaryAgent}.
   * Companion only: `primaryAgent` is left as it was, so the midnite menu and the Chats/Media follow
   * (`useFollowPrimaryAgent`) are unchanged. Choosing a built-in agent clears it.
   */
  primaryAgentProfileId: string | null;
  setPrimaryAgentProfile: (profileId: string | null) => void;
  /**
   * Non-persisted: the Settings ▸ Agents row `AgentsRoster` should scroll to
   * and briefly highlight next. Set by `focusAgentInSettings` when a
   * dropdown routes a click on an unconfigured agent to that page — cleared
   * once `AgentsRoster` consumes it, so a plain visit never inherits a stale
   * target. Session-only on purpose: it names a UI event, not a preference.
   */
  pendingAgentFocus: string | null;
  /**
   * Navigate to Settings ▸ Agents and flag `agentId` for `AgentsRoster` to
   * scroll to and highlight — the click target for a greyed-out row in
   * either agent dropdown (the terminal's `+` picker, the title bar's
   * primary-agent picker) once it is identified as not installed/configured.
   */
  focusAgentInSettings: (agentId: string) => void;
  /** Consumed by `AgentsRoster` once it has scrolled to `pendingAgentFocus`. */
  clearPendingAgentFocus: () => void;
  /**
   * Execution mode per agent: 'cli', 'api', 'both', or 'none'.
   * An agent absent from this record falls back to 'both'.
   */
  agentModes: Record<string, AgentMode>;
  setAgentMode: (agentId: string, mode: AgentMode) => void;
  /**
   * LEGACY. Provider API keys used to be entered here; they now live in the vault
   * (`agent.<id>.apiKey`, Phase 113 Theme J slice 2) and nothing writes this map any
   * more. It only holds what `migrate-agent-api-keys.ts` has not yet moved (a key
   * whose vault write has not landed) and empties as it does.
   */
  agentApiKeys: Record<string, string>;
  /** Drops the key entirely rather than setting it to `''` — used by the
   *  `agentApiKeys['github']` → forge-account-vault migration (Phase 90
   *  Theme B), which absorbs that one slot and wants it gone, not blank. */
  removeAgentApiKey: (agentId: string) => void;
  /**
   * Per-agent Ollama binding (Phase 96 Theme H) — `{backend: 'native' |
   * 'ollama', model?: string}`, keyed by roster agent id. Lives here rather
   * than in `agents.json`, per the phase doc's own recommendation: a picked
   * backend is a user preference, not roster data, and a hand-edited roster
   * file should never be rewritten by a Settings pick. Mirrored into main
   * (`use-settings-sync.ts` → `settings-mirror.ts`) since `council-runner.ts`
   * and workflow `executors/agent.ts` resolve this with no renderer round
   * trip.
   */
  agentBackends: Record<string, AgentOllamaBinding>;
  setAgentBackend: (agentId: string, binding: AgentOllamaBinding) => void;
  /**
   * Settings ▸ Agent ▸ "Headless AI features use" (Phase 96 Theme I): `null`
   * runs the wand and Plan with AI on the primary agent's CLI (the default);
   * an Ollama model name sends both to that model's `/api/chat` instead.
   */
  headlessAiOllamaModel: string | null;
  setHeadlessAiOllamaModel: (model: string | null) => void;
  /**
   * Non-secret mirror of main's account registry (Phase 90 Theme B) — main
   * owns the authoritative copy; this is what lets the title-bar avatar and
   * Settings ▸ Accounts render without an IPC round trip on every paint.
   * `useForgeAccounts` (`services/queries.ts`) is what keeps it in sync.
   */
  forgeAccounts: ForgeAccount[];
  setForgeAccounts: (accounts: ForgeAccount[]) => void;
  /** The active account's id, or `null` when none is active. Theme C reads
   *  this to rescope the repo list; Theme B only ever writes it. */
  forgeActiveAccountId: string | null;
  setForgeActiveAccountId: (id: string | null) => void;
  /**
   * Whether switching the active account hides repos that don't belong to
   * it — the tree stays untouched underneath (`repo-registry.ts` keeps them
   * open), this only filters what `repos-panel.tsx` renders. Default **on**:
   * the human's own phrasing ("hide all repos that do not belong to that
   * user") is the phase doc's own Decisions recommendation for the default.
   */
  forgeScopeReposToActiveAccount: boolean;
  setForgeScopeReposToActiveAccount: (value: boolean) => void;
  /**
   * Where the account switcher (Phase 90 Theme L, `account-switcher.tsx`)
   * mounts — `app.tsx` renders the one component at whichever slot this
   * names, never two at once. Default `'titlebar-right'`, where Theme B's
   * avatar already sat, so an upgrade moves nothing.
   */
  forgeSwitcherPlacement: ForgeSwitcherPlacement;
  setForgeSwitcherPlacement: (value: ForgeSwitcherPlacement) => void;
  /**
   * Whether switching to a GitHub account also runs `gh auth switch` in a
   * shell beside the app. Default **on**, per the phase doc's Decisions: it
   * mutates state the user's own terminal shares, which is exactly the class
   * of side effect that gets a switch in this repo (compare `Settings ▸ Git
   * Safety ▸ Allow force-push`) — but the human explicitly asked for the
   * behaviour, so the switch defaults to honouring it rather than to safety.
   * Mirrored into main via `use-settings-sync.ts`/`settings-mirror.ts`,
   * because the account-switch handler that acts on it lives there.
   */
  forgeSyncGhAuthSwitch: boolean;
  setForgeSyncGhAuthSwitch: (value: boolean) => void;
  /**
   * Settings ▸ Agents ▸ "Confine new sessions" (Phase 121 Theme E). New terminal and council sessions run under a
   * macOS Seatbelt profile. Off by default this phase; mirrored into main (`use-settings-sync.ts`), which reads
   * it at spawn.
   */
  confineNewSessions: boolean;
  setConfineNewSessions: (value: boolean) => void;
  /**
   * Settings ▸ Privacy ▸ "Read Claude and Codex history" (Phase 115 Theme F). On by default; off stops every
   * main-side read of `~/.claude` and `~/.codex`. Mirrored into main (`use-settings-sync.ts`).
   */
  readAgentHistory: boolean;
  setReadAgentHistory: (value: boolean) => void;
  /**
   * Settings ▸ Privacy ▸ "Turn off all automatic network" (Phase 115 Theme A). Overrides every per-host switch
   * without changing its stored value. Mirrored into main for `guardedFetch` (`use-settings-sync.ts`).
   */
  egressAllAutomaticOff: boolean;
  setEgressAllAutomaticOff: (value: boolean) => void;
  /** Stored position of each generated Privacy switch (`PrivacySwitchId`); absent ids use the registry default (on). */
  egressSwitches: Record<string, boolean>;
  setEgressSwitch: (id: string, on: boolean) => void;
  /**
   * Settings ▸ Privacy ▸ "Keep local history" (Phase 115 Theme B), in days; `null` keeps forever (default).
   * Applies to scrollback and archived transcripts; mirrored into main, which prunes on start and daily.
   */
  historyRetentionDays: number | null;
  setHistoryRetentionDays: (value: number | null) => void;
  /**
   * Execution mode when triggering skills: 'interactive' (default) or 'headless'.
   */
  skillExecutionMode: SkillExecutionMode;
  setSkillExecutionMode: (mode: SkillExecutionMode) => void;

  inactivityTimeoutS: number;
  setInactivityTimeout: (seconds: number) => void;
  /**
   * Theme I's Workflows settings page. Persisted here like every other
   * setting, but only takes effect in main once changed — `workflows-page.tsx`
   * sends both over `workflow.setDefaults` on every change, the same
   * `update.setChannel` one-way shape; main is not synced on boot.
   */
  workflowDefaultTimeoutS: number;
  setWorkflowDefaultTimeoutS: (seconds: number) => void;
  workflowRunHistoryCap: number;
  setWorkflowRunHistoryCap: (cap: number) => void;
  /**
   * Phase 66 Theme E's one settings field — read directly at send time
   * (`ApiSendRequestRequest.timeoutMs`), never synced to main the way
   * `workflowDefaultTimeoutS` is: a send is a single `invoke` that already
   * carries its own timeout on every call, so there is nothing in main to
   * keep in sync with ahead of time.
   */
  apiClientRequestTimeoutS: number;
  setApiClientRequestTimeoutS: (seconds: number) => void;
  /**
   * Phase 51 Theme B — the three cell metrics `terminal-view.tsx` applies
   * live to every mounted xterm through `terminalFontOptions()`.
   * `terminalFontFamily: ''` is the field's own "unset" state, resolved to
   * the Nerd Font stack by the builder rather than stored here — an empty
   * string persists cleanly and needs no separate `null`/`undefined` case.
   */
  terminalFontFamily: string;
  setTerminalFontFamily: (fontFamily: string) => void;
  terminalFontSize: number;
  setTerminalFontSize: (fontSize: number) => void;
  terminalLineHeight: number;
  setTerminalLineHeight: (lineHeight: number) => void;
  /**
   * Phase 84 Theme E — the terminal session mount policy's two knobs
   * (`session-mount-policy.ts`'s `mountedSessionIds`). A hidden session
   * outside the visible-plus-`terminalKeepRecentSessions` window, or one
   * that has sat hidden past `terminalDisposeAfterMs` regardless of
   * recency, loses its live xterm until revealed again.
   */
  terminalKeepRecentSessions: number;
  setTerminalKeepRecentSessions: (count: number) => void;
  /** Milliseconds; `0` never disposes a hidden session at all. */
  terminalDisposeAfterMs: number;
  setTerminalDisposeAfterMs: (ms: number) => void;
  /**
   * Phase 84 Theme F — how long a hidden browser tab (or its owner window
   * hidden/minimized) sits idle before `browser-service.ts` discards its
   * `WebContentsView`. `0` never discards.
   */
  browserDiscardMs: number;
  setBrowserDiscardMs: (ms: number) => void;
  /** Phase 117 Theme B — whether spellchecking is enabled in the browser partition. */
  browserSpellcheck: boolean;
  setBrowserSpellcheck: (spellcheck: boolean) => void;
  /** Phase 117 Theme G — the ClickFix clipboard watch. On by default; main mirrors it. */
  browserClipboardWatch: boolean;
  setBrowserClipboardWatch: (enabled: boolean) => void;
  /** Phase 122 Theme E — keep visited origins for Guard's sites check. Off by default; main mirrors it via settings sync. */
  browserVisitedOrigins: boolean;
  setBrowserVisitedOrigins: (enabled: boolean) => void;
  /** Phase 117 Theme D — opt-in downloads; `folder: ''` is the default quarantine folder. */
  browserDownloads: { enabled: boolean; folder: string };
  setBrowserDownloads: (downloads: { enabled: boolean; folder: string }) => void;
  /** Phase 117 Theme E — tracker blocking, third-party cookies, referrer trimming, reduced UA. */
  browserPrivacy: {
    blockTrackers: boolean;
    blockThirdPartyCookies: boolean;
    trimReferrer: boolean;
    reduceUserAgent: boolean;
  };
  setBrowserPrivacy: (privacy: UiState['browserPrivacy']) => void;
  /**
   * Phase 117 Theme C — whether the browser's certificate / known-bad interstitial offers "Proceed for
   * this session". Default off, the same shape as `allowForceWithLease`; pushed to main by the browser
   * pane (`use-browser-tabs.ts`) on mount and on every change.
   */
  browserAllowSiteProceed: boolean;
  setBrowserAllowSiteProceed: (allow: boolean) => void;
  /** Phase 117 Theme C — Settings ▸ Privacy's reputation-feed switches (URLhaus, OpenPhish), each default off. */
  browserReputationFeeds: { urlhaus: boolean; openphish: boolean };
  setBrowserReputationFeed: (feed: 'urlhaus' | 'openphish', enabled: boolean) => void;
  /**
   * Phase 64 Theme C — the Files-view Monaco editor's own preferences,
   * mirroring the terminal font trio above exactly. `editorFontFamily: ''` is
   * this field's own "unset" state, resolved to `DEFAULT_EDITOR_FONT_FAMILY`
   * by the editor rather than stored here, same reasoning as the terminal's.
   */
  editorFontFamily: string;
  setEditorFontFamily: (fontFamily: string) => void;
  editorFontSize: number;
  setEditorFontSize: (fontSize: number) => void;
  editorMinimap: boolean;
  setEditorMinimap: (minimap: boolean) => void;
  editorTabSize: number;
  setEditorTabSize: (tabSize: number) => void;
  editorWordWrap: boolean;
  setEditorWordWrap: (wordWrap: boolean) => void;
  cycleDurationS: number;
  setCycleDuration: (seconds: number) => void;
  requirePasscode: boolean;
  setRequirePasscode: (require: boolean) => void;
  /**
   * Phase 22 Theme F's opt-in — same shape as `forgeWritesEnabled` (Phase 20):
   * default off, so a fresh install cannot force-push anything until someone
   * deliberately turns it on. The ref badge menu's force-with-lease entry
   * checks this before it will even offer the item.
   */
  allowForceWithLease: boolean;
  setAllowForceWithLease: (allow: boolean) => void;
  /** Phase 76 Theme D — IP geolocation for title-bar weather; default off. */
  locateByIpEnabled: boolean;
  setLocateByIpEnabled: (enabled: boolean) => void;
  /**
   * "Launch and run" (Phase 50 Theme B) — same shape as `forgeWritesEnabled`
   * and `allowForceWithLease`: default off, so a fresh install cannot send a
   * remote-composed prompt to an agent until someone deliberately turns it
   * on. Reveals the button on a card's composer; it does not remove the
   * confirm dialog that button still shows before it sends anything — a
   * kanban prompt is composed from remote GitHub text, unlike a FAB loop's
   * fixed, user-authored one, and that is the argument the confirm exists
   * to carry.
   */
  launchAndRunEnabled: boolean;
  setLaunchAndRunEnabled: (enabled: boolean) => void;
  /**
   * The companion (Phase 79) — three switches, not one, and all three default
   * off. `companionEnabled` reveals the panel and the `C` leaf at all;
   * `companionHandsFree` is the only thing that ever passes `autoSend: true`
   * to a hand-off (and only after the companion has spoken the command aloud);
   * the microphone is Theme F's own third gate, which needs a provider key
   * before it can be turned on at all.
   */
  companionEnabled: boolean;
  setCompanionEnabled: (enabled: boolean) => void;
  /**
   * Hands-free run. Separate from `companionEnabled` on purpose: hearing the
   * companion is one decision, letting it press Return in a terminal is
   * another, and this app's default everywhere else is typed-not-sent
   * (`use-skill-handoff.ts` passes `autoSend: false`).
   */
  companionHandsFree: boolean;
  setCompanionHandsFree: (handsFree: boolean) => void;
  /**
   * What the companion calls you — "sir", "Ada", anything. A pill list, the
   * same closable-pill design `companionNames` uses for "What you call it"
   * (Ad Hoc: it used to be one string). Empty by default; every phrase bank
   * entry reads correctly with none picked, since `pickHonorific` resolving
   * an empty list to `''` is exactly the empty-honorific case
   * `interpolatePhrase` (`shared/src/companion.ts`) already collapses
   * cleanly.
   */
  companionHonorifics: string[];
  setCompanionHonorifics: (honorifics: string[]) => void;
  /**
   * The names the companion answers to — a pill per name in Settings.
   * Greenfield (Phase 80 Theme D): there is no prior scalar to carry
   * forward, so a fresh install and a migrated pre-v15 install both land on
   * `['Companion']`, the label that was hardcoded before this setting
   * existed. Always non-empty — the settings page blocks deleting the last
   * pill rather than this array ever going empty, so every reader of
   * `companionNames` (including `matchesCompanionName`) can assume at least
   * one entry.
   */
  companionNames: string[];
  setCompanionNames: (names: string[]) => void;
  /**
   * Free text describing how the companion should behave — its tone, its
   * quirks (Ad Hoc: Settings ▸ Companion ▸ Personality's "About the
   * companion" field, alongside the `companionNames`/`companionHonorifics`
   * pill pairs it complements rather than replaces). `''` by default, and
   * empty means "not set" — `ask.ts`'s system prompts must read exactly as
   * they do today when this is empty, never a dangling header. Validated and
   * trimmed on save against `CompanionPersonalitySchema`
   * (`shared/src/companion.ts`).
   */
  companionPersonality: string;
  setCompanionPersonality: (personality: string) => void;
  /**
   * Free text the user writes about themselves, so the companion's `ask.ts`
   * prompts have context on who they're talking to (Ad Hoc: Settings ▸
   * Companion ▸ Personality's "About me" field). Same defaults and
   * validation posture as {@link companionPersonality} —
   * `CompanionAboutUserSchema`.
   */
  companionAboutUser: string;
  setCompanionAboutUser: (aboutUser: string) => void;
  /**
   * The chosen voice, per engine (Ad Hoc: every voice mode gets its own
   * memory, so switching engines never silently drops back to a default).
   * `system` is a `speechSynthesis` voice URI, or null for the platform
   * default — a URI rather than a name because names collide across locales.
   * `local` is a `CompanionLocalVoiceId` (`af_heart`, …), or null for
   * `COMPANION_LOCAL_VOICE_DEFAULT`. Migrated forward from the single
   * `companionVoice` string at v15 → v16 (`system` inherits its value;
   * `local` starts unset).
   */
  companionVoices: CompanionVoiceSelection;
  setCompanionVoice: (engine: CompanionVoiceEngine, voiceId: string | null) => void;
  /**
   * Whether the companion actually reads its turns out loud.
   *
   * **The only `companion*` preference that defaults ON**, and the one that
   * fixes what Phase 79 shipped: `setCompanionSpeaker` was never called in
   * production, so `runtime.ts` ran the whole flow against `silentSpeaker` and
   * every turn landed `spoken: false`. A user who had turned the companion on
   * — read the switch's own hint, which says "lets the app speak" and "it
   * greets you out loud" — heard nothing.
   *
   * So this is not a fourth gate on top of `companionEnabled`; it is the
   * *escape hatch from* it. Enabling the companion is the decision to be
   * spoken to. This switch exists for the person who wants the thread and the
   * routing without the voice — a shared office, a call — and defaulting it
   * off would have re-created the bug it exists to fix.
   */
  companionSpeakAloud: boolean;
  setCompanionSpeakAloud: (speakAloud: boolean) => void;
  /** Whether the companion may offer elevator music on a long wait (Theme G). Default on — it only ever *offers*. */
  companionMusicOffer: boolean;

  /**
   * "Companion volume", 0–1, scaling everything Theme G synthesises — the
   * whistle and the elevator loop — through the one master `GainNode` in
   * `features/companion/audio/context.ts`.
   *
   * 0.7 rather than 1: the whistle and the loop are *background*, and a
   * default that competes with the speaking voice is a default nobody keeps.
   * Speech itself is not scaled by this — `speechSynthesis` volume is the OS
   * voice's own, and a slider that quietly moved both would make "turn the
   * music down" mean "stop being able to hear it".
   */
  companionVolume: number;
  setCompanionVolume: (volume: number) => void;

  /**
   * How the mic button behaves (Theme F): hold it to talk, or tap to start
   * and tap to stop.
   *
   * Push-to-talk is the default because it cannot leave a microphone open —
   * releasing is the same gesture as stopping, so there is no state to
   * forget. Toggle exists for a long dictation and for anyone who cannot hold
   * a button, which is an accessibility case rather than a preference.
   */
  companionMicMode: CompanionMicMode;
  setCompanionMicMode: (mode: CompanionMicMode) => void;
  /**
   * Which engine `voice-ports.ts` reaches for on a mic press (Ad Hoc:
   * companion input + voice improvements) — `server` (Theme F's original
   * `MediaRecorder` + IPC path) or `webSpeech` (the browser's own
   * `SpeechRecognition`, opt-in only). `server` is the default and what every
   * migrated install keeps: Web Speech's own docblock
   * (`features/companion/web-speech.ts`) explains why it usually fails with a
   * `network` error inside Electron, which is exactly why flipping this is a
   * deliberate choice rather than the thing a fresh install lands on.
   */
  companionSttEngine: CompanionSttEngine;
  setCompanionSttEngine: (engine: CompanionSttEngine) => void;
  /**
   * Which recogniser transcribes the server engine's audio (Phase 109 Theme
   * B) — the Settings ▸ Companion ▸ Microphone "Provider" select, which was a
   * local `useState` before this and so forgot the choice on every reload.
   * `null` is "automatic", today's resolution in main's `resolveProviderId`
   * (the one configured cloud key if there is exactly one, else offline
   * Whisper) and what every migrated install lands on. Sent with each
   * `transcribe` request. `never`-tier: only the page changes it.
   */
  companionSttProvider: SttProviderId | null;
  /**
   * Named bundles of voice, personality and honorifics (Phase 109 Theme G),
   * at most `COMPANION_PROFILES_MAX`. Seeded `[]` by the v32 migration in
   * Theme B so Theme G lands without a second one.
   */
  companionProfiles: CompanionProfile[];
  /** The id of the profile last switched to, or `null` — Theme G's, seeded by the same v32 migration. */
  companionActiveProfile: string | null;
  /**
   * Conversation mode (Ad Hoc) — one switch shared by every composer's mic.
   * Off is **Manual**, the default and the original behaviour: hold to talk,
   * and the text is left in the box unsent. On, the mic stays open once a
   * composer starts listening, each phrase is cut at its pause, and the
   * composer sends it itself (`features/companion/conversation.ts`).
   * Default off for the same reason push-to-talk is the default mic mode:
   * an always-open microphone is a choice, never a fresh install's state.
   */
  voiceConversation: boolean;
  setVoiceConversation: (on: boolean) => void;
  /**
   * What a conversation-mode turn needs (Settings ▸ Companion ▸ Microphone):
   * `always` sends every phrase, `wake` only a phrase that starts with one of
   * `companionNames`. Kept while `voiceConversation` is off, so the composer
   * toggle turns back on to whichever trigger was last chosen.
   */
  voiceConversationTrigger: VoiceConversationTrigger;
  setVoiceConversationTrigger: (trigger: VoiceConversationTrigger) => void;
  /** Loading indicator in every AI thread (docs, companion, media). Settings ▸ Appearance. */
  aiThinkingStyle: ThinkingStyle;
  setAiThinkingStyle: (style: ThinkingStyle) => void;
  setCompanionMusicOffer: (offer: boolean) => void;
  /**
   * Phase 59 Theme A — same shape as `allowForceWithLease`: default off, so
   * a fresh install cannot scan/clean/kill anything until someone
   * deliberately turns the Workspace Optimizer on.
   */
  optimizerEnabled: boolean;
  setOptimizerEnabled: (enabled: boolean) => void;
  /**
   * Phase 73 Theme C — the first of a three-factor gate (with
   * `optimizerEnabled` and `systemCacheConsentGiven`) for cleaning caches
   * outside any repo Midnite manages. Unlike `allowForceWithLease`, clicking
   * this checkbox does NOT set it directly — only the one-time consent
   * dialog's confirm does, so there is no window where the setting is on
   * without consent recorded. Default off.
   */
  allowSystemCacheClean: boolean;
  setAllowSystemCacheClean: (allow: boolean) => void;
  /**
   * Set once, the first time the user confirms the one-time consent dialog.
   * Records a FACT about what the user was shown, not a live permission —
   * toggling `allowSystemCacheClean` off and back on does not re-ask. Only a
   * fresh install or a fresh profile does.
   */
  systemCacheConsentGiven: boolean;
  setSystemCacheConsentGiven: (given: boolean) => void;
  /**
   * Phase 74 Theme C/D — a separate consent pair, never sharing
   * `allowSystemCacheClean`/`systemCacheConsentGiven`. Emptying the Trash is
   * a qualitatively different blast radius: it destroys content the USER put
   * somewhere with an explicit expectation of recoverability, not a build
   * tool's own cache. Same shape as `allowSystemCacheClean` — clicking the
   * checkbox does NOT set this directly; only the one-time acknowledgment
   * dialog's confirm does. Default off.
   */
  allowTrashEmpty: boolean;
  setAllowTrashEmpty: (allow: boolean) => void;
  /**
   * Set once, the first time the user confirms the one-time acknowledgment
   * dialog. A fact about what the user was shown, not a live permission —
   * toggling `allowTrashEmpty` off and back on does not re-ask.
   */
  trashEmptyConsentGiven: boolean;
  setTrashEmptyConsentGiven: (given: boolean) => void;
  /**
   * Phase 72 Theme E — the ecosystems (`Ecosystem`, `shared/domain/optimizer.ts`)
   * a Smart Scan should skip. Stored as the DISABLED set rather than the
   * enabled one, following `hiddenMetrics`'s own docblock reasoning: an
   * allowlist persisted before a member existed would silently hide it for
   * every existing user, and that is not hypothetical here — Phase 73 added
   * `'go'` and Phase 74 adds `'media'`, both of which must scan by default
   * for anyone who upgrades. Default `[]` — everything on.
   */
  disabledEcosystems: Ecosystem[];
  toggleEcosystem: (id: Ecosystem) => void;
  /**
   * Which of the three third-party apps rail apps (Phase 83) are switched on
   * — an allowlist, unlike `disabledEcosystems`'s denylist, because a fresh
   * install (or an upgrade that predates this key entirely) should show NONE
   * of them rather than all three: each app spins up its own embedded
   * `WebContentsView` and login flow the moment it is enabled, which is not
   * something to opt a user into silently. Default `[]`.
   */
  enabledWebApps: WebAppId[];
  setWebAppEnabled: (id: WebAppId, enabled: boolean) => void;
  /**
   * Per-app opt-in to idle discard (Phase 84 Theme F.4).
   * Apps are excluded from discard by default so background music/playback
   * continues. When true for an app, it is discarded after being hidden past
   * the discard threshold.
   */
  webAppDiscardIdle: Record<WebAppId, boolean>;
  setWebAppDiscardIdle: (id: WebAppId, discard: boolean) => void;
  /**
   * Which of the three apps rail roles currently have a popout of their own
   * (Phase 83 Theme D) — the `detachedPages` shape, not the four-panel
   * `*Detached` boolean quartet: a plain array of independent instances that
   * all behave identically, rather than one flag per named field. NOT
   * persisted, for the same reason `detachedPages` isn't: nothing renders a
   * permanently-mounted docked slot for an app the way the terminal/repos/fab/
   * companion quartet does (the flyout is ephemeral and already unpersisted),
   * so a stale `true` here could only mis-decide "open the flyout" vs. "focus
   * the popout" for a window that no longer exists — `use-window-sync.ts`
   * corrects it from main's own registry on the first round trip regardless.
   */
  detachedWebApps: readonly WebAppId[];
  setWebAppDetached: (id: WebAppId, detached: boolean) => void;
  /**
   * Which enabled app the rail's flyout is currently showing, or `null` when
   * it is closed — the flyout has no tab strip (Theme C), so the rail icons
   * ARE the switcher and this is the one piece of state that says which of
   * them is on top. NOT persisted: a dismiss-on-click-away panel with no
   * resizable layout slot of its own starts fresh every launch, the same as
   * `companionPanelOpen`.
   */
  webAppsFlyoutAppId: WebAppId | null;
  /**
   * The app most recently opened from the rail, retained after its flyout
   * closes so the collapsed switcher can keep that one app visible.
   *
   * Runtime-only: app views are reconstructed on launch and there is no
   * useful promise in restoring yesterday's flyout selection.
   */
  lastOpenedWebAppId: WebAppId | null;
  openWebAppsFlyout: (id: WebAppId) => void;
  closeWebAppsFlyout: () => void;
  /**
   * LEGACY plaintext passcode (Phase 91 Theme D). Never written any more: the code lives in main as
   * a scrypt hash. Kept in the persisted blob only so `lock-sync.ts` can forward an existing code
   * to main once and blank this field.
   */
  passcode: string | null;
  /** Whether main holds a passcode. Not persisted — main is the authority, read on mount. */
  hasPasscode: boolean;
  /** Hands the code to main (which hashes it) and flips `hasPasscode`; `null` clears it. */
  setPasscode: (code: string | null) => void;
  passcodeOnlyWhenLocked: boolean;
  setPasscodeOnlyWhenLocked: (onlyWhenLocked: boolean) => void;

  screensaverOpen: boolean;
  screensaverLocked: boolean;
  setScreensaverOpen: (open: boolean, locked?: boolean) => void;
  lockScreen: () => void;
};

/**
 * A user-created group in the repositories sidebar.
 *
 * The group lives in `repoGroups`; which repos belong to it is recorded by
 * adding the repo id to `repoGroupMembership`. That split keeps the membership
 * map cheap to update (one key per repo rather than rewriting the whole groups
 * array every time a repo is added) and lets the panel quickly ask "which group
 * is repo X in?" without scanning every group.
 */
export type RepoGroup = {
  /** Stable UUID, never re-used. */
  id: string;
  name: string;
  color?: string;
};

/**
 * What each entry invokes out of the box — declared beside `AGENT_COMMANDS` in
 * the frame since Phase 113 Theme O (Coder's Tasks seeds its card skills with
 * it too); re-exported so this store's importers do not move.
 */
export { DEFAULT_AGENT_SKILLS };

/**
 * The slice that reaches localStorage — the return type `partialize` produces
 * and `migrate` must therefore also produce. Named so the two cannot drift.
 *
 * Exported (Phase 63 Theme C) so `persisted-keys.ts` can assert, at the type
 * level, that its `PREFERENCE_KEYS`/`SESSION_STATE_KEYS` partition covers
 * `keyof PersistedUi` exactly — a key added here and to neither list is then a
 * typecheck failure at the point of adding it, not a silently orphaned one.
 */
/** Media ▸ Video's right-hand panel tabs. */
export const VIDEO_PANEL_TABS = ['edit', 'brief', 'versions'] as const;
export type VideoPanelTab = (typeof VIDEO_PANEL_TABS)[number];

export type PersistedUi = Pick<
  UiState,
  | 'layout'
  | 'chatsWidthMode'
  | 'mediaTab'
  | 'mediaVideoPanelTab'
  | 'mediaPaneCollapsed'
  | 'mediaExportDir'
  | 'mediaLastDoc'
  | 'mediaLastVideoProject'
  | 'mediaSpeechOn'
  | 'mapUnits'
  | 'collapsedAccordionSections'
  | 'graphColumns'
  | 'graphColumnVisibility'
  | 'navMode'
  | 'collapsedNavSections'
  | 'navGroupOrder'
  | 'collapsedSettingsGroups'
  | 'collapsedRepoSections'
  | 'sectionFilters'
  | 'navVisibility'
  | 'diffShowOldGutter'
  | 'diffLayout'
  | 'graphTheme'
  | 'rendererVariant'
  | 'layoutId'
  | 'knowledgeDetailId'
  | 'selectedRepoId'
  | 'selectedWorktreePath'
  | 'graphDensity'
  | 'graphProvenanceMark'
  | 'graphShowCi'
  | 'settingsPage'
  | 'commitFileView'
  | 'commitMetaOpen'
  | 'changesFileView'
  | 'reposOpen'
  | 'terminalOpen'
  | 'terminalMaximized'
  | 'terminalDock'
  | 'terminalSidebarSide'
  | 'terminalListOpen'
  | 'browserOpen'
  | 'browserLayout'
  | 'linkTarget'
  | 'fabPanelOpen'
  | 'activityTimelineOpen'
  | 'activityTimelineStyle'
  | 'activityTimelineOrientation'
  | 'activityTimeframe'
  | 'activityTimelineGridlines'
  | 'activityTimelineBarLayout'
  | 'activityTimelineAreaLayout'
  | 'fabSessions'
  | 'loopModifierDefaults'
  | 'loopChoices'
  | 'loopAgents'
  | 'loopAgentProfiles'
  | 'loopModels'
  | 'loopSchedules'
  | 'loopVerifySuite'
  | 'loopMaxIterations'
  | 'loopStopOn'
  | 'loopEnabled'
  | 'loopModifierSkills'
  | 'loopRunOptions'
  | 'customLoops'
  | 'autoFetchIntervalMs'
  | 'autoFetchEnabled'
  | 'forgeWritesEnabled'
  | 'forgeAccounts'
  | 'forgeActiveAccountId'
  | 'forgeScopeReposToActiveAccount'
  | 'forgeSwitcherPlacement'
  | 'forgeSyncGhAuthSwitch'
  | 'confineNewSessions'
  | 'readAgentHistory'
  | 'egressAllAutomaticOff'
  | 'egressSwitches'
  | 'historyRetentionDays'
  | 'activeEnvironmentByRepo'
  | 'projectBoardByRepo'
  | 'audioTabByRepo'
  | 'projectsMode'
  | 'projectViewByProject'
  | 'cardSkillByTask'
  | 'columnSkillByProject'
  | 'automateEnabledByProject'
  | 'automateCapByProject'
  | 'blockedByFieldName'
  | 'agentSkills'
  | 'primaryAgent'
  | 'primaryModelByAgent'
  | 'primaryAgentProfileId'
  | 'agentModes'
  | 'agentApiKeys'
  | 'agentBackends'
  | 'headlessAiOllamaModel'
  | 'skillExecutionMode'
  | 'repoGroups'
  | 'repoGroupMembership'
  | 'collapsedRepoGroups'
  | 'collapsedWorkspaces'
  | 'workspaceOrder'
  | 'activeWorkspaceId'
  | 'favouriteRepoIds'
  | 'updatesAutoCheck'
  | 'updateChannel'
  | 'setupState'
  | 'councilConfigCollapsed'
  | 'workflowPaletteCollapsed'
  | 'workflowInspectorCollapsed'
  | 'workflowRunPanelCollapsed'
  | 'inactivityTimeoutS'
  | 'workflowDefaultTimeoutS'
  | 'workflowRunHistoryCap'
  | 'apiClientRequestTimeoutS'
  | 'terminalFontFamily'
  | 'terminalFontSize'
  | 'terminalLineHeight'
  | 'terminalKeepRecentSessions'
  | 'terminalDisposeAfterMs'
  | 'browserDiscardMs'
  | 'browserSpellcheck'
  | 'browserClipboardWatch'
  | 'browserVisitedOrigins'
  | 'browserAllowSiteProceed'
  | 'browserReputationFeeds'
  | 'browserDownloads'
  | 'browserPrivacy'
  | 'editorFontFamily'
  | 'editorFontSize'
  | 'editorMinimap'
  | 'editorTabSize'
  | 'editorWordWrap'
  | 'cycleDurationS'
  | 'requirePasscode'
  | 'passcode'
  | 'passcodeOnlyWhenLocked'
  | 'allowForceWithLease'
  | 'locateByIpEnabled'
  | 'launchAndRunEnabled'
  | 'companionEnabled'
  | 'companionHandsFree'
  | 'companionHonorifics'
  | 'companionNames'
  | 'companionPersonality'
  | 'companionAboutUser'
  | 'companionVoices'
  | 'companionSpeakAloud'
  | 'companionMusicOffer'
  | 'companionVolume'
  | 'companionMicMode'
  | 'companionSttEngine'
  | 'companionSttProvider'
  | 'companionProfiles'
  | 'companionActiveProfile'
  | 'voiceConversation'
  | 'voiceConversationTrigger'
  | 'aiThinkingStyle'
  | 'optimizerEnabled'
  | 'allowSystemCacheClean'
  | 'systemCacheConsentGiven'
  | 'allowTrashEmpty'
  | 'trashEmptyConsentGiven'
  | 'disabledEcosystems'
  | 'enabledWebApps'
  | 'webAppDiscardIdle'
  | 'terminalDetached'
  | 'reposDetached'
  | 'fabDetached'
  | 'browserDetached'
>;

/**
 * Pre-rename state, adopted before the store hydrates — see
 * `persist-rename.ts` for why this cannot be a zustand `migrate`.
 */
adoptRenamedPersistKey('midnite-studio.ui', 'midnite-studio.ui');

/**
 * Where the reload-surviving `activeView` lives — deliberately `sessionStorage`,
 * not the `midnite-studio.ui` `localStorage` key `PersistedUi` writes to.
 *
 * `activeView` is not one of `PersistedUi`'s keys (see the "does not persist
 * the active view" test below), and that exclusion is itself deliberate: a
 * fresh app launch has always landed on Graph, and nothing here should change
 * that. But `app.reload`/`app.hardReload` (`Mod+r`/`Mod+Shift+r`) call
 * `webContents.reload()`/`reloadIgnoringCache()` (`window-chrome.ts`), which —
 * exactly like a browser tab's own refresh — keeps `sessionStorage` intact
 * while dropping everything held only in memory. Closing the window (and so
 * relaunching the app) throws `sessionStorage` away with it, same as a closed
 * browser tab, which is what keeps a full restart landing on Graph.
 */
/**
 * The history push `setActiveView` makes — a no-op for the view already on
 * screen. Shared with `openWorkingCopyInGraph`, which navigates inside a
 * larger `set`.
 */
function navigateTo(
  state: Pick<UiState, 'activeView' | 'viewHistory' | 'viewHistoryIndex' | 'terminalMaximized'>,
  view: ViewId,
): Partial<UiState> {
  if (view === state.activeView) return {};
  const viewHistory = [...state.viewHistory.slice(0, state.viewHistoryIndex + 1), view];
  return {
    activeView: view,
    viewHistory,
    viewHistoryIndex: viewHistory.length - 1,
    ...(state.terminalMaximized ? { terminalMaximized: false } : {}),
  };
}

/**
 * What switching repository resets. Switching repo invalidates every
 * selection scoped to the old one — the ref filter included: refs are
 * per-repo, so carrying `refs/heads/feat-x` into a repo that has no such
 * branch yields an empty graph that looks like missing history.
 */
const repoSwitchReset = (): Partial<UiState> => ({
  selectedWorktreePath: null,
  graphSelection: null,
  graphRefFilter: [],
  graphAuthorFilter: [],
  graphSessionFilter: null,
  graphShaFilter: null,
  graphProvenanceFilter: 'all',
});

export const SESSION_ACTIVE_VIEW_KEY = 'midnite-studio.activeView';

/**
 * The view to boot into: whatever survived the last reload, or `'graph'` for
 * a first launch, a cleared session, or a stored id `VIEW_IDS` no longer
 * recognizes (a view renamed or removed since the value was written).
 *
 * Exported (like `writeSessionActiveView` below) so `ui-store.test.ts` can
 * exercise the read/write pair directly, the same way `persist-rename.test.ts`
 * covers `adoptRenamedPersistKey` — the alternative, reimporting the module
 * with `vi.resetModules()` to re-run `INITIAL_ACTIVE_VIEW`, would only prove
 * the one-time boot read and not the fallback rules themselves.
 */
export function readSessionActiveView(): ViewId {
  try {
    const stored = sessionStorage.getItem(SESSION_ACTIVE_VIEW_KEY);
    // Phase 99 Theme A: `video` became Media's Video tab (the v29 migration
    // points `mediaTab` there for a persisted blob that still says `video`).
    if (stored === 'video') return 'media';
    // The Changes view folded into the graph's working-copy panel.
    if (stored === 'changes') return 'graph';
    // Projects was renamed Tasks, and the Issues view folded into it.
    if (stored === 'projects' || stored === 'issues') return 'tasks';
    if (stored && (VIEW_IDS as readonly string[]).includes(stored)) return stored as ViewId;
  } catch {
    // Private mode or a disabled-storage policy — starting on Graph is a
    // worse return, never a broken one.
  }
  return 'graph';
}

/** Never throws — see `readSessionActiveView` for the same tolerances. */
export function writeSessionActiveView(view: ViewId): void {
  try {
    sessionStorage.setItem(SESSION_ACTIVE_VIEW_KEY, view);
  } catch {
    // Same tolerances as the read side.
  }
}

const INITIAL_ACTIVE_VIEW = readSessionActiveView();

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      activeView: INITIAL_ACTIVE_VIEW,
      viewHistory: [INITIAL_ACTIVE_VIEW],
      viewHistoryIndex: 0,
      settingsPage: 'appearance',
      autoFetchIntervalMs: 60000,
      autoFetchEnabled: true,
      // Default off. A fresh install cannot change anything on GitHub.
      forgeWritesEnabled: false,
      activeEnvironmentByRepo: {},
      projectBoardByRepo: {},
      audioTabByRepo: {},
      projectsMode: {},
      projectViewByProject: {},
      cardSkillByTask: {},
      columnSkillByProject: {},
      automateEnabledByProject: {},
      automateCapByProject: {},
      killSwitchOpen: false,
      killSwitchFlowWorkflowId: null,
      killSwitchFlowRunId: null,
      blockedByFieldName: 'Blocked by',
      agentSkills: DEFAULT_AGENT_SKILLS,
      primaryAgent: 'claude',
      primaryModelByAgent: {},
      primaryAgentProfileId: null,
      pendingAgentFocus: null,
      agentModes: {},
      setAgentMode: (agentId, mode) =>
        set((state) => ({ agentModes: { ...state.agentModes, [agentId]: mode } })),
      agentApiKeys: {},
      removeAgentApiKey: (agentId) =>
        set((state) => {
          const { [agentId]: _dropped, ...rest } = state.agentApiKeys;
          return { agentApiKeys: rest };
        }),
      agentBackends: {},
      setAgentBackend: (agentId, binding) =>
        set((state) => ({ agentBackends: { ...state.agentBackends, [agentId]: binding } })),
      headlessAiOllamaModel: null,
      setHeadlessAiOllamaModel: (model) => set({ headlessAiOllamaModel: model }),
      forgeAccounts: [],
      setForgeAccounts: (forgeAccounts) => set({ forgeAccounts }),
      forgeActiveAccountId: null,
      setForgeActiveAccountId: (forgeActiveAccountId) => set({ forgeActiveAccountId }),
      forgeScopeReposToActiveAccount: true,
      setForgeScopeReposToActiveAccount: (forgeScopeReposToActiveAccount) =>
        set({ forgeScopeReposToActiveAccount }),
      forgeSwitcherPlacement: 'titlebar-right',
      setForgeSwitcherPlacement: (forgeSwitcherPlacement) => set({ forgeSwitcherPlacement }),
      forgeSyncGhAuthSwitch: true,
      setForgeSyncGhAuthSwitch: (forgeSyncGhAuthSwitch) => set({ forgeSyncGhAuthSwitch }),
      confineNewSessions: false,
      setConfineNewSessions: (confineNewSessions) => set({ confineNewSessions }),
      readAgentHistory: true,
      setReadAgentHistory: (readAgentHistory) => set({ readAgentHistory }),
      egressAllAutomaticOff: false,
      setEgressAllAutomaticOff: (egressAllAutomaticOff) => set({ egressAllAutomaticOff }),
      egressSwitches: {},
      setEgressSwitch: (id, on) => set((state) => ({ egressSwitches: { ...state.egressSwitches, [id]: on } })),
      historyRetentionDays: null,
      setHistoryRetentionDays: (historyRetentionDays) => set({ historyRetentionDays }),
      skillExecutionMode: DEFAULT_SKILL_EXECUTION_MODE,
      setSkillExecutionMode: (skillExecutionMode) => set({ skillExecutionMode }),
      inactivityTimeoutS: 900,
      setInactivityTimeout: (inactivityTimeoutS) => set({ inactivityTimeoutS }),
      // Matches `WORKFLOW_NODE_TIMEOUT_MS`/`MAX_STORED_WORKFLOW_RUNS_PER_WORKFLOW`
      // in `shared/workflow.ts` — the same defaults main starts at before any
      // change is sent over `workflow.setDefaults`.
      workflowDefaultTimeoutS: 120,
      setWorkflowDefaultTimeoutS: (workflowDefaultTimeoutS) => set({ workflowDefaultTimeoutS }),
      workflowRunHistoryCap: 20,
      setWorkflowRunHistoryCap: (workflowRunHistoryCap) => set({ workflowRunHistoryCap }),
      // 30s, per the phase doc — a slow staging API and a hung one are
      // indistinguishable at any fixed value, so this is a starting point,
      // not a claim about what's "right".
      apiClientRequestTimeoutS: 30,
      setApiClientRequestTimeoutS: (apiClientRequestTimeoutS) => set({ apiClientRequestTimeoutS }),
      terminalFontFamily: '',
      setTerminalFontFamily: (terminalFontFamily) => set({ terminalFontFamily }),
      terminalFontSize: DEFAULT_TERMINAL_FONT_SIZE,
      setTerminalFontSize: (terminalFontSize) => set({ terminalFontSize }),
      terminalLineHeight: DEFAULT_TERMINAL_LINE_HEIGHT,
      setTerminalLineHeight: (terminalLineHeight) => set({ terminalLineHeight }),
      terminalKeepRecentSessions: DEFAULT_KEEP_RECENT_SESSIONS,
      setTerminalKeepRecentSessions: (terminalKeepRecentSessions) =>
        set({ terminalKeepRecentSessions }),
      terminalDisposeAfterMs: DEFAULT_SESSION_DISPOSE_AFTER_MS,
      setTerminalDisposeAfterMs: (terminalDisposeAfterMs) => set({ terminalDisposeAfterMs }),
      browserDiscardMs: DEFAULT_BROWSER_DISCARD_MS,
      setBrowserDiscardMs: (browserDiscardMs) => set({ browserDiscardMs }),
      browserSpellcheck: false,
      setBrowserSpellcheck: (browserSpellcheck) => {
        set({ browserSpellcheck });
        bridge()?.browser.setSpellcheck({ enabled: browserSpellcheck });
      },
      browserClipboardWatch: true,
      setBrowserClipboardWatch: (browserClipboardWatch) => set({ browserClipboardWatch }),
      browserVisitedOrigins: false,
      setBrowserVisitedOrigins: (browserVisitedOrigins) => set({ browserVisitedOrigins }),
      browserAllowSiteProceed: false,
      // Both push to main directly as well as through the browser pane's effect: Settings can be
      // open with no pane mounted, and turning the proceed switch off must revoke bypasses now.
      setBrowserAllowSiteProceed: (browserAllowSiteProceed) => {
        set({ browserAllowSiteProceed });
        bridge()?.browser.setSiteSafety({ allowProceed: browserAllowSiteProceed, feeds: get().browserReputationFeeds });
      },
      browserReputationFeeds: { urlhaus: false, openphish: false },
      setBrowserReputationFeed: (feed, enabled) => {
        set((state) => ({ browserReputationFeeds: { ...state.browserReputationFeeds, [feed]: enabled } }));
        const { browserAllowSiteProceed, browserReputationFeeds } = get();
        bridge()?.browser.setSiteSafety({ allowProceed: browserAllowSiteProceed, feeds: browserReputationFeeds });
      },
      browserDownloads: { enabled: false, folder: '' },
      setBrowserDownloads: (browserDownloads) => set({ browserDownloads }),
      browserPrivacy: { blockTrackers: true, blockThirdPartyCookies: true, trimReferrer: true, reduceUserAgent: true },
      setBrowserPrivacy: (browserPrivacy) => set({ browserPrivacy }),
      editorFontFamily: '',
      setEditorFontFamily: (editorFontFamily) => set({ editorFontFamily }),
      editorFontSize: DEFAULT_EDITOR_FONT_SIZE,
      setEditorFontSize: (editorFontSize) => set({ editorFontSize }),
      editorMinimap: false,
      setEditorMinimap: (editorMinimap) => set({ editorMinimap }),
      editorTabSize: DEFAULT_EDITOR_TAB_SIZE,
      setEditorTabSize: (editorTabSize) => set({ editorTabSize }),
      editorWordWrap: false,
      setEditorWordWrap: (editorWordWrap) => set({ editorWordWrap }),
      cycleDurationS: 10,
      setCycleDuration: (cycleDurationS) => set({ cycleDurationS }),
      requirePasscode: false,
      setRequirePasscode: (requirePasscode) => set({ requirePasscode }),
      // Default off, same as forgeWritesEnabled: a fresh install cannot
      // force-push anything until someone deliberately turns it on.
      allowForceWithLease: false,
      setAllowForceWithLease: (allowForceWithLease) => set({ allowForceWithLease }),
      locateByIpEnabled: false,
      setLocateByIpEnabled: (locateByIpEnabled) => set({ locateByIpEnabled }),
      // Default off, same reasoning: a fresh install cannot send a
      // remote-composed prompt to an agent until someone deliberately turns
      // it on.
      launchAndRunEnabled: false,
      setLaunchAndRunEnabled: (launchAndRunEnabled) => set({ launchAndRunEnabled }),
      // Default off, same reasoning once more: a fresh install neither speaks
      // nor listens, and cannot press Return in a terminal, until someone
      // deliberately turns each of those on. `companionMusicOffer` is the one
      // that defaults ON, because it only ever produces an offer the user can
      // decline.
      companionEnabled: false,
      setCompanionEnabled: (companionEnabled) => set({ companionEnabled }),
      companionHandsFree: false,
      setCompanionHandsFree: (companionHandsFree) => set({ companionHandsFree }),
      companionHonorifics: [],
      setCompanionHonorifics: (companionHonorifics) => set({ companionHonorifics }),
      // The one name that already existed as a hardcoded label — a fresh
      // install's behavior doesn't change (Phase 80 Theme D, Finding 5).
      companionNames: ['Companion'],
      setCompanionNames: (companionNames) => set({ companionNames }),
      companionPersonality: '',
      setCompanionPersonality: (companionPersonality) => set({ companionPersonality }),
      companionAboutUser: '',
      setCompanionAboutUser: (companionAboutUser) => set({ companionAboutUser }),
      companionVoices: { system: null, local: null },
      setCompanionVoice: (engine, voiceId) =>
        set((state) => ({ companionVoices: { ...state.companionVoices, [engine]: voiceId } })),
      // ON by default — see the field's docblock. Every other `companion*`
      // switch defaults off; this one is inside `companionEnabled`, not
      // beside it.
      companionSpeakAloud: true,
      setCompanionSpeakAloud: (companionSpeakAloud) => set({ companionSpeakAloud }),
      companionMusicOffer: true,
      setCompanionMusicOffer: (companionMusicOffer) => set({ companionMusicOffer }),
      companionVolume: DEFAULT_COMPANION_VOLUME,
      setCompanionVolume: (companionVolume) =>
        // Clamped here as well as in `audio/context.ts`: the store is what
        // persists, and a bad value written once would survive every relaunch.
        set({ companionVolume: Math.min(1, Math.max(0, companionVolume)) }),
      companionMicMode: 'push',
      setCompanionMicMode: (companionMicMode) => set({ companionMicMode }),
      companionSttEngine: 'server',
      companionSttProvider: null,
      companionProfiles: [],
      companionActiveProfile: null,
      aiThinkingStyle: 'spinner',
      setAiThinkingStyle: (aiThinkingStyle) => set({ aiThinkingStyle }),
      setCompanionSttEngine: (companionSttEngine) => set({ companionSttEngine }),
      voiceConversation: false,
      setVoiceConversation: (voiceConversation) => set({ voiceConversation }),
      voiceConversationTrigger: 'always',
      setVoiceConversationTrigger: (voiceConversationTrigger) => set({ voiceConversationTrigger }),
      // Default off, same reasoning: a fresh install cannot scan or delete
      // anything, or list/kill a system process, until someone deliberately
      // turns the optimizer on.
      optimizerEnabled: false,
      setOptimizerEnabled: (optimizerEnabled) => set({ optimizerEnabled }),
      // Default off, same reasoning again — cleaning caches outside any repo
      // Midnite manages needs its own opt-in, set only by the one-time
      // consent dialog's confirm (see `setAllowSystemCacheClean`'s docblock).
      allowSystemCacheClean: false,
      setAllowSystemCacheClean: (allowSystemCacheClean) => set({ allowSystemCacheClean }),
      systemCacheConsentGiven: false,
      setSystemCacheConsentGiven: (systemCacheConsentGiven) => set({ systemCacheConsentGiven }),
      // Phase 74 — a separate pair, never sharing the above: emptying the
      // Trash is permanent, with no undo, unlike a rebuildable dev-tool cache.
      allowTrashEmpty: false,
      setAllowTrashEmpty: (allowTrashEmpty) => set({ allowTrashEmpty }),
      trashEmptyConsentGiven: false,
      setTrashEmptyConsentGiven: (trashEmptyConsentGiven) => set({ trashEmptyConsentGiven }),
      // Disabled set, not the enabled one — see the interface docblock.
      disabledEcosystems: [],
      // Enabled set, not a disabled one — see the interface docblock.
      enabledWebApps: [],
      webAppDiscardIdle: {
        spotify: false,
        'google-calendar': false,
        youtube: false,
      },
      detachedWebApps: [],
      webAppsFlyoutAppId: null,
      lastOpenedWebAppId: null,
      passcode: null,
      hasPasscode: false,
      setPasscode: (code) => {
        void bridge()?.lock.setPasscode(code);
        set({ hasPasscode: code !== null, passcode: null });
      },
      passcodeOnlyWhenLocked: false,
      setPasscodeOnlyWhenLocked: (passcodeOnlyWhenLocked) => set({ passcodeOnlyWhenLocked }),
      screensaverOpen: false,
      screensaverLocked: false,
      // Phase 91 Theme D: main holds the lock authority (a reload rehydrates this store to
      // "unlocked"); every change here is mirrored to it.
      setScreensaverOpen: (screensaverOpen, screensaverLocked = false) => {
        bridge()?.lock.set(screensaverOpen && screensaverLocked);
        set({ screensaverOpen, screensaverLocked });
      },
      lockScreen: () => {
        bridge()?.lock.set(true);
        set({ screensaverOpen: true, screensaverLocked: true });
      },
      selectedRepoId: null,
      selectedWorktreePath: null,
      graphSelection: null,
      graphWorkingCopyReveal: 0,
      reposOpen: true,
      showAllRepos: false,
      terminalOpen: false,
      terminalMaximized: false,
      terminalDock: 'bottom',
      terminalSidebarSide: 'right',
      terminalListOpen: true,
      browserOpen: false,
      browserLayout: 'full',
      linkTarget: 'in-app',
      browserLauncherOpen: false,
      browserSwitcherOpen: false,
      browserSwitcherSelected: 'full',
      terminalSwitcherOpen: false,
      terminalSwitcherIndex: 0,
      notesOpen: false,
      quickAccessOpen: false,
      fabPanelOpen: false,
      companionPanelOpen: false,
      setCompanionPanelOpen: (companionPanelOpen) =>
        set(companionPanelOpen ? { companionPanelOpen, lastOpenedPanel: 'companion' } : { companionPanelOpen }),
      toggleCompanionPanel: () =>
        set((state) => {
          const companionPanelOpen = !state.companionPanelOpen;
          return companionPanelOpen
            ? { companionPanelOpen, lastOpenedPanel: 'companion' }
            : { companionPanelOpen };
        }),
      lastOpenedPanel: null,
      terminalDetached: false,
      reposDetached: false,
      fabDetached: false,
      companionDetached: false,
      browserDetached: false,
      setDetached: (role, detached) => {
        if (role === 'terminal') set({ terminalDetached: detached });
        else if (role === 'repos') set({ reposDetached: detached });
        else if (role === 'fab') set({ fabDetached: detached });
        else if (role === 'companion') set({ companionDetached: detached });
        else set({ browserDetached: detached });
      },
      detachedPages: [],
      setPageDetached: (role, detached) => {
        const current = get().detachedPages;
        if (current.includes(role) === detached) return;
        set({
          detachedPages: detached
            ? [...current, role]
            : current.filter((entry) => entry !== role),
        });
      },
      activityTimelineOpen: false,
      activityTimelineStyle: 'bars',
      activityTimelineOrientation: 'horizontal',
      activityTimeframe: 'week',
      activityTimelineGridlines: false,
      activityTimelineBarLayout: 'diverging',
      activityTimelineAreaLayout: 'overlaid',
      activeFabTab: 'guard',
      fabSessions: {},
      setFabSession: (tab, sessionId) =>
        set((state) => {
          const next = { ...state.fabSessions };
          if (sessionId === undefined) delete next[tab];
          else next[tab] = sessionId;
          return { fabSessions: next };
        }),
      fabPrevSessions: {},
      setFabPrevSession: (tab, sessionId) =>
        set((state) => {
          const next = { ...state.fabPrevSessions };
          if (sessionId === undefined) delete next[tab];
          else next[tab] = sessionId;
          return { fabPrevSessions: next };
        }),
      loopModifierDefaults: {},
      setLoopModifierDefault: (loopId, modifierId, on) =>
        set((state) => ({
          loopModifierDefaults: {
            ...state.loopModifierDefaults,
            [loopId]: { ...state.loopModifierDefaults[loopId], [modifierId]: on },
          },
        })),
      loopModifierChecks: {},
      setLoopModifierCheck: (loopId, modifierId, on) =>
        set((state) => ({
          loopModifierChecks: {
            ...state.loopModifierChecks,
            [loopId]: { ...state.loopModifierChecks[loopId], [modifierId]: on },
          },
        })),
      loopChoices: {},
      setLoopChoice: (loopId, choiceId, optionId) =>
        set((state) => ({
          loopChoices: {
            ...state.loopChoices,
            [loopId]: { ...state.loopChoices[loopId], [choiceId]: optionId },
          },
        })),
      loopAgents: {},
      setLoopAgent: (loopId, agentId) =>
        set((state) => ({ loopAgents: { ...state.loopAgents, [loopId]: agentId } })),
      loopAgentProfiles: {},
      setLoopAgentProfile: (loopId, profileId) =>
        set((state) => ({
          loopAgentProfiles:
            profileId === null ? omitKey(state.loopAgentProfiles, loopId) : { ...state.loopAgentProfiles, [loopId]: profileId },
        })),
      loopModels: {},
      setLoopModel: (loopId, model) =>
        set((state) => ({ loopModels: { ...state.loopModels, [loopId]: model } })),
      loopSchedules: {},
      setLoopSchedule: (loopId, schedule) =>
        set((state) => ({ loopSchedules: { ...state.loopSchedules, [loopId]: schedule } })),
      loopVerifySuite: {},
      setLoopVerifySuite: (loopId, suiteId) =>
        set((state) => ({ loopVerifySuite: { ...state.loopVerifySuite, [loopId]: suiteId } })),
      loopMaxIterations: {},
      setLoopMaxIterations: (loopId, max) =>
        set((state) => ({ loopMaxIterations: { ...state.loopMaxIterations, [loopId]: Math.max(0, Math.floor(max)) } })),
      loopStopOn: {},
      setLoopStopOn: (loopId, stopOn) => set((state) => ({ loopStopOn: { ...state.loopStopOn, [loopId]: stopOn } })),
      loopExtras: {},
      setLoopExtras: (loopId, text) =>
        set((state) => ({ loopExtras: { ...state.loopExtras, [loopId]: text } })),
      loopEnabled: {},
      setLoopEnabled: (loopId, on) =>
        set((state) => ({ loopEnabled: { ...state.loopEnabled, [loopId]: on } })),
      loopModifierSkills: {},
      setLoopModifierSkill: (loopId, modifierId, skill) =>
        set((state) => ({
          loopModifierSkills: {
            ...state.loopModifierSkills,
            [loopId]: { ...state.loopModifierSkills[loopId], [modifierId]: skill },
          },
        })),
      loopRunOptions: {},
      setLoopRunOptions: (loopId, patch) =>
        set((state) => ({
          loopRunOptions: {
            ...state.loopRunOptions,
            [loopId]: { ...state.loopRunOptions[loopId], ...patch },
          },
        })),
      customLoops: [],
      customLoopEditing: null,
      customLoopFresh: null,
      createCustomLoop: () => {
        const loop = createBlankCustomLoop();
        const id = loop.id as FabTab;
        set((state) => ({
          customLoops: [...state.customLoops, loop],
          activeFabTab: id,
          customLoopEditing: loop.id,
          customLoopFresh: loop.id,
        }));
        return id;
      },
      startCustomLoopFrom: (loopId, sourceLoopId) =>
        set((state) => {
          const current = state.customLoops.find((loop) => loop.id === loopId);
          if (!current) return {};
          const source = DEFAULT_LOOPS.find((loop) => loop.id === sourceLoopId);
          const template = source
            ? duplicateLoopAsCustom(
                source,
                (state.agentSkills as Record<string, string | undefined>)[source.agentCommandId] ??
                  source.fallbackPrompt,
              )
            : createBlankCustomLoop();
          const next = restartCustomLoop(current, template);
          return {
            customLoops: state.customLoops.map((loop) => (loop.id === loopId ? next : loop)),
            // The old content's per-run toggles name options that no longer exist.
            loopModifierChecks: omitKey(state.loopModifierChecks, loopId),
            loopModifierDefaults: omitKey(state.loopModifierDefaults, loopId),
            loopChoices: omitKey(state.loopChoices, loopId),
            loopModifierSkills: omitKey(state.loopModifierSkills, loopId),
          };
        }),
      updateCustomLoop: (loopId, edit) =>
        set((state) => {
          const index = state.customLoops.findIndex((loop) => loop.id === loopId);
          if (index < 0) return {};
          const next = edit(state.customLoops[index]!);
          const customLoops = [...state.customLoops];
          customLoops[index] = { ...next, id: loopId, custom: true };
          return {
            customLoops,
            ...(state.customLoopFresh === loopId ? { customLoopFresh: null } : {}),
          };
        }),
      deleteCustomLoop: (loopId) =>
        set((state) => {
          const index = state.customLoops.findIndex((loop) => loop.id === loopId);
          if (index < 0) return {};
          const customLoops = state.customLoops.filter((loop) => loop.id !== loopId);
          const cleared: Partial<UiState> = {};
          for (const key of PER_LOOP_KEYS) {
            (cleared as Record<string, unknown>)[key] = omitKey(
              state[key] as Record<string, unknown>,
              loopId,
            );
          }
          // The tab to its left: the previous custom loop, or the last built-in.
          const fallback = (customLoops[index - 1]?.id ??
            DEFAULT_LOOPS[DEFAULT_LOOPS.length - 1]!.id) as FabTab;
          return {
            ...cleared,
            customLoops,
            ...(state.activeFabTab === loopId ? { activeFabTab: fallback } : {}),
            ...(state.customLoopEditing === loopId ? { customLoopEditing: null } : {}),
            ...(state.customLoopFresh === loopId ? { customLoopFresh: null } : {}),
          };
        }),
      setCustomLoopEditing: (loopId) =>
        set((state) => ({
          customLoopEditing: loopId,
          // Leaving the new loop's Edit mode settles it — "Start from" is for a new one.
          ...(loopId !== state.customLoopFresh ? { customLoopFresh: null } : {}),
        })),
      updatesAutoCheck: true,
      updateChannel: 'stable',
      occluders: 0,
      incrementOccluders: () => set((s) => ({ occluders: s.occluders + 1 })),
      decrementOccluders: () => set((s) => ({ occluders: Math.max(0, s.occluders - 1) })),
      setUpdatesAutoCheck: (updatesAutoCheck) => set({ updatesAutoCheck }),
      setUpdateChannel: (updateChannel) => set({ updateChannel }),
      setupState: INITIAL_SETUP_STATE,
      updateSetupState: (patch) => set((state) => ({ setupState: { ...state.setupState, ...patch } })),
      setSetupPageSkipped: (pageId, skipped) =>
        set((state) => ({
          setupState: {
            ...state.setupState,
            skippedPageIds: withPageSkipped(state.setupState.skippedPageIds, pageId, skipped),
          },
        })),
      councilConfigCollapsed: false,
      setCouncilConfigCollapsed: (councilConfigCollapsed) => set({ councilConfigCollapsed }),
      workflowPaletteCollapsed: false,
      setWorkflowPaletteCollapsed: (workflowPaletteCollapsed) => set({ workflowPaletteCollapsed }),
      workflowInspectorCollapsed: true,
      setWorkflowInspectorCollapsed: (workflowInspectorCollapsed) => set({ workflowInspectorCollapsed }),
      workflowRunPanelCollapsed: true,
      setWorkflowRunPanelCollapsed: (workflowRunPanelCollapsed) => set({ workflowRunPanelCollapsed }),

      layout: DEFAULT_LAYOUT,
      graphColumns: DEFAULT_GRAPH_COLUMNS,
      graphColumnVisibility: DEFAULT_GRAPH_COLUMN_VISIBILITY,
      navMode: 'auto',
      collapsedNavSections: [],
      navGroupOrder: [],
      setNavGroupOrder: (order) => set({ navGroupOrder: sanitizeNavGroupOrder(order) }),
      chatsWidthMode: DEFAULT_CHAT_WIDTH_MODE,
      setChatsWidthMode: (chatsWidthMode) => set({ chatsWidthMode }),
      mediaTab: 'doc',
      mediaVideoPanelTab: 'brief',
      setMediaVideoPanelTab: (mediaVideoPanelTab) => set({ mediaVideoPanelTab }),
      setMediaTab: (mediaTab) => set({ mediaTab }),
      gameEngineTab: 'editor',
      setGameEngineTab: (gameEngineTab) => set({ gameEngineTab }),
      openMedia: (tab) => {
        const moved = gameDevTargetForMediaTab(tab);
        if (moved?.view === 'assets') return get().openAssets(moved.tab);
        if (moved?.view === 'game-engine') return get().openGameEngine(moved.tab);
        if (tab) set({ mediaTab: tab });
        get().setActiveView('media');
      },
      openAssets: (tab) => {
        if (tab) set({ mediaTab: tab });
        get().setActiveView('assets');
      },
      openGameEngine: (tab) => {
        if (tab) set({ gameEngineTab: tab });
        get().setActiveView('game-engine');
      },
      mediaPaneCollapsed: {},
      setMediaPaneCollapsed: (tab, pane, collapsed) =>
        set((state) => ({
          mediaPaneCollapsed: {
            ...state.mediaPaneCollapsed,
            [tab]: { ...state.mediaPaneCollapsed[tab], [pane]: collapsed },
          },
        })),
      mediaExportDir: null,
      mediaLastDoc: {},
      setMediaLastDoc: (repoId, doc) =>
        set((state) => {
          const prev = state.mediaLastDoc[repoId];
          if (prev?.project === doc.project && prev.path === doc.path) return state;
          return { mediaLastDoc: { ...state.mediaLastDoc, [repoId]: doc } };
        }),
      mediaLastVideoProject: {},
      setMediaLastVideoProject: (repoId, projectId) =>
        set((state) =>
          state.mediaLastVideoProject[repoId] === projectId
            ? state
            : { mediaLastVideoProject: { ...state.mediaLastVideoProject, [repoId]: projectId } },
        ),
      mediaSpeechOn: false,
      mapUnits: 'metric',
      setMapUnits: (mapUnits) => set({ mapUnits }),
      setMediaSpeechOn: (mediaSpeechOn) => set({ mediaSpeechOn }),
      setMediaExportDir: (mediaExportDir) => set({ mediaExportDir }),
      collapsedAccordionSections: [],
      toggleAccordionSection: (key) =>
        set((state) => ({
          collapsedAccordionSections: state.collapsedAccordionSections.includes(key)
            ? state.collapsedAccordionSections.filter((k) => k !== key)
            : [...state.collapsedAccordionSections, key],
        })),
      collapsedSettingsGroups: [],
      collapsedRepoSections: [...DEFAULT_COLLAPSED_REPO_SECTIONS],
      sectionFilters: {},
      navVisibility: {},
      setNavViewVisible: (view, visible) =>
        set((state) => {
          if (visible) {
            if (!(view in state.navVisibility)) return {};
            const { [view]: _dropped, ...rest } = state.navVisibility;
            return { navVisibility: rest };
          }
          if (state.navVisibility[view] === false) return {};
          return { navVisibility: { ...state.navVisibility, [view]: false } };
        }),
      resetNavVisibility: () => set({ navVisibility: {} }),
      repoGroups: [],
      repoGroupMembership: {},
      collapsedRepoGroups: [],
      collapsedWorkspaces: [],
      workspaceOrder: [],
      activeWorkspaceId: null,
      favouriteRepoIds: [],
      graphTheme: DEFAULT_GRAPH_THEME,
      rendererVariant: DEFAULT_KNOWLEDGE_VARIANT,
      layoutId: DEFAULT_KNOWLEDGE_LAYOUT,
      knowledgeDetailId: DEFAULT_KNOWLEDGE_DETAIL,
      graphDensity: DEFAULT_GRAPH_DENSITY,
      graphRefFilter: [],
      graphAuthorFilter: [],
      graphSessionFilter: null,
      graphShaFilter: null,
      graphProvenanceFilter: 'all',
      graphProvenanceMark: DEFAULT_PROVENANCE_MARK_MODE,
      graphShowCi: true,
      diffShowOldGutter: DIFF_PREF_DEFAULTS.diffShowOldGutter,
      diffLayout: DIFF_PREF_DEFAULTS.diffLayout,

      commitFileView: DIFF_PREF_DEFAULTS.commitFileView,
      commitMetaOpen: true,
      changesFileView: DIFF_PREF_DEFAULTS.changesFileView,

      // Guarded: leaving Files with an unsaved edit open waits on the editor's
      // own Save/Discard/Cancel dialog rather than losing the edit silently.
      //
      // De-maximises the terminal when navigating: a maximised terminal covers
      // the entire content area, so any view switch that leaves it maximised
      // would land on a blank screen. The terminal stays open (visible as the
      // normal-height panel) so the session is not disrupted — only the
      // fullscreen state is cleared.
      setActiveView: (view) =>
        useFileEditorStore.getState().guardNavigation(() => set((state) => navigateTo(state, view))),
      // The title bar's Back/Forward buttons change `activeView` exactly like
      // `setActiveView` does, so they carry the same guard.
      goBack: () =>
        useFileEditorStore.getState().guardNavigation(() =>
          set((state) => {
            if (state.viewHistoryIndex <= 0) return {};
            const viewHistoryIndex = state.viewHistoryIndex - 1;
            return { activeView: state.viewHistory[viewHistoryIndex], viewHistoryIndex };
          }),
        ),
      goForward: () =>
        useFileEditorStore.getState().guardNavigation(() =>
          set((state) => {
            if (state.viewHistoryIndex >= state.viewHistory.length - 1) return {};
            const viewHistoryIndex = state.viewHistoryIndex + 1;
            return { activeView: state.viewHistory[viewHistoryIndex], viewHistoryIndex };
          }),
        ),
      setSettingsPage: (settingsPage) => set({ settingsPage }),
      // See `repoSwitchReset` for what a switch invalidates.
      selectRepo: (selectedRepoId) =>
        useFileEditorStore.getState().guardNavigation(() => set({ ...repoSwitchReset(), selectedRepoId })),
      selectWorktree: (selectedWorktreePath) =>
        useFileEditorStore.getState().guardNavigation(() => set({ selectedWorktreePath })),
      selectCommit: (sha) => set({ graphSelection: sha === null ? null : { kind: 'commit', sha } }),
      selectWorkingTree: (open) =>
        set((state) =>
          open
            ? { graphSelection: { kind: 'working-tree' } }
            : state.graphSelection?.kind === 'working-tree'
              ? { graphSelection: null }
              : state,
        ),
      // One guarded `set`, not `selectRepo` + `selectWorktree` +
      // `setActiveView` in a row: each of those guards on its own, so a dirty
      // editor would otherwise ask the same question up to three times.
      openWorkingCopyInGraph: (target = {}) =>
        useFileEditorStore.getState().guardNavigation(() =>
          set((state) => {
            const switchingRepo = target.repoId !== undefined && target.repoId !== state.selectedRepoId;
            return {
              ...(switchingRepo ? { ...repoSwitchReset(), selectedRepoId: target.repoId } : {}),
              ...(target.worktreePath !== undefined ? { selectedWorktreePath: target.worktreePath } : {}),
              ...navigateTo(state, 'graph'),
              graphSelection: { kind: 'working-tree' },
              graphWorkingCopyReveal: state.graphWorkingCopyReveal + 1,
            };
          }),
        ),
      selectStash: (selector) =>
        set({ graphSelection: selector === null ? null : { kind: 'stash', selector } }),
      selectConflict: (path) =>
        set({ graphSelection: path === null ? null : { kind: 'conflict', path } }),
      toggleRepos: () => set((state) => ({ reposOpen: !state.reposOpen })),
      setReposOpen: (reposOpen) => set({ reposOpen }),
      toggleShowAllRepos: () => set((state) => ({ showAllRepos: !state.showAllRepos })),
      toggleTerminal: () => set((state) => ({ terminalOpen: !state.terminalOpen })),
      setTerminalOpen: (terminalOpen) => set({ terminalOpen }),
      toggleTerminalMaximized: () =>
        set((state) => ({ terminalMaximized: !state.terminalMaximized })),
      setTerminalMaximized: (terminalMaximized) => set({ terminalMaximized }),
      toggleTerminalHalfMaximized: () =>
        set((state) => {
          if (!state.terminalOpen) {
            return { terminalOpen: true, terminalMaximized: false };
          }
          return { terminalMaximized: !state.terminalMaximized };
        }),
      setTerminalDock: (terminalDock) => set({ terminalDock }),
      toggleTerminalDock: () =>
        set((state) => ({ terminalDock: state.terminalDock === 'right' ? 'bottom' : 'right' })),
      setTerminalSidebarSide: (terminalSidebarSide) => set({ terminalSidebarSide }),
      toggleTerminalList: () =>
        set((state) => ({ terminalListOpen: !state.terminalListOpen })),
      /*
        Asymmetric on purpose. Closing is unambiguous, so it just happens;
        OPENING raises the launcher instead, and `openBrowser` is what
        actually shows the pane. A second press while the launcher is up
        dismisses it — the chord stays a toggle from the user's side even
        though there are now three states behind it.
      */
      toggleBrowser: () =>
        set((state) =>
          state.browserOpen
            ? { browserOpen: false, browserLauncherOpen: false }
            : { browserLauncherOpen: !state.browserLauncherOpen },
        ),
      setBrowserOpen: (browserOpen) => set({ browserOpen, browserLauncherOpen: false }),
      openBrowser: (browserLayout) =>
        set({ browserOpen: true, browserLayout, browserLauncherOpen: false }),
      setBrowserLayout: (browserLayout) => set({ browserLayout }),
      setLinkTarget: (linkTarget) => set({ linkTarget }),
      toggleLinkTarget: () =>
        set((state) => ({ linkTarget: state.linkTarget === 'in-app' ? 'system' : 'in-app' })),
      closeBrowserLauncher: () => set({ browserLauncherOpen: false }),
      openBrowserSwitcher: (initial) =>
        set((state) => {
          const start = initial ?? state.browserLayout;
          const next = cycleBrowserLayout(start, 1);
          return {
            browserSwitcherOpen: true,
            browserSwitcherSelected: next,
          };
        }),
      cycleBrowserSwitcher: (step = 1) =>
        set((state) => ({
          browserSwitcherSelected: cycleBrowserLayout(state.browserSwitcherSelected, step),
        })),
      commitBrowserSwitcher: () =>
        set((state) => {
          if (!state.browserSwitcherOpen) return {};
          return {
            browserOpen: true,
            browserLayout: state.browserSwitcherSelected,
            browserSwitcherOpen: false,
            browserLauncherOpen: false,
          };
        }),
      closeBrowserSwitcher: () => set({ browserSwitcherOpen: false }),
      openTerminalSwitcher: () => set({ terminalSwitcherOpen: true, terminalSwitcherIndex: 0 }),
      cycleTerminalSwitcher: (step, count) =>
        set((state) => {
          if (count <= 0) return {};
          const next = (((state.terminalSwitcherIndex + step) % count) + count) % count;
          return { terminalSwitcherIndex: next };
        }),
      setTerminalSwitcherIndex: (index) => set({ terminalSwitcherIndex: index }),
      closeTerminalSwitcher: () => set({ terminalSwitcherOpen: false }),
      setNotesOpen: (notesOpen) => set({ notesOpen }),
      toggleNotes: () => set((state) => ({ notesOpen: !state.notesOpen })),
      setQuickAccessOpen: (quickAccessOpen) => set({ quickAccessOpen }),
      toggleQuickAccess: () => set((state) => ({ quickAccessOpen: !state.quickAccessOpen })),
      toggleFabPanel: () =>
        set((state) => {
          const fabPanelOpen = !state.fabPanelOpen;
          return fabPanelOpen ? { fabPanelOpen, lastOpenedPanel: 'fab' } : { fabPanelOpen };
        }),
      setFabPanelOpen: (fabPanelOpen) =>
        set(fabPanelOpen ? { fabPanelOpen, lastOpenedPanel: 'fab' } : { fabPanelOpen }),
      toggleActivityTimeline: () =>
        set((state) => ({ activityTimelineOpen: !state.activityTimelineOpen })),
      setActivityTimelineStyle: (activityTimelineStyle) => set({ activityTimelineStyle }),
      setActivityTimelineOrientation: (activityTimelineOrientation) =>
        set({ activityTimelineOrientation }),
      setActivityTimeframe: (activityTimeframe) => set({ activityTimeframe }),
      toggleActivityTimelineGridlines: () =>
        set((state) => ({ activityTimelineGridlines: !state.activityTimelineGridlines })),
      setActivityTimelineGridlines: (activityTimelineGridlines) =>
        set({ activityTimelineGridlines }),
      setActivityTimelineBarLayout: (activityTimelineBarLayout) => set({ activityTimelineBarLayout }),
      setActivityTimelineAreaLayout: (activityTimelineAreaLayout) =>
        set({ activityTimelineAreaLayout }),
      setActiveFabTab: (activeFabTab) => set({ activeFabTab }),
      onFabTabClick: (tab) => {
        set((state) => {
          if (state.activeFabTab === tab) return {};
          // Switch to the tab; terminal session spawning happens in the terminal system
          return { activeFabTab: tab };
        });
      },
      openFabTab: (tab) =>
        set({ fabPanelOpen: true, activeFabTab: tab, lastOpenedPanel: 'fab' }),
      setLayout: (key, value) => set((state) => ({ layout: { ...state.layout, [key]: value } })),
      setGraphColumn: (key, value) =>
        set((state) => ({ graphColumns: { ...state.graphColumns, [key]: value } })),
      setGraphColumnVisible: (column, visible) =>
        set((state) => ({
          graphColumnVisibility: withColumnVisible(state.graphColumnVisibility, column, visible),
        })),
      setNavMode: (navMode) => set({ navMode }),
      toggleNavSection: (key) =>
        set((state) => ({
          collapsedNavSections: state.collapsedNavSections.includes(key)
            ? state.collapsedNavSections.filter((k) => k !== key)
            : [...state.collapsedNavSections, key],
        })),
      toggleSettingsGroup: (key) =>
        set((state) => ({
          collapsedSettingsGroups: state.collapsedSettingsGroups.includes(key)
            ? state.collapsedSettingsGroups.filter((k) => k !== key)
            : [...state.collapsedSettingsGroups, key],
        })),
      toggleRepoSectionKey: (key) =>
        set((state) => ({
          collapsedRepoSections: state.collapsedRepoSections.includes(key)
            ? state.collapsedRepoSections.filter((k) => k !== key)
            : [...state.collapsedRepoSections, key],
        })),
      setSectionFilter: (view, filtered) =>
        set((state) => ({ sectionFilters: { ...state.sectionFilters, [view]: filtered } })),
      resetSectionFilters: () => set({ sectionFilters: {} }),
      createRepoGroup: (name) => {
        const id = `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        set((state) => ({ repoGroups: [...state.repoGroups, { id, name }] }));
        return id;
      },
      renameRepoGroup: (groupId, name) =>
        set((state) => ({
          repoGroups: state.repoGroups.map((g) => (g.id === groupId ? { ...g, name } : g)),
        })),
      setRepoGroupColor: (groupId, color) =>
        set((state) => ({
          repoGroups: state.repoGroups.map((g) => (g.id === groupId ? { ...g, color } : g)),
        })),
      deleteRepoGroup: (groupId) =>
        set((state) => {
          const next: Record<string, string> = {};
          for (const [repoId, gid] of Object.entries(state.repoGroupMembership)) {
            if (gid !== groupId) next[repoId] = gid;
          }
          return {
            repoGroups: state.repoGroups.filter((g) => g.id !== groupId),
            repoGroupMembership: next,
            collapsedRepoGroups: state.collapsedRepoGroups.filter((id) => id !== groupId),
          };
        }),
      reorderRepoGroups: (ids) =>
        set((state) => ({
          repoGroups: ids
            .map((id) => state.repoGroups.find((g) => g.id === id))
            .filter((g): g is RepoGroup => g !== undefined),
        })),
      assignRepoToGroup: (repoId, groupId) =>
        set((state) => ({
          repoGroupMembership: { ...state.repoGroupMembership, [repoId]: groupId },
        })),
      removeRepoFromGroup: (repoId) =>
        set((state) => {
          const { [repoId]: _removed, ...rest } = state.repoGroupMembership;
          return { repoGroupMembership: rest };
        }),
      toggleRepoGroup: (groupId) =>
        set((state) => ({
          collapsedRepoGroups: state.collapsedRepoGroups.includes(groupId)
            ? state.collapsedRepoGroups.filter((id) => id !== groupId)
            : [...state.collapsedRepoGroups, groupId],
        })),
      toggleWorkspace: (workspaceId) =>
        set((state) => ({
          collapsedWorkspaces: state.collapsedWorkspaces.includes(workspaceId)
            ? state.collapsedWorkspaces.filter((id) => id !== workspaceId)
            : [...state.collapsedWorkspaces, workspaceId],
        })),
      setWorkspaceOrder: (workspaceOrder) => set({ workspaceOrder }),
      setActiveWorkspace: (activeWorkspaceId) => set({ activeWorkspaceId }),
      toggleFavouriteRepo: (repoId) =>
        set((state) => ({
          favouriteRepoIds: state.favouriteRepoIds.includes(repoId)
            ? state.favouriteRepoIds.filter((id) => id !== repoId)
            : [...state.favouriteRepoIds, repoId],
        })),
      setGraphTheme: (graphTheme) => set({ graphTheme }),
      setRendererVariant: (rendererVariant) => set({ rendererVariant }),
      setLayoutId: (layoutId) => set({ layoutId }),
      setKnowledgeDetailId: (knowledgeDetailId) => set({ knowledgeDetailId }),
      setGraphDensity: (graphDensity) => set({ graphDensity }),
      setGraphRefFilter: (graphRefFilter) => set({ graphRefFilter }),
      setGraphAuthorFilter: (graphAuthorFilter) => set({ graphAuthorFilter }),
      setGraphSessionFilter: (graphSessionFilter) => set({ graphSessionFilter }),
      setGraphShaFilter: (graphShaFilter) => set({ graphShaFilter }),
      setGraphProvenanceFilter: (graphProvenanceFilter) => set({ graphProvenanceFilter }),
      setGraphProvenanceMark: (graphProvenanceMark) => set({ graphProvenanceMark }),
      setGraphShowCi: (graphShowCi) => set({ graphShowCi }),
      toggleDiffOldGutter: () =>
        set((state) => ({ diffShowOldGutter: !state.diffShowOldGutter })),
      setDiffLayout: (diffLayout) => set({ diffLayout }),
      toggleDiffLayout: () =>
        set((state) => ({ diffLayout: state.diffLayout === 'split' ? 'unified' : 'split' })),

      setCommitFileView: (commitFileView) => set({ commitFileView }),
      toggleCommitMeta: () => set((state) => ({ commitMetaOpen: !state.commitMetaOpen })),
      setChangesFileView: (changesFileView) => set({ changesFileView }),
      toggleEcosystem: (id) =>
        set((state) => ({
          disabledEcosystems: state.disabledEcosystems.includes(id)
            ? state.disabledEcosystems.filter((entry) => entry !== id)
            : [...state.disabledEcosystems, id],
        })),
      // Explicit enabled/disabled, not a toggle: Theme B's `apps.enable`/
      // `apps.disable` IPC calls are two distinct verbs (enable constructs and
      // shows a view; disable tears it down), so the caller — Theme E's
      // settings switch, or Theme C's rail icon — already knows which one it
      // means and should not have to read current state first to pick it.
      setWebAppEnabled: (id, enabled) =>
        set((state) => ({
          enabledWebApps: enabled
            ? state.enabledWebApps.includes(id)
              ? state.enabledWebApps
              : [...state.enabledWebApps, id]
            : state.enabledWebApps.filter((entry) => entry !== id),
        })),
      setWebAppDiscardIdle: (id, discard) =>
        set((state) => ({
          webAppDiscardIdle: {
            ...state.webAppDiscardIdle,
            [id]: discard,
          },
        })),
      // Mirrors `setPageDetached` — add/remove from the array rather than a
      // per-role boolean field, since all three roles behave identically.
      setWebAppDetached: (id, detached) =>
        set((state) => ({
          detachedWebApps: detached
            ? state.detachedWebApps.includes(id)
              ? state.detachedWebApps
              : [...state.detachedWebApps, id]
            : state.detachedWebApps.filter((entry) => entry !== id),
        })),
      openWebAppsFlyout: (id) => set({ webAppsFlyoutAppId: id, lastOpenedWebAppId: id }),
      closeWebAppsFlyout: () => set({ webAppsFlyoutAppId: null }),
      setAutoFetchIntervalMs: (autoFetchIntervalMs) => set({ autoFetchIntervalMs }),
      setAutoFetchEnabled: (autoFetchEnabled) => set({ autoFetchEnabled }),
      setForgeWritesEnabled: (forgeWritesEnabled) => set({ forgeWritesEnabled }),
      setActiveEnvironment: (repoId, environmentId) =>
        set((state) => ({
          activeEnvironmentByRepo: { ...state.activeEnvironmentByRepo, [repoId]: environmentId },
        })),
      setAudioTab: (repoId, tab) =>
        set((state) => ({ audioTabByRepo: { ...state.audioTabByRepo, [repoId]: tab } })),
      setProjectBoard: (repoId, projectId) =>
        set((state) => ({
          projectBoardByRepo: { ...state.projectBoardByRepo, [repoId]: projectId },
        })),
      openRepoIssues: () => {
        const repoId = get().selectedRepoId;
        if (repoId !== null) get().setProjectBoard(repoId, REPO_ISSUES_SOURCE_ID);
        get().setActiveView('tasks');
      },
      setProjectsMode: (repoId, mode) =>
        set((state) => ({ projectsMode: { ...state.projectsMode, [repoId]: mode } })),
      setProjectView: (projectId, patch) =>
        set((state) => {
          const current = state.projectViewByProject[projectId] ?? DEFAULT_PROJECT_VIEW;
          return {
            projectViewByProject: touchProjectView(state.projectViewByProject, projectId, {
              ...current,
              ...patch,
            }),
          };
        }),
      setBlockedByFieldName: (blockedByFieldName) => set({ blockedByFieldName }),
      setCardSkill: (taskKey, skill) =>
        set((state) => {
          const skillId = skill?.trim() === '' ? undefined : skill;
          if (skillId === undefined) {
            const { [taskKey]: _dropped, ...rest } = state.cardSkillByTask;
            return { cardSkillByTask: rest };
          }
          return { cardSkillByTask: touchCardSkill(state.cardSkillByTask, taskKey, skillId) };
        }),
      setColumnSkill: (projectId, columnName, template) =>
        set((state) => {
          const key = columnSkillKey(columnName);
          const current = state.columnSkillByProject[projectId] ?? {};
          const nextColumns =
            template === undefined
              ? (() => {
                  const { [key]: _dropped, ...rest } = current;
                  return rest;
                })()
              : { ...current, [key]: template };
          return {
            columnSkillByProject: touchProjectView(state.columnSkillByProject, projectId, nextColumns),
          };
        }),
      setAutomateEnabled: (projectId, enabled) =>
        set((state) => ({
          automateEnabledByProject: { ...state.automateEnabledByProject, [projectId]: enabled },
        })),
      setAutomateCap: (projectId, cap) =>
        set((state) => ({
          automateCapByProject: { ...state.automateCapByProject, [projectId]: clampAutomateConcurrency(cap) },
        })),
      openKillSwitch: (flow) =>
        set({
          killSwitchOpen: true,
          killSwitchFlowWorkflowId: flow?.workflowId ?? null,
          killSwitchFlowRunId: flow?.runId ?? null,
        }),
      closeKillSwitch: () => set({ killSwitchOpen: false, killSwitchFlowWorkflowId: null, killSwitchFlowRunId: null }),
      setAgentSkill: (id, skill) =>
        set((state) => ({ agentSkills: { ...state.agentSkills, [id]: skill } })),
      setPrimaryAgent: (id) => set({ primaryAgent: id, primaryAgentProfileId: null }),
      setPrimaryAgentProfile: (profileId) => set({ primaryAgentProfileId: profileId }),
      setPrimaryModel: (agentId, modelId) =>
        set((state) => ({
          primaryModelByAgent: {
            ...state.primaryModelByAgent,
            [agentId]: modelId,
          },
        })),
      setPrimaryAgentAndModel: (agentId, modelId) =>
        set((state) => ({
          primaryAgent: agentId,
          primaryAgentProfileId: null,
          primaryModelByAgent: {
            ...state.primaryModelByAgent,
            ...(modelId !== undefined ? { [agentId]: modelId } : {}),
          },
        })),
      focusAgentInSettings: (agentId) => {
        get().setActiveView('settings');
        get().setSettingsPage('agent');
        set({ pendingAgentFocus: agentId });
      },
      clearPendingAgentFocus: () => set({ pendingAgentFocus: null }),
    }),
    {
      name: 'midnite-studio.ui',
      // Phase 77 Theme C: coalesce the whole-slice write a range-input drag fires per pixel.
      storage: debouncedStorage<PersistedUi>('midnite-studio.ui'),
      version: 44,
      partialize: (state): PersistedUi => ({
        layout: state.layout,
        chatsWidthMode: state.chatsWidthMode,
        mediaTab: state.mediaTab,
        mediaVideoPanelTab: state.mediaVideoPanelTab,
        mediaPaneCollapsed: state.mediaPaneCollapsed,
        mediaExportDir: state.mediaExportDir,
        mediaLastDoc: state.mediaLastDoc,
        mediaLastVideoProject: state.mediaLastVideoProject,
        mediaSpeechOn: state.mediaSpeechOn,
        mapUnits: state.mapUnits,
        collapsedAccordionSections: state.collapsedAccordionSections,
        graphColumns: state.graphColumns,
        graphColumnVisibility: state.graphColumnVisibility,
        navMode: state.navMode,
        collapsedNavSections: state.collapsedNavSections,
        navGroupOrder: state.navGroupOrder,
        collapsedSettingsGroups: state.collapsedSettingsGroups,
        collapsedRepoSections: state.collapsedRepoSections,
        sectionFilters: state.sectionFilters,
        navVisibility: state.navVisibility,
        diffShowOldGutter: state.diffShowOldGutter,
        diffLayout: state.diffLayout,
        graphTheme: state.graphTheme,
        rendererVariant: state.rendererVariant,
        layoutId: state.layoutId,
        knowledgeDetailId: state.knowledgeDetailId,
        selectedRepoId: state.selectedRepoId,
        selectedWorktreePath: state.selectedWorktreePath,
        graphDensity: state.graphDensity,
        graphProvenanceMark: state.graphProvenanceMark,
        graphShowCi: state.graphShowCi,
        settingsPage: state.settingsPage,
        commitFileView: state.commitFileView,
        commitMetaOpen: state.commitMetaOpen,
        changesFileView: state.changesFileView,
        reposOpen: state.reposOpen,
        terminalOpen: state.terminalOpen,
        terminalMaximized: state.terminalMaximized,
        terminalDock: state.terminalDock,
        terminalSidebarSide: state.terminalSidebarSide,
        terminalListOpen: state.terminalListOpen,
        browserOpen: state.browserOpen,
        browserLayout: state.browserLayout,
        linkTarget: state.linkTarget,
        fabPanelOpen: state.fabPanelOpen,
        activityTimelineOpen: state.activityTimelineOpen,
        activityTimelineStyle: state.activityTimelineStyle,
        activityTimelineOrientation: state.activityTimelineOrientation,
        activityTimeframe: state.activityTimeframe,
        activityTimelineGridlines: state.activityTimelineGridlines,
        activityTimelineBarLayout: state.activityTimelineBarLayout,
        activityTimelineAreaLayout: state.activityTimelineAreaLayout,
        fabSessions: state.fabSessions,
        loopModifierDefaults: state.loopModifierDefaults,
        loopChoices: state.loopChoices,
        loopAgents: state.loopAgents,
        loopAgentProfiles: state.loopAgentProfiles,
        loopModels: state.loopModels,
        loopSchedules: state.loopSchedules,
        loopVerifySuite: state.loopVerifySuite,
        loopMaxIterations: state.loopMaxIterations,
        loopStopOn: state.loopStopOn,
        loopEnabled: state.loopEnabled,
        loopModifierSkills: state.loopModifierSkills,
        loopRunOptions: state.loopRunOptions,
        customLoops: state.customLoops,
        autoFetchIntervalMs: state.autoFetchIntervalMs,
        autoFetchEnabled: state.autoFetchEnabled,
        forgeWritesEnabled: state.forgeWritesEnabled,
        activeEnvironmentByRepo: state.activeEnvironmentByRepo,
        projectBoardByRepo: state.projectBoardByRepo,
        audioTabByRepo: state.audioTabByRepo,
        projectsMode: state.projectsMode,
        projectViewByProject: state.projectViewByProject,
        cardSkillByTask: state.cardSkillByTask,
        columnSkillByProject: state.columnSkillByProject,
        automateEnabledByProject: state.automateEnabledByProject,
        automateCapByProject: state.automateCapByProject,
        blockedByFieldName: state.blockedByFieldName,
        agentSkills: state.agentSkills,
        primaryAgent: state.primaryAgent,
        primaryModelByAgent: state.primaryModelByAgent,
        primaryAgentProfileId: state.primaryAgentProfileId,
        agentModes: state.agentModes,
        agentApiKeys: state.agentApiKeys,
        agentBackends: state.agentBackends,
        headlessAiOllamaModel: state.headlessAiOllamaModel,
        forgeAccounts: state.forgeAccounts,
        forgeActiveAccountId: state.forgeActiveAccountId,
        forgeScopeReposToActiveAccount: state.forgeScopeReposToActiveAccount,
        forgeSwitcherPlacement: state.forgeSwitcherPlacement,
        forgeSyncGhAuthSwitch: state.forgeSyncGhAuthSwitch,
        confineNewSessions: state.confineNewSessions,
        readAgentHistory: state.readAgentHistory,
        egressAllAutomaticOff: state.egressAllAutomaticOff,
        egressSwitches: state.egressSwitches,
        historyRetentionDays: state.historyRetentionDays,
        skillExecutionMode: state.skillExecutionMode,
        repoGroups: state.repoGroups,
        repoGroupMembership: state.repoGroupMembership,
        collapsedRepoGroups: state.collapsedRepoGroups,
        collapsedWorkspaces: state.collapsedWorkspaces,
        workspaceOrder: state.workspaceOrder,
        activeWorkspaceId: state.activeWorkspaceId,
        favouriteRepoIds: state.favouriteRepoIds,
        updatesAutoCheck: state.updatesAutoCheck,
        updateChannel: state.updateChannel,
        /* Persisted because the setup overlay covers the whole window: a gate
         * that is never written down re-raises it over the app on every launch,
         * and the only way past it is to dismiss it again. */
        setupState: state.setupState,
        councilConfigCollapsed: state.councilConfigCollapsed,
        workflowPaletteCollapsed: state.workflowPaletteCollapsed,
        workflowInspectorCollapsed: state.workflowInspectorCollapsed,
        workflowRunPanelCollapsed: state.workflowRunPanelCollapsed,
        inactivityTimeoutS: state.inactivityTimeoutS,
        cycleDurationS: state.cycleDurationS,
        workflowDefaultTimeoutS: state.workflowDefaultTimeoutS,
        workflowRunHistoryCap: state.workflowRunHistoryCap,
        apiClientRequestTimeoutS: state.apiClientRequestTimeoutS,
        terminalFontFamily: state.terminalFontFamily,
        terminalFontSize: state.terminalFontSize,
        terminalLineHeight: state.terminalLineHeight,
        terminalKeepRecentSessions: state.terminalKeepRecentSessions,
        terminalDisposeAfterMs: state.terminalDisposeAfterMs,
        browserDiscardMs: state.browserDiscardMs,
        browserSpellcheck: state.browserSpellcheck,
        browserClipboardWatch: state.browserClipboardWatch,
        browserVisitedOrigins: state.browserVisitedOrigins,
        browserAllowSiteProceed: state.browserAllowSiteProceed,
        browserReputationFeeds: state.browserReputationFeeds,
        browserDownloads: state.browserDownloads,
        browserPrivacy: state.browserPrivacy,
        editorFontFamily: state.editorFontFamily,
        editorFontSize: state.editorFontSize,
        editorMinimap: state.editorMinimap,
        editorTabSize: state.editorTabSize,
        editorWordWrap: state.editorWordWrap,
        requirePasscode: state.requirePasscode,
        passcode: state.passcode,
        passcodeOnlyWhenLocked: state.passcodeOnlyWhenLocked,
        allowForceWithLease: state.allowForceWithLease,
        locateByIpEnabled: state.locateByIpEnabled,
        launchAndRunEnabled: state.launchAndRunEnabled,
        companionEnabled: state.companionEnabled,
        companionHandsFree: state.companionHandsFree,
        companionHonorifics: state.companionHonorifics,
        companionNames: state.companionNames,
        companionPersonality: state.companionPersonality,
        companionAboutUser: state.companionAboutUser,
        companionVoices: state.companionVoices,
        companionSpeakAloud: state.companionSpeakAloud,
        companionMusicOffer: state.companionMusicOffer,
        companionVolume: state.companionVolume,
        companionMicMode: state.companionMicMode,
        companionSttEngine: state.companionSttEngine,
        companionSttProvider: state.companionSttProvider,
        companionProfiles: state.companionProfiles,
        companionActiveProfile: state.companionActiveProfile,
        voiceConversation: state.voiceConversation,
        voiceConversationTrigger: state.voiceConversationTrigger,
        aiThinkingStyle: state.aiThinkingStyle,
        optimizerEnabled: state.optimizerEnabled,
        allowSystemCacheClean: state.allowSystemCacheClean,
        systemCacheConsentGiven: state.systemCacheConsentGiven,
        allowTrashEmpty: state.allowTrashEmpty,
        trashEmptyConsentGiven: state.trashEmptyConsentGiven,
        disabledEcosystems: state.disabledEcosystems,
        enabledWebApps: state.enabledWebApps,
        webAppDiscardIdle: state.webAppDiscardIdle,
        terminalDetached: state.terminalDetached,
        reposDetached: state.reposDetached,
        fabDetached: state.fabDetached,
        browserDetached: state.browserDetached,
      }),

      /**
       * v1 → v2: drop the pre-Phase-14 `author` column width.
       * v2 → v3: supply `{}` for `collapsedRepoSections`.
       * v3 → v4: supply empty defaults for `repoGroups`.
       * v4 → v5: seed `updatesAutoCheck`, `updateChannel`, and set `onboardedAt` for existing installs.
       * v5 → v6: rename the `sparkline` timeline style to `area`, which now draws churn.
       * v6 → v7: seed `projectViewByProject` for existing installs.
       * v7 → v8: seed all four `*Detached` flags `false` — a persisted blob
       * from before Phase 55 has no popout to be detached from.
       * v8 → v9: seed the five `editor*` preferences (Phase 64 Theme C) —
       * a persisted blob from before this phase has none of them.
       * v9 → v10: seed `linkTarget` (Phase 71 Theme A). Explicitly `'in-app'`
       * rather than left absent: `PersistedUi` is what rehydrate merges over
       * the initial state, and a migration that produces a shape the type says
       * it produces is the only version of this that cannot drift.
       * v10 → v11: seed `activeEnvironmentByRepo` (Phase 70 Theme A) — a
       * persisted blob from before this phase has no environment selection to
       * remember.
       * v12 → v13: seed `companionVolume` and `companionMicMode` (Phase 79
       * Themes F and G) — a blob from before the voice half has neither.
       * v13 → v14: seed `companionSpeakAloud` `true` (the Phase 79 follow-up).
       * `true` rather than absent for the reason v9 → v10 gives, and `true`
       * rather than `false` because a blob from before this key was written by
       * someone who had already agreed to be spoken to — see the field's own
       * docblock.
       * v14 → v15: seed `companionNames = ['Companion']` (Phase 80 Theme D).
       * There is no old scalar to carry forward — the companion's name was
       * never a setting before this version, only a hardcoded label — so
       * every pre-v15 install gets the same default a fresh install does.
       * v11 → v12: seed the five `companion*` preferences (Phase 79 Theme A).
       * Written explicitly rather than left absent for the reason v9 → v10
       * gives: `PersistedUi` is what rehydrate merges over the initial state,
       * so a migration that produces the shape its type claims is the only
       * version of this that cannot drift.
       * v15 → v16 (Ad Hoc): `companionHonorific` (a string) becomes
       * `companionHonorifics` (a list) — the old value survives as its sole
       * element, or an empty list when it was already `''`. `companionVoice`
       * becomes `companionVoices.system`; `companionVoices.local` starts
       * unset (`null`), same as a fresh install, since there was no local
       * voice selection before this version to carry forward.
       * v16 → v17 (Ad Hoc): seed `companionPersonality` and
       * `companionAboutUser` `''` — a plain seed, not a migration off some
       * prior shape: neither field existed in any earlier version, so a
       * fresh install and a pre-v17 blob land on the identical default.
       * v17 → v18: seed `enabledWebApps = []` (Phase 83 Theme A). No prior
       * shape to carry forward — the apps rail did not exist before this
       * version — and `[]` is also the fresh-install default, per the
       * interface docblock's "opt in, not opt out" reasoning.
       * v19 → v20: seed `cardSkillByTask = {}` (Phase 92 Theme C). No prior
       * shape to carry forward — a card's Play button had no per-card skill
       * before this version — so a pre-v20 blob and a fresh install land on
       * the identical empty map.
       * v21 → v22: seed `forgeAccounts = []` and `forgeActiveAccountId =
       * null` (Phase 90 Theme B) — the account registry did not exist before
       * this version. The one-time `agentApiKeys['github']` → vault
       * migration is a separate, IPC-connected step run at startup, not
       * here — `migrate` is synchronous and cannot await main's response.
       * v22 → v23: seed `forgeScopeReposToActiveAccount = true` and
       * `forgeSyncGhAuthSwitch = true` (Phase 90 Theme C) — both default on,
       * matching a fresh install, since neither setting existed before this
       * version for a pre-v23 blob to have turned off.
       * v23 → v24: rewrite `agentSkills` prompts naming the renamed midnite
       * skills (`midnite-exec` → `midnite-create` and siblings) — see
       * `store/migrate-skill-renames.ts`.
       * v24 → v25: seed `columnSkillByProject = {}` (Phase 95 Theme G) —
       * drag-to-skill's per-project override map did not exist before this
       * version, so a pre-v25 blob and a fresh install land on the identical
       * empty map and every board reads `DEFAULT_COLUMN_SKILLS` unmodified.
       * v25 → v26: seed `automateEnabledByProject = {}` and
       * `automateCapByProject = {}` (Phase 95 Theme H) — Auto-mate did not
       * exist before this version, so a pre-v26 blob and a fresh install
       * land on the identical empty maps and every board reads the default
       * (off, cap 1) unmodified.
       * v26 → v27: seed `companionSttEngine = 'server'` (Ad Hoc: companion
       * input + voice improvements) — the Web Speech opt-in did not exist
       * before this version, and `'server'` is also the fresh-install
       * default, so a pre-v27 blob and a fresh install land on the same
       * engine.
       * v27 → v28: fold `onboardedAt`, `showOnboarding` and
       * `onboardingSkippedStepIds` into `setupState` (Phase 98 Theme A) —
       * see `migrateSetupState`. Either old latch closed counts as done, so an
       * existing install never sees the new overlay unasked. The three old
       * keys are deleted, not left to rot beside their replacement.
       * v31 → v32: seed `companionSttProvider = null`, `companionProfiles = []`
       * and `companionActiveProfile = null` (Phase 109 Theme B) — the phase's
       * one persist bump, carrying Theme G's two profile keys as well so that
       * theme lands without a second migration. `null` provider is today's
       * automatic resolution, so a migrated install transcribes exactly as it
       * did. `??=` for the reason v27 → v28's `setupState` gives: a test
       * profile seeded straight into the persist key may already hold them.
       * v32 → v33: seed `primaryModelByAgent = {}` and preserve `primaryAgent`
       * (Phase 111 Theme A) — global agent and model state contract.
       * v33 → v34: rename the Phase 83 apps-rail fields and the `apps` Settings
       * page to `web-apps` (Phase 113 Theme A) — see `migrate-web-apps.ts`.
       * v34 → v35: the tab-bar "Loop" switch (`loopEnabled`) became the one
       * control for `/loop`, absent = on, replacing `loopRunOptions[id].repeat`.
       * An explicit `repeat` wins; otherwise any stored `loopEnabled` (cosmetic
       * until now, so a stale `false` meant nothing) is dropped to resolve on.
       * Versioned, not merge-time, so a switch the user flips off afterwards is
       * never re-dropped on the next rehydrate.
       * v35 → v36: seed `customLoops = []` — the FAB panel's user-authored
       * loops (Ad Hoc); see `migrate-custom-loops.ts`.
       * v36 → v37: seed `chatsWidthMode = 'default'` — the Chats thread's width
       * toggle. `??=` so a test profile seeded straight into the persist key
       * keeps the mode it chose.
       * v37 → v38: rewrite persisted `/pr-review` and `/pr-feedback` (agent skills,
       * loop modifier skills, custom loops, card and column skills) to the
       * `/midnite-pr-*` skills — see `store/migrate-skill-renames.ts`.
       * v38 → v39: the same fields, `/midnite-create(-adhoc)` → `/midnite-build(-adhoc)` and
       * `/midnite-ideate` → `/midnite-plan`.
       */
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Record<string, unknown> & {
          enabledWebApps?: WebAppId[];
          graphColumns?: Record<string, number>;
          collapsedRepoSections?: Record<string, string[]> | string[];
          repoGroups?: unknown[];
          repoGroupMembership?: Record<string, string>;
          collapsedRepoGroups?: string[];
          updatesAutoCheck?: boolean;
          updateChannel?: 'stable' | 'beta';
          onboardedAt?: string | null;
          showOnboarding?: boolean;
          onboardingSkippedStepIds?: string[];
          setupState?: SetupState;
          activityTimelineStyle?: string;
          projectViewByProject?: Record<string, ProjectViewState>;
          terminalDetached?: boolean;
          reposDetached?: boolean;
          fabDetached?: boolean;
          browserDetached?: boolean;
          editorFontFamily?: string;
          editorFontSize?: number;
          editorMinimap?: boolean;
          editorTabSize?: number;
          editorWordWrap?: boolean;
          linkTarget?: LinkTarget;
          activeEnvironmentByRepo?: Record<string, string | null>;
          companionEnabled?: boolean;
          companionHandsFree?: boolean;
          /** Pre-v16 shape, read only to migrate forward into `companionHonorifics`. */
          companionHonorific?: string;
          companionHonorifics?: string[];
          companionNames?: string[];
          companionPersonality?: string;
          companionAboutUser?: string;
          /** Pre-v16 shape, read only to migrate forward into `companionVoices.system`. */
          companionVoice?: string | null;
          companionVoices?: CompanionVoiceSelection;
          companionSpeakAloud?: boolean;
          companionMusicOffer?: boolean;
          companionVolume?: number;
          companionMicMode?: CompanionMicMode;
          companionSttEngine?: CompanionSttEngine;
          companionSttProvider?: SttProviderId | null;
          companionProfiles?: CompanionProfile[];
          companionActiveProfile?: string | null;
          cardSkillByTask?: Record<string, string>;
          columnSkillByProject?: Record<string, Record<string, string>>;
          automateEnabledByProject?: Record<string, boolean>;
          automateCapByProject?: Record<string, number>;
          forgeAccounts?: ForgeAccount[];
          forgeActiveAccountId?: string | null;
          forgeScopeReposToActiveAccount?: boolean;
          forgeSyncGhAuthSwitch?: boolean;
          primaryModelByAgent?: Record<string, string | null>;
        };
        if (version < 2 && state.graphColumns) {
          const { author: _retired, ...rest } = state.graphColumns;
          state.graphColumns = rest;
        }
        if (version < 3) {
          state.collapsedRepoSections = [...DEFAULT_COLLAPSED_REPO_SECTIONS];
        }
        if (version < 4) {
          state.repoGroups = [];
          state.repoGroupMembership = {};
          state.collapsedRepoGroups = [];
        }
        if (version < 5) {
          state.updatesAutoCheck = true;
          state.updateChannel = 'stable';
          state.onboardedAt = new Date().toISOString();
        }
        if (version < 6 && state.activityTimelineStyle === 'sparkline') {
          // The style kept its slot and gained a second series; only the id
          // changed, so an existing reader stays on the drawing they picked.
          state.activityTimelineStyle = 'area';
        }
        if (version < 7) {
          state.projectViewByProject = {};
        }
        if (version < 8) {
          state.terminalDetached = false;
          state.reposDetached = false;
          state.fabDetached = false;
          state.browserDetached = false;
        }
        if (version < 9) {
          state.editorFontFamily = '';
          state.editorFontSize = DEFAULT_EDITOR_FONT_SIZE;
          state.editorMinimap = false;
          state.editorTabSize = DEFAULT_EDITOR_TAB_SIZE;
          state.editorWordWrap = false;
        }
        if (version < 10) {
          state.linkTarget = 'in-app';
        }
        if (version < 11) {
          state.activeEnvironmentByRepo = {};
        }
        if (version < 15) {
          state.companionNames = ['Companion'];
        }
        if (version < 14) {
          state.companionSpeakAloud = true;
        }
        if (version < 13) {
          state.companionVolume = DEFAULT_COMPANION_VOLUME;
          state.companionMicMode = 'push';
        }
        if (version < 12) {
          state.companionEnabled = false;
          state.companionHandsFree = false;
          state.companionHonorific = '';
          state.companionVoice = null;
          state.companionMusicOffer = true;
        }
        // Runs last, textually after every branch above that can populate
        // (or seed) the pre-v16 `companionHonorific`/`companionVoice`
        // scalars, so a blob from any earlier version has one to read here
        // rather than `undefined`.
        if (version < 16) {
          const honorific = state.companionHonorific ?? '';
          state.companionHonorifics = honorific.trim() === '' ? [] : [honorific];
          state.companionVoices = { system: state.companionVoice ?? null, local: null };
        }
        if (version < 17) {
          state.companionPersonality = '';
          state.companionAboutUser = '';
        }
        if (version < 18) {
          state.enabledWebApps = [];
        }
        if (version < 19) {
          state.agentModes = {};
          state.agentApiKeys = {};
        }
        if (version < 20) {
          state.cardSkillByTask = {};
        }
        if (version < 21) {
          state.navVisibility = {};
        }
        if (version < 22) {
          // The mirror is new; the migration that populates it from a real
          // account (Phase 90 Theme B's `agentApiKeys['github']` absorption)
          // runs at IPC-connected startup, not here — see
          // `store/migrate-forge-github-key.ts`.
          state.forgeAccounts = [];
          state.forgeActiveAccountId = null;
        }
        if (version < 23) {
          state.forgeScopeReposToActiveAccount = true;
          state.forgeSyncGhAuthSwitch = true;
        }
        if (version < 24) {
          state.agentSkills = renameLegacySkillsIn(state.agentSkills);
        }
        if (version < 25) {
          state.columnSkillByProject = {};
        }
        if (version < 26) {
          state.automateEnabledByProject = {};
          state.automateCapByProject = {};
        }
        if (version < 27) {
          state.companionSttEngine = 'server';
        }
        if (version < 28) {
          // An existing `setupState` wins: no real pre-v28 blob has one, but a
          // test profile seeded straight into the persist key does.
          state.setupState ??= migrateSetupState(state, new Date().toISOString());
          delete state.onboardedAt;
          delete state.showOnboarding;
          delete state.onboardingSkippedStepIds;
        }
        if (version < 29) migrateVideoToMedia(state);
        if (version < 30) migrateChangesToGraph(state);
        if (version < 31) migrateIssuesAndProjectsToTasks(state);
        if (version < 32) {
          state.companionSttProvider ??= null;
          state.companionProfiles ??= [];
          state.companionActiveProfile ??= null;
        }
        if (version < 33) {
          state.primaryModelByAgent ??= {};
        }
        // Runs after every arm that can seed a legacy name (v<18 seeds the
        // apps list), so one rename covers a blob from any earlier version.
        if (version < 34) migrateAppsToWebApps(state);
        if (version < 35) migrateLoopSwitch(state);
        if (version < 36) migrateCustomLoops(state);
        if (version < 37) state.chatsWidthMode ??= DEFAULT_CHAT_WIDTH_MODE;
        if (version < 38) migratePrSkills(state);
        if (version < 39) migrateBuildPlanSkills(state);
        if (version < 40) migrateSwarmFleetSkills(state);
        if (version < 41 || !Array.isArray(state.collapsedRepoSections)) {
          state.collapsedRepoSections = [...DEFAULT_COLLAPSED_REPO_SECTIONS];
        }
        // v41 → v42 (Phase 154 Theme H): the companion starts on its built-in agent.
        // A value that is not a profile id would fail every ask's schema, so it is dropped rather than kept.
        if (version < 42 || typeof state.primaryAgentProfileId !== 'string' || !AGENT_PROFILE_ID_PATTERN.test(state.primaryAgentProfileId)) {
          state.primaryAgentProfileId = null;
        }
        // v42 → v43 (#1699): loops can run as a custom agent. Only well-formed ids survive a hand-edited blob.
        state.loopAgentProfiles = Object.fromEntries(
          Object.entries(
            state.loopAgentProfiles && typeof state.loopAgentProfiles === 'object' ? (state.loopAgentProfiles as Record<string, unknown>) : {},
          ).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && AGENT_PROFILE_ID_PATTERN.test(entry[1])),
        );
        // v43 → v44: the rail regrouped by app category, with a draggable group order. Earlier blobs had none,
        // so they start on the default order; `collapsedNavSections` keys (workspace, git, agents, gamedev) carry over.
        state.navGroupOrder = sanitizeNavGroupOrder(state.navGroupOrder);
        return state as PersistedUi;
      },
      /**
       * Merge field-by-field over the defaults.
       *
       * zustand's default merge is a shallow spread, so a persisted `layout`
       * written before a new pane existed would replace the whole object and
       * leave that pane's size `undefined` — which reaches the DOM as
       * `width: undefined` and collapses the panel to zero. Re-spreading each
       * nested object means an older payload gains new keys instead.
       */
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<UiState>;
        // A session that was on the Media page showing a tab that has since moved to the GameDev rail group
        // reopens on its new view; the stored `mediaTab` stays, because it is the Assets view's active tab too.
        const moved = current.activeView === 'media' ? gameDevTargetForMediaTab(saved.mediaTab) : null;
        return {
          ...current,
          ...saved,
          ...(moved ? { activeView: moved.view } : {}),
          ...(moved?.view === 'game-engine' ? { gameEngineTab: moved.tab } : {}),
          layout: { ...current.layout, ...saved.layout },
          voiceConversationTrigger: (VOICE_CONVERSATION_TRIGGERS as readonly string[]).includes(
            saved.voiceConversationTrigger ?? '',
          )
            ? (saved.voiceConversationTrigger as VoiceConversationTrigger)
            : current.voiceConversationTrigger,
          chatsWidthMode: (CHAT_WIDTH_MODES as readonly string[]).includes(saved.chatsWidthMode ?? '')
            ? (saved.chatsWidthMode as ChatWidthMode)
            : current.chatsWidthMode,
          mediaTab: (MEDIA_TABS as readonly string[]).includes(saved.mediaTab ?? '')
            ? (saved.mediaTab as MediaTab)
            : current.mediaTab,
          mediaVideoPanelTab: (VIDEO_PANEL_TABS as readonly string[]).includes(saved.mediaVideoPanelTab ?? '')
            ? (saved.mediaVideoPanelTab as VideoPanelTab)
            : current.mediaVideoPanelTab,
          mediaPaneCollapsed: { ...current.mediaPaneCollapsed, ...saved.mediaPaneCollapsed },
          setupState: { ...current.setupState, ...saved.setupState },
          graphColumns: { ...current.graphColumns, ...saved.graphColumns },
          graphColumnVisibility: normalizeColumnVisibility(saved.graphColumnVisibility),
          sectionFilters: { ...current.sectionFilters, ...saved.sectionFilters },
          navVisibility: parseNavVisibility(saved.navVisibility ?? current.navVisibility),
          navGroupOrder: sanitizeNavGroupOrder(saved.navGroupOrder ?? current.navGroupOrder),
          /*
            Re-spread for the reason the comment above gives, and one more: a
            blob written before a later menu entry existed would otherwise
            replace the whole record and leave that entry's skill `undefined`,
            which reaches the terminal as the string "undefined".
          */
          agentSkills: { ...current.agentSkills, ...saved.agentSkills },
          primaryModelByAgent: { ...current.primaryModelByAgent, ...(saved.primaryModelByAgent ?? {}) },
          agentModes: { ...current.agentModes, ...(saved.agentModes ?? {}) },
          agentApiKeys: { ...current.agentApiKeys, ...(saved.agentApiKeys ?? {}) },
          agentBackends: { ...current.agentBackends, ...(saved.agentBackends ?? {}) },
          fabSessions: { ...current.fabSessions, ...saved.fabSessions },
          loopModifierDefaults: {
            ...current.loopModifierDefaults,
            ...saved.loopModifierDefaults,
          },
          loopChoices: { ...current.loopChoices, ...saved.loopChoices },
          loopAgents: { ...current.loopAgents, ...saved.loopAgents },
          loopModels: { ...current.loopModels, ...saved.loopModels },
          loopSchedules: { ...current.loopSchedules, ...saved.loopSchedules },
          loopVerifySuite: { ...current.loopVerifySuite, ...(saved.loopVerifySuite ?? {}) },
          loopMaxIterations: { ...current.loopMaxIterations, ...(saved.loopMaxIterations ?? {}) },
          loopStopOn: { ...current.loopStopOn, ...(saved.loopStopOn ?? {}) },
          loopEnabled: { ...current.loopEnabled, ...saved.loopEnabled },
          loopModifierSkills: { ...current.loopModifierSkills, ...(saved.loopModifierSkills ?? {}) },
          loopRunOptions: { ...current.loopRunOptions, ...(saved.loopRunOptions ?? {}) },
          ...mergeCustomLoops(saved, current),
          repoGroupMembership: { ...current.repoGroupMembership, ...saved.repoGroupMembership },
          activeEnvironmentByRepo: {
            ...current.activeEnvironmentByRepo,
            ...saved.activeEnvironmentByRepo,
          },
          projectBoardByRepo: { ...current.projectBoardByRepo, ...saved.projectBoardByRepo },
          audioTabByRepo: { ...current.audioTabByRepo, ...saved.audioTabByRepo },
          projectsMode: { ...current.projectsMode, ...saved.projectsMode },
          projectViewByProject: { ...current.projectViewByProject, ...saved.projectViewByProject },
          cardSkillByTask: { ...current.cardSkillByTask, ...saved.cardSkillByTask },
          columnSkillByProject: { ...current.columnSkillByProject, ...saved.columnSkillByProject },
          automateEnabledByProject: { ...current.automateEnabledByProject, ...saved.automateEnabledByProject },
          automateCapByProject: { ...current.automateCapByProject, ...saved.automateCapByProject },
        };
      },
    },
  ),
);

/**
 * Keeps the reload-surviving copy of `activeView` in step with every place
 * that changes it (`setActiveView`, `goBack`, `goForward`) without editing
 * each one individually — see `readSessionActiveView` above.
 */
useUiStore.subscribe((state, prevState) => {
  if (state.activeView !== prevState.activeView) writeSessionActiveView(state.activeView);
});

/**
 * A persisted `navGroupOrder` as a clean list of distinct strings. Deliberately not narrowed to known group ids:
 * that is `normalizeRailGroupOrder`'s job at read time, which keeps the store free of the rail's item lists.
 */
export function sanitizeNavGroupOrder(order: unknown): string[] {
  if (!Array.isArray(order)) return [];
  return [...new Set(order.filter((key): key is string => typeof key === 'string'))];
}

/**
 * Route path for a view — AppFrame is router-agnostic and compares strings.
 *
 * `landing` is the one special case: it is the app's root, so it answers `/`
 * rather than `/landing`. `viewForPath` is derived from this function, so the
 * exception needs stating exactly once.
 */
export const pathForView = (view: ViewId): string => (view === 'landing' ? '/' : `/${view}`);

/**
 * The inverse of `pathForView`, over `VIEW_IDS` rather than a chain of
 * comparisons.
 *
 * The chain this replaced had to grow a branch per view and silently answered
 * `graph` for any it had not been taught — which for three new views would mean
 * three rail links that all looked like the graph. Deriving it from the union's
 * own list means a view cannot be added to `ViewId` and forgotten here.
 */
export const viewForPath = (path: string): ViewId =>
  path === '/video'
    ? 'media'
    : path === '/projects' || path === '/issues'
      ? 'tasks'
      : (VIEW_IDS.find((view) => pathForView(view) === path) ?? 'graph');

/** The two side panes `MediaLayout` can collapse. */
export type MediaPane = 'explorer' | 'detail';

const MEDIA_LAYOUT_KEYS = {
  doc: { explorer: 'mediaDocExplorerWidth', detail: 'mediaDocDetailWidth' },
  image: { explorer: 'mediaImageExplorerWidth', detail: 'mediaImageDetailWidth' },
  video: { explorer: 'mediaVideoExplorerWidth', detail: 'mediaVideoDetailWidth' },
  audio: { explorer: 'mediaAudioExplorerWidth', detail: 'mediaAudioDetailWidth' },
  sfx: { explorer: 'mediaSfxExplorerWidth', detail: 'mediaSfxDetailWidth' },
  model: { explorer: 'mediaModelExplorerWidth', detail: 'mediaModelDetailWidth' },
  terrain: { explorer: 'mediaTerrainExplorerWidth', detail: 'mediaTerrainDetailWidth' },
  sprite: { explorer: 'mediaSpriteExplorerWidth', detail: 'mediaSpriteDetailWidth' },
  animation: { explorer: 'mediaAnimationExplorerWidth', detail: 'mediaAnimationDetailWidth' },
  game: { explorer: 'mediaGameExplorerWidth', detail: 'mediaGameDetailWidth' },
  map: { explorer: 'mediaMapExplorerWidth', detail: 'mediaMapDetailWidth' },
  library: { explorer: 'mediaLibraryExplorerWidth', detail: 'mediaLibraryDetailWidth' },
} as const satisfies Record<MediaTab, Record<MediaPane, keyof LayoutSizes>>;

/** The `LayoutSizes` keys holding one Media tab's explorer/detail widths. */
export const mediaLayoutKeys = (tab: MediaTab): (typeof MEDIA_LAYOUT_KEYS)[MediaTab] => MEDIA_LAYOUT_KEYS[tab];

/**
 * v28 → v29 (Phase 99 Theme A): the `video` view became Media's Video tab.
 * Rewrites every persisted `video` view id to `media`, opens an existing
 * profile's Media on its Video tab, moves Phase 44's two pane widths onto
 * the Video tab's, and sends Settings ▸ Video to Settings ▸ Media. Mutates
 * and returns the raw blob; exported for its test.
 */
export function migrateVideoToMedia(state: Record<string, unknown>): Record<string, unknown> {
  const layout = state.layout as Record<string, unknown> | undefined;
  if (layout) {
    if (typeof layout.videoProjectListWidth === 'number') layout.mediaVideoExplorerWidth = layout.videoProjectListWidth;
    if (typeof layout.videoDetailWidth === 'number') layout.mediaVideoDetailWidth = layout.videoDetailWidth;
    delete layout.videoProjectListWidth;
    delete layout.videoDetailWidth;
  }
  for (const key of ['navVisibility', 'sectionFilters'] as const) {
    const record = state[key] as Record<string, unknown> | undefined;
    if (record && typeof record === 'object' && 'video' in record) {
      record.media = record.video;
      delete record.video;
    }
  }
  if (state.settingsPage === 'video') state.settingsPage = 'media';
  if (state.activeView === 'video') state.activeView = 'media';
  // A pre-Media profile's only media surface was Video Studio, and Video is
  // the one tab that works without a repo — open Media there, not on Docs.
  state.mediaTab ??= 'video';
  return state;
}

/**
 * v29 → v30: the standalone Changes view is gone — its contents live in the
 * git graph's working-copy panel. Drops every persisted `changes` view key
 * (hiding Changes in Settings ▸ Sidebar has nothing left to hide, and its
 * repo-section filter nothing left to filter) and the pane width only that
 * view used. A stray `activeView: 'changes'` goes to the graph. Mutates and
 * returns the raw blob; exported for its test.
 */
export function migrateChangesToGraph(state: Record<string, unknown>): Record<string, unknown> {
  const layout = state.layout as Record<string, unknown> | undefined;
  if (layout && typeof layout === 'object') delete layout.changesListWidth;
  for (const key of ['navVisibility', 'sectionFilters'] as const) {
    const record = state[key] as Record<string, unknown> | undefined;
    if (record && typeof record === 'object') delete record.changes;
  }
  if (state.activeView === 'changes') state.activeView = 'graph';
  return state;
}

/**
 * v30 → v31: Projects was renamed Tasks, and the Issues view folded into it
 * (Tasks' built-in Repo issues source). Moves every persisted `projects` view
 * key to `tasks` — a hidden Projects stays a hidden Tasks — and drops the
 * `issues` view keys and the one pane width only the Issues view used. A
 * stray `activeView` of either goes to `tasks`. `settingsPage: 'projects'`
 * is untouched: that page id kept its name (only its label reads "Tasks").
 * Mutates and returns the raw blob; exported for its test.
 */
export function migrateIssuesAndProjectsToTasks(state: Record<string, unknown>): Record<string, unknown> {
  const layout = state.layout as Record<string, unknown> | undefined;
  if (layout && typeof layout === 'object') delete layout.issuesListWidth;
  for (const key of ['navVisibility', 'sectionFilters'] as const) {
    const record = state[key] as Record<string, unknown> | undefined;
    if (!record || typeof record !== 'object') continue;
    if ('projects' in record) {
      record.tasks ??= record.projects;
      delete record.projects;
    }
    delete record.issues;
  }
  if (state.activeView === 'projects' || state.activeView === 'issues') state.activeView = 'tasks';
  return state;
}

/**
 * Whether the Loops panel is showing DOCKED in this window — open, and not
 * detached into its own. A detached panel lives in a separate window and is
 * not on screen here, so it does not count as "open" for a caller that means
 * "is this panel occupying its slot in the current window right now".
 *
 * Hoisted here once a third call site (`fab.toggle`'s handler,
 * `use-command-handlers.ts`) needed the exact same two-flag check `app.tsx`
 * and `assistant-menu.tsx` already computed inline and identically — a third
 * copy is what made the duplication worth naming once. Takes a slice rather
 * than the full `UiState` so a caller that only subscribes to these two
 * fields (rather than the whole store) can still call it.
 */
export const isFabPanelDocked = (state: Pick<UiState, 'fabPanelOpen' | 'fabDetached'>): boolean =>
  state.fabPanelOpen && !state.fabDetached;

/**
 * The Companion's own version of `isFabPanelDocked`, with its master switch
 * folded in: a disabled companion is not on screen either, whatever
 * `companionPanelOpen` says (`app.tsx`'s `companionDocked` comment explains
 * why).
 */
export const isCompanionPanelDocked = (
  state: Pick<UiState, 'companionPanelOpen' | 'companionEnabled' | 'companionDetached'>,
): boolean => state.companionPanelOpen && state.companionEnabled && !state.companionDetached;
