import type { PersistedUi } from './ui-store';

/**
 * The complete, annotated partition of every key `useUiStore` persists (Phase
 * 63 Theme C).
 *
 * A settings page fixes an orphaned preference once; nothing stops the next
 * one. So every key in `PersistedUi` is classified here as exactly one of:
 *
 * - `PREFERENCE_KEYS` — a user choice. Must be reachable from Settings (a
 *   control in some file under `features/settings/`), or listed in
 *   `KNOWN_ORPHANS` with a matching entry in `.midnite/tasks/outstanding.md`
 *   while it waits for one.
 * - `SESSION_STATE_KEYS` — position, selection, disclosure state, derived or
 *   runtime-corrected data. Must *not* be offered as a setting; a trailing
 *   comment on each entry gives the one-clause reason.
 *
 * The type assertion below makes the partition exhaustive: a key added to
 * `PersistedUi` and to neither array here is a typecheck failure at the
 * point of adding it, not a silently orphaned 78th (or Nth) key.
 * `persisted-keys.test.ts` adds the runtime half — every `PREFERENCE_KEYS`
 * entry outside `KNOWN_ORPHANS` must actually be named under
 * `features/settings/` — and, since Phase 114 Theme A, must be described by
 * the settings registry (`shared/src/settings/`): a spec, a page-only row or a
 * named exemption.
 */
export const PREFERENCE_KEYS = [
  'mediaExportDir', // media-page.tsx
  'mapUnits', // media-page.tsx (Phase 108 Theme G)
  // Already registered — each has a control in an existing settings page.
  'activityTimeframe', // activity-timeline-settings.tsx
  'activityTimelineAreaLayout', // activity-timeline-settings.tsx
  'activityTimelineBarLayout', // activity-timeline-settings.tsx
  'activityTimelineGridlines', // activity-timeline-settings.tsx
  'activityTimelineOrientation', // activity-timeline-settings.tsx
  'activityTimelineStyle', // activity-timeline-settings.tsx
  'agentSkills', // agent-page.tsx
  'agentModes', // agent-page.tsx
  'agentBackends', // agent-page.tsx (Phase 96 Theme H)
  'headlessAiOllamaModel', // agent-page.tsx (Phase 96 Theme I)
  'skillExecutionMode', // agent-page.tsx
  'allowForceWithLease', // git-safety-page.tsx
  'locateByIpEnabled', // privacy-page.tsx (Phase 76 Theme D)
  'allowSystemCacheClean', // optimizer-settings-page.tsx
  'allowTrashEmpty', // trash-safety-page.tsx
  'apiClientRequestTimeoutS', // api-client-page.tsx
  'autoFetchEnabled', // sidebar-page.tsx
  'autoFetchIntervalMs', // sidebar-page.tsx
  'automateCapByProject', // projects-page.tsx — Auto-mate's concurrency cap (Phase 95 Theme H)
  'automateEnabledByProject', // projects-page.tsx — Auto-mate's on/off switch, read there and set from the board toggle (Phase 95 Theme H)
  'blockedByFieldName', // projects-page.tsx
  'browserDiscardMs', // browser-page.tsx
  'browserDownloads', // browser-page.tsx — opt-in downloads + quarantine folder (Phase 117 Theme D)
  'browserPrivacy', // browser-page.tsx — tracker/cookie/referrer/UA switches (Phase 117 Theme E)
  'browserSpellcheck', // browser-page.tsx — Chromium spellcheck toggle (Phase 117 Theme B)
  'browserClipboardWatch', // browser-page.tsx — the ClickFix clipboard watch (Phase 117 Theme G)
  'browserVisitedOrigins', // browser-page.tsx — visited origins kept for Guard's sites check (Phase 122 Theme E)
  'browserAllowSiteProceed', // browser-page.tsx — proceed past a site warning (Phase 117 Theme C)
  'browserReputationFeeds', // privacy-page.tsx — URLhaus / OpenPhish switches (Phase 117 Theme C)
  'columnSkillByProject', // projects-page.tsx — drag-to-skill's column → skill map (Phase 95 Theme G)
  'cycleDurationS', // screen-lock-page.tsx
  'disabledEcosystems', // optimizer-settings-page.tsx
  'forgeWritesEnabled', // reviews-page.tsx / git-safety-page.tsx
  'forgeAccounts', // accounts-page.tsx
  'forgeActiveAccountId', // accounts-page.tsx
  'forgeScopeReposToActiveAccount', // accounts-page.tsx
  'forgeSwitcherPlacement', // accounts-page.tsx — the "Account switcher" placement select
  'forgeSyncGhAuthSwitch', // accounts-page.tsx
  'confineNewSessions', // agent-page.tsx — "Confine new sessions"
  'readAgentHistory', // privacy-page.tsx — "Read Claude and Codex history" (Phase 115 Theme F)
  'egressAllAutomaticOff', // privacy-page.tsx — "Turn off all automatic network" (Phase 115 Theme A)
  'egressSwitches', // privacy-page.tsx — one switch per automatic registry entry (Phase 115 Theme A)
  'historyRetentionDays', // privacy-page.tsx — "Keep local history" (Phase 115 Theme B)
  'graphDensity', // density-picker.tsx (via graph-page.tsx)
  'graphProvenanceMark', // provenance-mark-picker.tsx (via graph-page.tsx)
  'graphShowCi', // graph-page.tsx — the "Columns" accordion
  'graphTheme', // graph-theme-picker.tsx (via graph-page.tsx)
  'inactivityTimeoutS', // screen-lock-page.tsx
  'launchAndRunEnabled', // cli-page.tsx
  'linkTarget', // browser-page.tsx — the "Link handling" section (Phase 71 Theme A)
  'loopModifierDefaults', // agent-page.tsx — the Loops accordion
  'customLoops', // agent-page.tsx — the Loops accordion lists them beside the built-ins; authored in the FAB panel's Edit mode (Ad Hoc)
  'navMode', // sidebar-page.tsx
  'navVisibility', // sidebar-page.tsx — Sidenav toggles
  'optimizerEnabled', // optimizer-settings-page.tsx
  'passcodeOnlyWhenLocked', // screen-lock-page.tsx
  'primaryAgent', // agent-page.tsx
  'requirePasscode', // screen-lock-page.tsx
  'sectionFilters', // sidebar-page.tsx — the "View filters" accordion
  'systemCacheConsentGiven', // optimizer-settings-page.tsx
  'terminalDisposeAfterMs', // terminal-page.tsx
  'terminalFontFamily', // terminal-page.tsx
  'terminalFontSize', // terminal-page.tsx
  'terminalKeepRecentSessions', // terminal-page.tsx
  'terminalLineHeight', // terminal-page.tsx
  'terminalSidebarSide', // terminal-page.tsx
  'trashEmptyConsentGiven', // trash-safety-page.tsx
  'updateChannel', // updates-page.tsx
  'updatesAutoCheck', // updates-page.tsx
  'workflowDefaultTimeoutS', // workflows-page.tsx
  'workflowRunHistoryCap', // workflows-page.tsx

  // This phase's own four — the reason Phase 63 exists (`diff-page.tsx`).
  'diffLayout',
  'diffShowOldGutter',
  'commitFileView',
  'changesFileView',

  // Found orphaned by the same audit, not built here (Decision 6 — more than
  // three, record rather than build). See `KNOWN_ORPHANS` below and their
  // matching entries in `.midnite/tasks/outstanding.md`.
  'browserLayout',
  'loopAgents',
  'loopChoices',
  'loopModels',
  'loopSchedules',
  'loopEnabled', // fab-panel.tsx's own "Loop" switch, the one control for /loop, default on — same block, same reason (Ad Hoc)
  'loopModifierSkills', // loop-composer.tsx's per-option skill field — same block, same reason (Ad Hoc)
  'loopRunOptions', // loop-composer.tsx's Users filter and auto-rotate slider (Ad Hoc)

  // Landed by Phase 64 (merged onto `main` while this phase was in flight —
  // #164) with no settings page of their own; that phase's Theme F only
  // covers the palette override selectors, not these five. Not this phase's
  // scope to build, but the partition has to account for `PersistedUi` as it
  // actually stands. See `KNOWN_ORPHANS` below and `outstanding.md`.
  'editorFontFamily',
  'editorFontSize',
  'editorMinimap',
  'editorTabSize',
  'editorWordWrap',

  'enabledWebApps', // web-apps-page.tsx
  'webAppDiscardIdle', // web-apps-page.tsx (Phase 84 Theme F.4)

  // Phase 79 Theme H's page. Registered orphans between Theme A (which added
  // the five preferences) and Theme H (which built the page) — and no longer
  // orphans: `KNOWN_ORPHANS` lost all five when `companion-page.tsx` landed,
  // which is what that list's own doc comment says building one of its entries
  // has to mean.
  'companionEnabled', // companion-page.tsx
  'companionHandsFree', // companion-page.tsx
  'companionHonorifics', // companion-page.tsx (Personality ▸ "What it calls you" pills, Ad Hoc)
  'companionNames', // companion-page.tsx (Personality ▸ the name pills, Phase 80 Theme D)
  'companionPersonality', // companion-page.tsx (Personality ▸ "About the companion", Ad Hoc)
  'companionAboutUser', // companion-page.tsx (Personality ▸ "About me", Ad Hoc)
  'companionVoices', // companion-page.tsx (Voice ▸ Local voice / Speaking voice, Ad Hoc)
  'companionSpeakAloud', // companion-page.tsx (Voice ▸ Speak replies aloud)
  'companionMusicOffer', // companion-page.tsx
  // Themes F and G's own two, added with the controls that read them rather
  // than ahead of them — so neither was ever an orphan.
  'companionVolume', // companion-page.tsx (Voice ▸ Companion volume)
  'companionMicMode', // companion-page.tsx (Microphone ▸ hold or tap)
  'aiThinkingStyle', // appearance-page.tsx (AI threads ▸ Loading indicator)
  'companionSttEngine', // companion-page.tsx (Microphone ▸ recognition engine, Ad Hoc)
  'voiceConversation', // companion-page.tsx (Microphone ▸ Conversation mode, Ad Hoc)
  'voiceConversationTrigger', // companion-page.tsx (Microphone ▸ Conversation mode, Ad Hoc)
  'companionSttProvider', // companion-page.tsx (Microphone ▸ Provider, Phase 109 Theme B — was local state)
  // Phase 109 Theme B seeded these two in the phase's one v32 migration and
  // parked them in `KNOWN_ORPHANS`; Theme G's Profiles section took them out.
  'companionProfiles', // companion-profiles-section.tsx (Profiles ▸ the list, Save current as…, Rename, Delete)
  'companionActiveProfile', // companion-profiles-section.tsx (Profiles ▸ the Active badge, Set active)
  'rendererVariant', // graph-page.tsx (Settings ▸ Graph ▸ Knowledge graph presentation) & knowledge-variant-pills.tsx
  // Phase 89 Theme E's own: a real control (the layout pill row) that is not a settings page.
  'layoutId', // knowledge-layout-pills.tsx (Knowledge canvas's own layout-switcher pills)
  // The Knowledge canvas's detail budget — same reasoning again: a real
  // control (the detail pill row beside the layout pills), not a settings page.
  'knowledgeDetailId', // knowledge-detail-pills.tsx (Knowledge canvas's own detail-budget pills)
] as const;

export const SESSION_STATE_KEYS = [
  'passcode', // legacy plaintext screen-lock code awaiting migration to main's scrypt hash (Phase 91 Theme D); never written, drains to null
  'agentApiKeys', // legacy plaintext LLM keys awaiting migration into the vault (Phase 113 Theme J); no control, drains to {}
  'activityTimelineOpen', // whether a panel is currently showing
  'browserDetached', // runtime popout state, corrected from main's window registry
  'browserOpen', // whether a panel is currently showing
  'mediaSpeechOn', // toggled from the Media thread's own composer row, not a settings form
  'cardSkillByTask', // last-chosen skill per Projects card, set from the card itself — not a settings form
  'loopAgentProfiles', // custom agent per loop (#1699), picked in the loop's own provider select — not a settings form
  'loopVerifySuite', // the suite a loop's Check runs (Phase 94 B), picked in the loop's own Check select — not a settings form
  'loopMaxIterations', // the loop driver's iteration cap (Phase 94 C), set in the loop's own Drive section — not a settings form
  'loopStopOn', // the loop driver's stop-on verdict (Phase 94 C), set in the loop's own Drive section — not a settings form
  'collapsedAccordionSections', // folded Accordion section ids — disclosure state
  'collapsedNavSections', // folded-section ids — disclosure state
  'navGroupOrder', // rail group order, dragged on the rail itself — an arrangement, like layout, not a settings form
  'collapsedRepoGroups', // folded-section ids — disclosure state
  'collapsedWorkspaces', // folded workspace ids — disclosure state (Phase 155 Theme B)
  'workspaceOrder', // workspace order, dragged in the repos panel — an arrangement, like navGroupOrder, not a settings form (Phase 155 Theme B)
  'activeWorkspaceId', // current selection — active workspace whose folder is the default terminal cwd (Phase 155 Theme C)
  'collapsedRepoSections', // folded-section ids — disclosure state
  'collapsedSettingsGroups', // folded-section ids — disclosure state
  'commitMetaOpen', // accordion/rail open state — disclosure state
  'councilConfigCollapsed', // accordion/rail open state — disclosure state
  'fabDetached', // runtime popout state, corrected from main's window registry
  'fabPanelOpen', // whether a panel is currently showing
  'fabSessions', // derived tab → live-session pairing, meaningless without terminals.json
  'favouriteRepoIds', // user-marked favourites, edited in the repos panel, not a setting
  'graphColumnVisibility', // toggled from the graph header's columns menu, not Settings — like graphColumns' widths, a view-local choice
  'graphColumns', // drag-resized pixel widths, clamped at runtime by useGraphColumns — a measurement, not a visibility choice
  'layout', // drag-resized pane pixel sizes — a measurement, not a visibility choice
  'chatsWidthMode', // toggled from the chat pane's own header, not Settings — a view-local choice, like graphColumnVisibility
  'mediaPaneCollapsed', // side panel open state — disclosure state
  'mediaTab', // current selection — which Media tab is showing
  'mediaLastDoc', // current selection — Docs reopens the last edited doc
  'mediaLastVideoProject', // current selection — Video reselects the last selected project, per repo
  'mediaVideoPanelTab', // current selection — Video's right panel tab (Edit / Brief / Versions)
  'primaryModelByAgent', // current selection — model per agent, toggled from TitleBar / companion / views
  'primaryAgentProfileId', // current selection — the custom agent the companion thinks through (Phase 154 H), from TitleBar / voice / MCP
  'activeEnvironmentByRepo', // last-selected API Client environment per repo, remembered like projectBoardByRepo
  'projectBoardByRepo', // last-viewed board per repo
  'audioTabByRepo', // Media > Audio: Editor or Generator, per repo
  'projectViewByProject', // last-viewed view per project
  'projectsMode', // last-viewed mode per repo
  'repoGroupMembership', // user-created content, edited in the repos panel, not a setting
  'repoGroups', // user-created content, edited in the repos panel, not a setting
  'reposDetached', // runtime popout state, corrected from main's window registry
  'reposOpen', // whether a panel is currently showing
  'selectedRepoId', // current selection
  'selectedWorktreePath', // current selection
  'settingsPage', // current selection — which settings page is showing
  'setupState', // setup overlay's first-run gate + skip history — lifecycle, not a setting
  'terminalDock', // position toggled from the terminal header, not a setting
  'terminalDetached', // runtime popout state, corrected from main's window registry
  'terminalListOpen', // whether a panel is currently showing
  'terminalMaximized', // transient "terminal fills the window" mode
  'terminalOpen', // whether a panel is currently showing
  'workflowPaletteCollapsed', // accordion/rail open state — disclosure state
  'workflowInspectorCollapsed', // side panel open state — disclosure state
  'workflowRunPanelCollapsed', // accordion/rail open state — disclosure state
] as const;

/**
 * `PREFERENCE_KEYS` entries with no settings-page home yet — every one has a
 * matching entry in `.midnite/tasks/outstanding.md` naming the page it
 * belongs on. `persisted-keys.test.ts` excuses exactly these from the
 * "named under `features/settings/`" check — an allow-list that is easy to
 * add to is a broken invariant, so building one of these means *deleting*
 * its entry here, not widening the list for a new one.
 *
 * The first five are Phase 63's own find (Decision 6 — five exceeds the
 * three-key threshold for fixing in place instead of recording). The next
 * five are Phase 64's `editor*` preferences, orphaned by a sibling PR (#164)
 * that merged onto `main` mid-flight.
 *
 * Phase 79 Theme A's five `companion*` preferences were here too, for exactly
 * one phase slice, and Theme H's `companion-page.tsx` removed them — the
 * intended lifecycle for an entry in this list, and the one worth naming: an
 * orphan is parked here with a named page and leaves when that page ships.
 * `enabledWebApps` (Phase 83 Theme A/B, resolved by Theme E's `web-apps-page.tsx`)
 * is the identical shape a third time, and Phase 109's `companionProfiles` and
 * `companionActiveProfile` (seeded by Theme B, resolved by Theme G's
 * `companion-profiles-section.tsx`) a fourth.
 */
export const KNOWN_ORPHANS = [
  'browserLayout',
  'loopAgents',
  'loopChoices',
  'loopModels',
  'loopSchedules',
  'loopEnabled',
  'loopModifierSkills',
  'loopRunOptions',
  'editorFontFamily',
  'editorFontSize',
  'editorMinimap',
  'editorTabSize',
  'editorWordWrap',
  'layoutId',
  'knowledgeDetailId',
] as const satisfies readonly (typeof PREFERENCE_KEYS)[number][];

type PartitionedKey = (typeof PREFERENCE_KEYS)[number] | (typeof SESSION_STATE_KEYS)[number];

/**
 * Exhaustiveness, both directions: every `PersistedUi` key is listed above
 * exactly once, and nothing listed above names a key `PersistedUi` no longer
 * has. If this line fails to typecheck, either a persisted key was added
 * without being classified, or a classified key was renamed/removed out from
 * under this file — both are the drift Theme C exists to catch.
 */
type AssertExactPartition = [keyof PersistedUi] extends [PartitionedKey]
  ? [PartitionedKey] extends [keyof PersistedUi]
    ? true
    : never
  : never;
const _assertExactPartition: AssertExactPartition = true;
