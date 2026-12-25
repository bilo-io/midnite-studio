import { contextBridge, ipcRenderer, webFrame } from 'electron';

import { createForgeHostBridge } from '@midnite/studio-feature-forge-host/bridge';
import { createReportBridge } from '@midnite/studio-feature-report/bridge';
import { createStartupBridge } from '@midnite/studio-module-startup/bridge';
import { createScienceBridge } from '@midnite/studio-module-science/bridge';
import { createSimulatorBridge } from '@midnite/studio-module-simulator/bridge';
import { createHealthBridge } from '@midnite/studio-module-health/bridge';
import { createWindowChromeBridge } from '@midnite/studio-runtime/app-main/window-chrome-preload';

import {
  ACCOUNT_CHANNELS,
  TENANT_CHANNELS,
  BILLING_CHANNELS,
  ENTITLEMENTS_CHANNELS,
  REMOTE_CONFIG_CHANNELS,
  ADS_CHANNELS,
  APP_VERSION_ARG,
  CHANNELS,
  EVENT_CHANNELS,
  HOME_DIR_ARG,
  HOSTNAME_ARG,
  MSTUDIO_PERF_MARK,
  WINDOW_ROLE_ARG,
  WindowRoleSchema,
  perfEnabled,
  type DesktopPlatform,
  type MidniteStudioBridge,
  type Unsubscribe,
  type WindowChromeBridge,
  type WindowRole,
} from '@midnite/studio-shared';

/**
 * The preload: the entire surface the renderer can see.
 *
 * Two rules hold everything else together.
 *
 * 1. **Every subscription returns an unsubscribe.** React StrictMode
 *    double-mounts every effect in development; without a teardown the second
 *    mount adds a duplicate `ipcRenderer.on` listener and every pty byte
 *    arrives twice, every watch event triggers two refetches. The bug then
 *    disappears in production, which is the worst possible failure mode.
 *
 * 2. **The exposed object is typed as `MidniteStudioBridge`.** `exposeInMainWorld`
 *    types its API parameter as `any`, so an inline literal is structurally
 *    unchecked: misspell a method and typecheck, the main-process tests and the
 *    renderer's own types all stay green while the call is `undefined` at
 *    runtime. Annotating the const is what makes the contract load-bearing.
 */

/** Typed `invoke` wrapper — one place where the `unknown` from IPC is narrowed. */
const call = <Req, Res>(channel: string, req?: Req): Promise<Res> =>
  ipcRenderer.invoke(channel, req) as Promise<Res>;

/** Subscribe to a main→renderer channel, returning the teardown. */
function subscribe<T>(channel: string, handler: (payload: T) => void): Unsubscribe {
  const listener = (_event: unknown, payload: T): void => handler(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

// Free RAM (Phase 148 Theme C): `webFrame` exists only here, so main asks and the preload clears. Nothing
// is exposed to the page: the renderer cannot trigger this, only receive it.
ipcRenderer.on(EVENT_CHANNELS.optimizerClearRendererCache, () => {
  try {
    webFrame.clearCache();
  } catch {
    // A frame mid-teardown has nothing left to clear.
  }
});

// Same route, same reason: only main can ask Electron for the packaged app's
// version, and the renderer's own package.json is a different fact that happens
// to agree (see APP_VERSION_ARG). `0.0.0` when the switch is absent — which
// compares as "behind everything", so nothing mistakes a missing value for a
// current one.
const versionArg = process.argv.find((a) => a.startsWith(APP_VERSION_ARG));
const appVersion = versionArg?.slice(APP_VERSION_ARG.length) || '0.0.0';

// Same route as the two above: only main knows which role a popout was
// created for. An unrecognised or absent value falls back to `'main'` — the
// switch is only ever passed by `window-manager.ts`'s `createRoleWindow`.
const roleArg = process.argv.find((a) => a.startsWith(WINDOW_ROLE_ARG));
const parsedRole = WindowRoleSchema.safeParse(roleArg?.slice(WINDOW_ROLE_ARG.length));
const windowRole: WindowRole = parsedRole.success ? parsedRole.data : 'main';

// Same route as the three above: only main can read from the host OS, and a
// sandboxed preload cannot import `node:os` (see HOME_DIR_ARG/HOSTNAME_ARG).
const homeDirArg = process.argv.find((a) => a.startsWith(HOME_DIR_ARG));
const homeDir = homeDirArg?.slice(HOME_DIR_ARG.length) ?? '';
const hostnameArg = process.argv.find((a) => a.startsWith(HOSTNAME_ARG));
const hostname = hostnameArg?.slice(HOSTNAME_ARG.length) ?? '';

/**
 * The `@bilo-io/shell` WindowChromeBridge backing <TitleBar> — the runtime's shared implementation
 * (Phase 123 A), which every suite app's preload uses. `frameless` is single-sourced from the main
 * process's window options (`WINDOW_FRAMELESS_ARG`), never re-derived from `process.platform`.
 */
const windowChrome: WindowChromeBridge = createWindowChromeBridge(
  ipcRenderer,
  process.argv,
  process.platform as DesktopPlatform,
);

/**
 * The exposed surface, group by group, as each phase's handlers land. Typed as a
 * `Pick` so a group can't be half-wired: naming it here without implementing
 * every method in it is a compile error, rather than an `undefined` the renderer
 * only discovers at the moment of the call.
 */
const bridge: Pick<
  MidniteStudioBridge,
  | 'account'
  | 'tenants'
  | 'billing'
  | 'entitlements'
  | 'remoteConfig'
  | 'ads'
  | 'guardSweepNow'
  | 'guardClearBrowserHistory'
  | 'homeDir'
  | 'lock'
  | 'hostname'
  | 'appVersion'
  | 'repos'
  | 'workspaces'
  | 'log'
  | 'search'
  | 'blame'
  | 'rebase'
  | 'status'
  | 'remotes'
  | 'hooks'
  | 'forge'
  | 'forgeAccounts'
  | 'forgeProject'
  | 'ai'
  | 'shell'
  | 'clipboard'
  | 'ops'
  | 'stash'
  | 'pty'
  | 'terminal'
  | 'sessions'
  | 'notes'
  | 'prompts'
  | 'browser'
  | 'webApps'
  | 'agent'
  | 'agentProfile'
  | 'council'
  | 'loopRuns'
  | 'loopDriver'
  | 'runs'
  | 'suitePrefs'
  | 'chats'
  | 'workflow'
  | 'demoApi'
  | 'secrets'
  | 'vaultGrants'
  | 'vaultPairings'
  | 'vaultLock'
  | 'vaultAudit'
  | 'vaultBreach'
  | 'vaultSecrets'
  | 'vaultScan'
  | 'vaultBackup'
  | 'finance'
  | 'financeAccounts'
  | 'markets'
  | 'ledger'
  | 'apiClient'
  | 'video'
  | 'games'
  | 'media'
  | 'fs'
  | 'stats'
  | 'diag'
  | 'scaffold'
  | 'tests'
  | 'metrics'
  | 'perf'
  | 'report'
  | 'forgeHost'
  | 'startup'
  | 'science'
  | 'simulator'
  | 'health'
  | 'watch'
  | 'settings'
  | 'sync'
  | 'window'
  | 'windowChrome'
  | 'windowRole'
  | 'menu'
  | 'cli'
  | 'update'
  | 'systemHealth'
  | 'systemHealthStartSshAgent'
  | 'monitorAgentUsage'
  | 'handoff'
  | 'setup'
  | 'ollama'
  | 'gitIdentity'
  | 'systemMemory'
  | 'security'
  | 'optimizer'
  | 'protocol'
  | 'db'
  | 'knowledge'
  | 'mcp'
  | 'agentAudit'
  | 'agentLimits'
  | 'mcpTrust'
  | 'confinement'
  | 'companion'
  | 'capture'
  | 'vanguard'
  | 'toolApproval'
  | 'act'
  | 'privacy'
  | 'permissions'
  | 'features'
> = {
  account: {
    get: () => call(ACCOUNT_CHANNELS.get),
    signIn: () => call(ACCOUNT_CHANNELS.signIn),
    signUp: () => call(ACCOUNT_CHANNELS.signUp),
    signOut: () => call(ACCOUNT_CHANNELS.signOut),
    cancel: () => call(ACCOUNT_CHANNELS.cancel),
    onChanged: (listener) => subscribe(ACCOUNT_CHANNELS.changed, listener),
  },
  tenants: {
    list: () => call(TENANT_CHANNELS.list),
    create: (request) => call(TENANT_CHANNELS.create, request),
    members: (request) => call(TENANT_CHANNELS.members, request),
    invite: (request) => call(TENANT_CHANNELS.invite, request),
    setRole: (request) => call(TENANT_CHANNELS.setRole, request),
    removeMember: (request) => call(TENANT_CHANNELS.removeMember, request),
    setDefault: (request) => call(TENANT_CHANNELS.setDefault, request),
    subscription: () => call(TENANT_CHANNELS.subscription),
  },
  entitlements: {
    get: () => call(ENTITLEMENTS_CHANNELS.get),
    onChanged: (listener) => subscribe(ENTITLEMENTS_CHANNELS.changed, listener),
  },
  billing: {
    checkout: (request) => call(BILLING_CHANNELS.checkout, request),
    portal: () => call(BILLING_CHANNELS.portal),
  },
  remoteConfig: {
    get: () => call(REMOTE_CONFIG_CHANNELS.get),
    onChanged: (listener) => subscribe(REMOTE_CONFIG_CHANNELS.changed, listener),
  },
  ads: {
    onShow: (listener) => subscribe(ADS_CHANNELS.show, listener),
    dismissed: (creativeId) => call(ADS_CHANNELS.dismissed, { creativeId }),
    reportActivity: (kind) => call(ADS_CHANNELS.reportActivity, { kind }),
    setGateOpen: (open) => call(ADS_CHANNELS.setGateOpen, { open }),
  },
  /*
    A plain value, not a channel: it never changes for the life of the process,
    and the terminal header needs it during its first render to `~`-collapse a
    path. An async fetch would paint the raw path and then rewrite it.
  */
  homeDir,
  hostname,
  appVersion,

  repos: {
    open: (req) => call(CHANNELS.repoOpen, req),
    list: () => call(CHANNELS.repoList),
    logo: (req) => call(CHANNELS.repoLogo, req),
    close: (req) => call(CHANNELS.repoClose, req),
    refs: (req) => call(CHANNELS.repoRefs, req),
    worktrees: (req) => call(CHANNELS.repoWorktrees, req),
    worktreeAdd: (req) => call(CHANNELS.repoWorktreeAdd, req),
    worktreeRemove: (req) => call(CHANNELS.repoWorktreeRemove, req),
    pickDirectory: () => call(CHANNELS.repoPickDirectory),
    clone: (req) => call(CHANNELS.repoClone, req),
    revParse: (req) => call(CHANNELS.repoRevParse, req),
    reorder: (req) => ipcRenderer.send(CHANNELS.repoReorder, req),
  },
  workspaces: {
    list: () => call(CHANNELS.workspaceList),
    create: (req) => call(CHANNELS.workspaceCreate, req),
    open: (req) => call(CHANNELS.workspaceOpen, req),
    forget: (req) => call(CHANNELS.workspaceForget, req),
    delete: (req) => call(CHANNELS.workspaceDelete, req),
    rename: (req) => call(CHANNELS.workspaceRename, req),
    setMeta: (req) => call(CHANNELS.workspaceSetMeta, req),
    addRepo: (req) => call(CHANNELS.workspaceAddRepo, req),
    removeRepo: (req) => call(CHANNELS.workspaceRemoveRepo, req),
    pickIcon: (req) => call(CHANNELS.workspacePickIcon, req),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.workspaceChanged, handler),
  },
  log: {
    start: (req) => call(CHANNELS.logStart, req),
    cancel: (req) => call(CHANNELS.logCancel, req),
    onBatch: (handler) => subscribe(EVENT_CHANNELS.logBatch, handler),
    onDone: (handler) => subscribe(EVENT_CHANNELS.logDone, handler),
  },
  search: {
    start: (req) => call(CHANNELS.searchStart, req),
    cancel: (req) => call(CHANNELS.searchCancel, req),
    onBatch: (handler) => subscribe(EVENT_CHANNELS.searchBatch, handler),
    onDone: (handler) => subscribe(EVENT_CHANNELS.searchDone, handler),
  },
  blame: {
    read: (req) => call(CHANNELS.blameRead, req),
  },
  rebase: {
    start: (req) => call(CHANNELS.rebaseStart, req),
    continue: (req) => call(CHANNELS.rebaseContinue, req),
    abort: (req) => call(CHANNELS.rebaseAbort, req),
    skip: (req) => call(CHANNELS.rebaseSkip, req),
    status: (req) => call(CHANNELS.rebaseStatus, req),
  },
  status: {
    get: (req) => call(CHANNELS.statusGet, req),
    counts: (req) => call(CHANNELS.statusCounts, req),
    commitDetail: (req) => call(CHANNELS.commitDetail, req),
    fileDiff: (req) => call(CHANNELS.fileDiff, req),
    commitFileDiff: (req) => call(CHANNELS.commitFileDiff, req),
    conflictRegions: (req) => call(CHANNELS.conflictRegions, req),
    blobExists: (req) => call(CHANNELS.blobExists, req),
    commitStats: (req) => call(CHANNELS.commitStats, req),
  },
  remotes: {
    list: (req) => call(CHANNELS.remotesList, req),
    mirrorPushStatus: (req) => call(CHANNELS.remotesMirrorPushStatus, req),
    mirrorPushSet: (req) => call(CHANNELS.remotesMirrorPushSet, req),
  },
  hooks: {
    status: (req) => call(CHANNELS.hooksStatus, req),
    install: (req) => call(CHANNELS.hooksInstall, req),
    uninstall: (req) => call(CHANNELS.hooksUninstall, req),
  },
  forge: {
    cliStatus: () => call(CHANNELS.forgeCliStatus),
    runs: (req) => call(CHANNELS.forgeRuns, req),
    pulls: (req) => call(CHANNELS.forgePulls, req),
    issues: (req) => call(CHANNELS.forgeIssues, req),
    issueDetail: (req) => call(CHANNELS.forgeIssueDetail, req),
    issueComments: (req) => call(CHANNELS.forgeIssueComments, req),
    issueComment: (req) => call(CHANNELS.forgeIssueComment, req),
    issueSetState: (req) => call(CHANNELS.forgeIssueSetState, req),
    issueCreate: (req) => call(CHANNELS.forgeIssueCreate, req),
    issueEdit: (req) => call(CHANNELS.forgeIssueEdit, req),
    issueDelete: (req) => call(CHANNELS.forgeIssueDelete, req),
    issuesLink: (req) => call(CHANNELS.forgeIssuesLink, req),
    issuesUnlink: (req) => call(CHANNELS.forgeIssuesUnlink, req),
    runDetail: (req) => call(CHANNELS.forgeRunDetail, req),
    runLog: (req) => call(CHANNELS.forgeRunLog, req),
    workflows: (req) => call(CHANNELS.forgeWorkflows, req),
    commitRuns: (req) => call(CHANNELS.forgeCommitRuns, req),
    pullDetail: (req) => call(CHANNELS.forgePullDetail, req),
    pullFiles: (req) => call(CHANNELS.forgePullFiles, req),
    pullComments: (req) => call(CHANNELS.forgePullComments, req),
    pullThreads: (req) => call(CHANNELS.forgePullThreads, req),
    reviewComment: (req) => call(CHANNELS.forgeReviewComment, req),
    reviewReply: (req) => call(CHANNELS.forgeReviewReply, req),
    resolveThread: (req) => call(CHANNELS.forgeResolveThread, req),
    pullReview: (req) => call(CHANNELS.forgePullReview, req),
    pullComment: (req) => call(CHANNELS.forgePullComment, req),
    pullMerge: (req) => call(CHANNELS.forgePullMerge, req),
    pullRequestReview: (req) => call(CHANNELS.forgePullRequestReview, req),
    pullReady: (req) => call(CHANNELS.forgePullReady, req),
    runRerun: (req) => call(CHANNELS.forgeRunRerun, req),
    subscribe: (req) => ipcRenderer.send(CHANNELS.forgeSubscribe, req),
    unsubscribe: (req) => ipcRenderer.send(CHANNELS.forgeUnsubscribe, req),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.forgeChanged, handler),
  },
  forgeAccounts: {
    list: (req) => call(CHANNELS.forgeAccounts, req),
    add: (req) => call(CHANNELS.forgeAccountAdd, req),
    remove: (req) => call(CHANNELS.forgeAccountRemove, req),
    switch: (req) => call(CHANNELS.forgeAccountSwitch, req),
    capabilities: (req) => call(CHANNELS.forgeCapabilities, req),
    reachableRepos: (req) => call(CHANNELS.forgeAccountReachableRepos, req),
  },
  forgeProject: {
    list: (req) => call(CHANNELS.forgeProjectList, req),
    fields: (req) => call(CHANNELS.forgeProjectFields, req),
    items: (req) => call(CHANNELS.forgeProjectItems, req),
    // No main handler exists for either yet — Theme E (`gh-project-write.ts`)
    // is what answers them. Wired here anyway because the bridge type (Theme
    // A) mandates the whole group; calling one before Theme E lands rejects
    // with "no handler registered", same as any other unimplemented channel.
    setField: (req) => call(CHANNELS.forgeProjectSetField, req),
    addItem: (req) => call(CHANNELS.forgeProjectAddItem, req),
    clearField: (req) => call(CHANNELS.forgeProjectClearField, req),
    create: (req) => call(CHANNELS.forgeProjectCreate, req),
    edit: (req) => call(CHANNELS.forgeProjectEdit, req),
    delete: (req) => call(CHANNELS.forgeProjectDelete, req),
    addDraftItem: (req) => call(CHANNELS.forgeProjectAddDraftItem, req),
    removeItem: (req) => call(CHANNELS.forgeProjectRemoveItem, req),
  },
  ai: {
    commitMessage: (req) => call(CHANNELS.aiCommitMessage, req),
    improveField: (req) => call(CHANNELS.aiImproveField, req),
    planBlueprint: (req) => call(CHANNELS.aiPlanBlueprint, req),
  },
  shell: {
    // `invoke`, not `send`: the renderer needs to know a URL was refused, and
    // a one-way send would make a blocked link indistinguishable from a slow one.
    openExternal: (req) => call(CHANNELS.shellOpenExternal, req),
    showItemInFolder: (req) => call(CHANNELS.shellShowItemInFolder, req),
  },
  clipboard: {
    // Also `invoke`: the copy button's checkmark is a claim that the text is on
    // the clipboard, and a one-way send would make that claim unverifiable.
    writeText: (req) => call(CHANNELS.clipboardWriteText, req),
  },
  capture: {
    status: () => call(CHANNELS.captureStatus),
    requestPermission: () => call(CHANNELS.captureRequestPermission),
    openPermissionSettings: () => call(CHANNELS.captureOpenPermissionSettings),
    sources: (req) => call(CHANNELS.captureSources, req),
    still: (req) => call(CHANNELS.captureStill, req),
    regionBegin: (req) => call(CHANNELS.captureRegionBegin, req),
    regionPending: () => call(CHANNELS.captureRegionPending),
    regionFinish: (req) => call(CHANNELS.captureRegionFinish, req),
    regionCancel: (req) => call(CHANNELS.captureRegionCancel, req),
    regionStart: () => call(CHANNELS.captureRegionStart),
    recordingArm: (req) => call(CHANNELS.captureRecordingArm, req),
    recordingBegin: (req) => call(CHANNELS.captureRecordingBegin, req),
    // A slice's `Uint8Array` structured-clones straight through `invoke`; main checks its size and type.
    recordingChunk: (req) => call(CHANNELS.captureRecordingChunk, req),
    recordingFinish: (req) => call(CHANNELS.captureRecordingFinish, req),
    recordingAbort: (req) => call(CHANNELS.captureRecordingAbort, req),
    list: () => call(CHANNELS.captureList),
    remove: (req) => call(CHANNELS.captureDelete, req),
    reveal: (req) => call(CHANNELS.captureReveal, req),
    copy: (req) => call(CHANNELS.captureCopy, req),
    setSettings: (req) => call(CHANNELS.captureSettingsSet, req),
    clipboard: {
      list: () => call(CHANNELS.captureClipboardList),
      copy: (req) => call(CHANNELS.captureClipboardCopy, req),
      remove: (req) => call(CHANNELS.captureClipboardDelete, req),
      clear: () => call(CHANNELS.captureClipboardClear),
    },
    attachment: (req) => call(CHANNELS.captureAttachment, req),
    sendToCreator: (req) => call(CHANNELS.captureSendToCreator, req),
    openInStudio: (req) => call(CHANNELS.captureOpenInStudio, req),
    importFromApp: (req) => call(CHANNELS.captureImport, req),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.captureChanged, handler),
  },
  guardSweepNow: () => call(CHANNELS.guardSweepNow),
  guardClearBrowserHistory: () => call(CHANNELS.guardClearBrowserHistory),
  vanguard: {
    findings: {
      list: (req) => call(CHANNELS.securityFindingsList, req),
      setStatus: (req) => call(CHANNELS.securityFindingsSetStatus, req),
      act: (req) => call(CHANNELS.securityFindingsAct, req),
      preview: (req) => call(CHANNELS.securityFindingsActPreview, req),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.securityFindingsChanged, handler),
    },
    sensors: () => call(CHANNELS.vanguardSensors),
    runSensor: (req) => call(CHANNELS.vanguardSensorRun, req),
    settings: () => call(CHANNELS.vanguardSettingsGet),
    setSettings: (req) => call(CHANNELS.vanguardSettingsSet, req),
    viewOpened: () => call(CHANNELS.vanguardViewOpened),
    openQuarantine: () => call(CHANNELS.vanguardOpenQuarantine),
    onAgentPaused: (handler) => subscribe(EVENT_CHANNELS.vanguardAgentPaused, handler),
    resolveAgentPause: (req) => call(CHANNELS.vanguardAgentPauseResolve, req),
    responseState: () => call(CHANNELS.vanguardResponseState),
    connections: () => call(CHANNELS.vanguardConnections),
    malware: {
      status: () => call(CHANNELS.vanguardMalwareStatus),
      scan: (req) => call(CHANNELS.vanguardMalwareScan, req),
      cancel: () => call(CHANNELS.vanguardMalwareScanCancel),
    },
    cyberThreats: {
      get: () => call(CHANNELS.vanguardCyberThreatsGet),
      refresh: () => call(CHANNELS.vanguardCyberThreatsRefresh),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.vanguardCyberThreatsChanged, handler),
    },
    onChanged: (handler) => subscribe(EVENT_CHANNELS.vanguardChanged, handler),
  },
  ops: {
    checkout: (req) => call(CHANNELS.opCheckout, req),
    branchCreate: (req) => call(CHANNELS.opBranchCreate, req),
    branchDelete: (req) => call(CHANNELS.opBranchDelete, req),
    branchRename: (req) => call(CHANNELS.opBranchRename, req),
    tagCreate: (req) => call(CHANNELS.opTagCreate, req),
    merge: (req) => call(CHANNELS.opMerge, req),
    rebase: (req) => call(CHANNELS.opRebase, req),
    cherryPick: (req) => call(CHANNELS.opCherryPick, req),
    reset: (req) => call(CHANNELS.opReset, req),
    stage: (req) => call(CHANNELS.opStage, req),
    unstage: (req) => call(CHANNELS.opUnstage, req),
    discard: (req) => call(CHANNELS.opDiscard, req),
    conflictResolveWholeFile: (req) => call(CHANNELS.opConflictResolveWholeFile, req),
    conflictApplyHunk: (req) => call(CHANNELS.opConflictApplyHunk, req),
    commit: (req) => call(CHANNELS.opCommit, req),
    fetch: (req) => call(CHANNELS.opFetch, req),
    pull: (req) => call(CHANNELS.opPull, req),
    push: (req) => call(CHANNELS.opPush, req),
    abort: (req) => call(CHANNELS.opAbort, req),
    continue: (req) => call(CHANNELS.opContinue, req),
    blastRadius: (req) => call(CHANNELS.opBlastRadius, req),
  },
  stash: {
    list: (req) => call(CHANNELS.stashList, req),
    push: (req) => call(CHANNELS.opStashPush, req),
    pop: (req) => call(CHANNELS.opStashPop, req),
    apply: (req) => call(CHANNELS.opStashApply, req),
    drop: (req) => call(CHANNELS.opStashDrop, req),
    branch: (req) => call(CHANNELS.opStashBranch, req),
    store: (req) => call(CHANNELS.opStashStore, req),
    detail: (req) => call(CHANNELS.stashDetail, req),
    diff: (req) => call(CHANNELS.stashDiff, req),
  },
  pty: {
    create: (req) => call(CHANNELS.ptyCreate, req),
    // One-way sends: these fire per keystroke and per resize frame, and a
    // round-trip would add latency to typing for nothing to report back.
    input: (req) => ipcRenderer.send(CHANNELS.ptyInput, req),
    resize: (req) => ipcRenderer.send(CHANNELS.ptyResize, req),
    kill: (req) => ipcRenderer.send(CHANNELS.ptyKill, req),
    snapshot: (req) => call(CHANNELS.ptySnapshot, req),
    subscribe: (req) => ipcRenderer.send(CHANNELS.ptySubscribe, req),
    unsubscribe: (req) => ipcRenderer.send(CHANNELS.ptyUnsubscribe, req),
    onData: (handler) => subscribe(EVENT_CHANNELS.ptyData, handler),
    onExit: (handler) => subscribe(EVENT_CHANNELS.ptyExit, handler),
    onAgentChanged: (handler) => subscribe(EVENT_CHANNELS.ptyAgentChanged, handler),
    onCommandChanged: (handler) => subscribe(EVENT_CHANNELS.ptyCommandChanged, handler),
    onActivity: (handler) => subscribe(EVENT_CHANNELS.ptyActivity, handler),
  },
  terminal: {
    list: () => call(CHANNELS.terminalList),
    // Bookkeeping, so one-way: a dropped save costs an ordering or a title, and
    // the next change rewrites the whole list regardless.
    save: (req) => ipcRenderer.send(CHANNELS.terminalSave, req),
    forget: (req) => ipcRenderer.send(CHANNELS.terminalForget, req),
    reorder: (req) => ipcRenderer.send(CHANNELS.terminalReorder, req),
    recoverDetached: () => call(CHANNELS.terminalRecoverDetached),
    endSessions: (req) => call(CHANNELS.terminalEndSessions, req),
    endPreviousBuild: () => call(CHANNELS.terminalEndPreviousBuild),
    output: {
      list: () => call(CHANNELS.terminalOutputList),
      snapshot: (req) => call(CHANNELS.terminalOutputSnapshot, req),
      close: (req) => ipcRenderer.send(CHANNELS.terminalOutputClose, req),
      onOpened: (handler) => subscribe(EVENT_CHANNELS.terminalOutputOpened, handler),
      onData: (handler) => subscribe(EVENT_CHANNELS.terminalOutputData, handler),
      onEnded: (handler) => subscribe(EVENT_CHANNELS.terminalOutputEnded, handler),
    },
  },
  sessions: {
    // All `invoke`, including purge: unlike `terminal.forget`, a dropped purge
    // is a row the user asked to be gone and still sees, so the caller needs to
    // know it happened before it refetches.
    history: () => call(CHANNELS.sessionsHistory),
    transcript: (req) => call(CHANNELS.sessionsTranscript, req),
    purge: (req) => call(CHANNELS.sessionsPurge, req),
    conversationId: (req) => call(CHANNELS.sessionsConversationId, req),
    switchView: (req) => call(CHANNELS.sessionSwitchView, req),
  },
  notes: {
    list: (req) => call(CHANNELS.notesList, req),
    save: (req) => ipcRenderer.send(CHANNELS.notesSave, req),
    delete: (req) => ipcRenderer.send(CHANNELS.notesDelete, req),
    reorder: (req) => ipcRenderer.send(CHANNELS.notesReorder, req),
    reviewDue: (req) => call(CHANNELS.notesReviewDue, req),
    reviewGrade: (req) => call(CHANNELS.notesReviewGrade, req),
    capture: (req) => call(CHANNELS.notesCapture, req),
    saveAsset: (req) => call(CHANNELS.notesSaveAsset, req),
  },
  prompts: {
    list: (req) => call(CHANNELS.promptsList, req),
    save: (req) => call(CHANNELS.promptsSave, req),
    delete: (req) => call(CHANNELS.promptsDelete, req),
    history: (req) => call(CHANNELS.promptsHistory, req),
  },
  browser: {
    create: (req) => call(CHANNELS.browserCreate, req),
    close: (req) => ipcRenderer.send(CHANNELS.browserClose, req),
    navigate: (req) => ipcRenderer.send(CHANNELS.browserNavigate, req),
    back: (req) => ipcRenderer.send(CHANNELS.browserBack, req),
    forward: (req) => ipcRenderer.send(CHANNELS.browserForward, req),
    reload: (req) => ipcRenderer.send(CHANNELS.browserReload, req),
    stop: (req) => ipcRenderer.send(CHANNELS.browserStop, req),
    // Fires per resize frame — a round-trip would add latency for nothing to
    // report back, matching `pty.resize`.
    setBounds: (req) => ipcRenderer.send(CHANNELS.browserSetBounds, req),
    setVisible: (req) => ipcRenderer.send(CHANNELS.browserSetVisible, req),
    activate: (req) => ipcRenderer.send(CHANNELS.browserActivate, req),
    devtools: (req) => ipcRenderer.send(CHANNELS.browserDevtools, req),
    find: (req) => ipcRenderer.send(CHANNELS.browserFind, req),
    findStop: (req) => ipcRenderer.send(CHANNELS.browserFindStop, req),
    clearData: () => call(CHANNELS.browserClearData),
    zoom: (req) => ipcRenderer.send(CHANNELS.browserZoom, req),
    devServerProbe: (req) => call(CHANNELS.browserDevServerProbe, req),
    setKeepAwake: (req) => ipcRenderer.send(CHANNELS.browserSetKeepAwake, req),
    setDiscardMs: (req) => ipcRenderer.send(CHANNELS.browserSetDiscardMs, req),
    respondPermission: (req) => ipcRenderer.send(CHANNELS.browserPermissionResponse, req),
    permissionsList: () => call(CHANNELS.browserPermissionsList),
    permissionRevoke: (req) => call(CHANNELS.browserPermissionRevoke, req),
    permissionsReset: () => call(CHANNELS.browserPermissionsReset),
    setSpellcheck: (req) => ipcRenderer.send(CHANNELS.browserSetSpellcheck, req),
    setSiteSafety: (req) => ipcRenderer.send(CHANNELS.browserSetSiteSafety, req),
    proceedSite: (req) => ipcRenderer.send(CHANNELS.browserProceedSite, req),
    setDownloads: (req) => ipcRenderer.send(CHANNELS.browserSetDownloads, req),
    respondDownload: (req) => ipcRenderer.send(CHANNELS.browserDownloadResponse, req),
    setPrivacy: (req) => ipcRenderer.send(CHANNELS.browserSetPrivacy, req),
    setTrackerException: (req) => ipcRenderer.send(CHANNELS.browserTrackerSiteException, req),
    agentStart: (req) => call(CHANNELS.browserAgentStart, req),
    agentStop: (req) => ipcRenderer.send(CHANNELS.browserAgentStop, req),
    agentTool: (req) => call(CHANNELS.browserAgentTool, req),
    agentRespond: (req) => ipcRenderer.send(CHANNELS.browserAgentRespond, req),
    clearClipboard: (req) => ipcRenderer.send(CHANNELS.browserClipboardClear, req),
    setClipboardWatch: (req) => ipcRenderer.send(CHANNELS.browserSetClipboardWatch, req),
    onEvent: (handler) => subscribe(EVENT_CHANNELS.browserEvent, handler),
  },
  webApps: {
    enable: (req) => call(CHANNELS.webAppsEnable, req),
    disable: (req) => ipcRenderer.send(CHANNELS.webAppsDisable, req),
    // Fires per resize frame — same reasoning as browser.setBounds above.
    setBounds: (req) => ipcRenderer.send(CHANNELS.webAppsSetBounds, req),
    activate: (req) => ipcRenderer.send(CHANNELS.webAppsActivate, req),
    signIns: (req) => call(CHANNELS.webAppsSignIns, req),
    signOut: (req) => call(CHANNELS.webAppsSignOut, req),
  },
  permissions: {
    status: () => call(CHANNELS.permissionsStatus),
    openPane: (req) => call(CHANNELS.permissionsOpenPane, req),
    reset: (req) => call(CHANNELS.permissionsReset, req),
    relaunch: () => call(CHANNELS.permissionsRelaunch),
  },
  privacy: {
    historyStats: () => call(CHANNELS.privacyHistoryStats),
    clearHistory: () => call(CHANNELS.privacyHistoryClear),
    fileVault: () => call(CHANNELS.privacyFileVault),
    openFileVault: () => call(CHANNELS.privacyOpenFileVault),
  },
  features: {
    describeData: (req) => call(CHANNELS.featuresDataDescribe, req),
    deleteData: (req) => call(CHANNELS.featuresDataDelete, req),
  },
  agent: {
    list: () => call(CHANNELS.agentList),
    recheck: () => call(CHANNELS.agentRecheck),
    onStatus: (handler) => subscribe(EVENT_CHANNELS.agentStatus, handler),
    claudeInfo: () => call(CHANNELS.agentClaudeInfo),
    claudeUpdate: () => call(CHANNELS.agentClaudeUpdate),
    onClaudeUpdateData: (handler) => subscribe(EVENT_CHANNELS.agentClaudeUpdateData, handler),
    revealPath: (req) => call(CHANNELS.agentRevealPath, req),
  },
  agentProfile: {
    list: () => call(CHANNELS.agentProfileList),
    save: (req) => call(CHANNELS.agentProfileSave, req),
    delete: (req) => call(CHANNELS.agentProfileDelete, req),
    export: (req) => call(CHANNELS.agentProfileExport, req),
    import: () => call(CHANNELS.agentProfileImport),
    prepareLaunch: (req) => call(CHANNELS.agentProfilePrepareLaunch, req),
  },
  council: {
    list: () => call(CHANNELS.councilList),
    get: (req) => call(CHANNELS.councilGet, req),
    create: (req) => call(CHANNELS.councilCreate, req),
    updateMembers: (req) => call(CHANNELS.councilUpdateMembers, req),
    remove: (req) => call(CHANNELS.councilRemove, req),
    recommend: (req) => call(CHANNELS.councilRecommend, req),
    generate: (req) => call(CHANNELS.councilGenerate, req),
    run: {
      start: (req) => call(CHANNELS.councilRunStart, req),
      get: (req) => call(CHANNELS.councilRunGet, req),
      list: (req) => call(CHANNELS.councilRunListForCouncil, req),
      skipMember: (req) => call(CHANNELS.councilRunSkipMember, req),
      retryMember: (req) => call(CHANNELS.councilRunRetryMember, req),
      cancel: (req) => call(CHANNELS.councilRunCancel, req),
      continue: (req) => call(CHANNELS.councilRunContinue, req),
    },
  },
  workflow: {
    list: () => call(CHANNELS.workflowList),
    save: (req) => call(CHANNELS.workflowSave, req),
    delete: (req) => call(CHANNELS.workflowDelete, req),
    run: (req) => call(CHANNELS.workflowRun, req),
    cancel: (req) => call(CHANNELS.workflowCancel, req),
    resume: (req) => call(CHANNELS.workflowResume, req),
    gateDecide: (req) => call(CHANNELS.workflowGateDecide, req),
    templates: {
      list: () => call(CHANNELS.workflowTemplatesList),
      save: (req) => call(CHANNELS.workflowTemplateSave, req),
      delete: (req) => call(CHANNELS.workflowTemplateDelete, req),
    },
    runs: {
      list: (req) => call(CHANNELS.workflowRunsList, req),
      get: (req) => call(CHANNELS.workflowRunsGet, req),
    },
    onRunChanged: (handler) => subscribe(EVENT_CHANNELS.workflowRunChanged, handler),
    onNodeSessionStarted: (handler) => subscribe(EVENT_CHANNELS.workflowNodeSessionStarted, handler),
    setDefaults: (req) => ipcRenderer.send(CHANNELS.workflowSetDefaults, req),
  },
  demoApi: {
    start: () => call(CHANNELS.demoApiStart),
    stop: () => call(CHANNELS.demoApiStop),
    status: () => call(CHANNELS.demoApiStatus),
  },
  secrets: {
    get: (req) => call(CHANNELS.secretsGet, req),
    set: (req) => call(CHANNELS.secretsSet, req),
    has: (req) => call(CHANNELS.secretsHas, req),
  },
  vaultGrants: {
    list: (req) => call(CHANNELS.vaultGrantsList, req),
    set: (req) => call(CHANNELS.vaultGrantSet, req),
    revoke: (req) => call(CHANNELS.vaultGrantRevoke, req),
  },
  vaultPairings: {
    list: (req) => call(CHANNELS.vaultPairingsList, req),
    unpair: (req) => call(CHANNELS.vaultPairingUnpair, req),
  },
  vaultLock: {
    status: (req) => call(CHANNELS.vaultLockStatus, req),
    lock: (req) => call(CHANNELS.vaultLock, req),
    unlock: (req) => call(CHANNELS.vaultUnlock, req),
  },
  vaultAudit: {
    list: (req) => call(CHANNELS.vaultAuditList, req),
    verify: (req) => call(CHANNELS.vaultAuditVerify, req),
    export: (req) => call(CHANNELS.vaultAuditExport, req),
  },
  vaultBreach: {
    check: (req) => call(CHANNELS.vaultBreachCheck, req),
  },
  vaultSecrets: {
    revealOnce: (req) => call(CHANNELS.vaultRevealOnce, req),
    copyOnce: (req) => call(CHANNELS.vaultCopyOnce, req),
  },
  vaultScan: {
    history: (req) => call(CHANNELS.vaultScanHistory, req),
    hookStatus: (req) => call(CHANNELS.vaultHookStatus, req),
    hookInstall: (req) => call(CHANNELS.vaultHookInstall, req),
    hookUninstall: (req) => call(CHANNELS.vaultHookUninstall, req),
  },
  vaultBackup: {
    export: (req) => call(CHANNELS.vaultExport, req),
    importPreview: (req) => call(CHANNELS.vaultImportPreview, req),
    import: (req) => call(CHANNELS.vaultImport, req),
    pickExportPath: (req) => call(CHANNELS.vaultPickExportPath, req),
    pickImportPath: (req) => call(CHANNELS.vaultPickImportPath, req),
  },
  finance: {
    search: (req) => call(CHANNELS.financeSearch, req),
    quote: (req) => call(CHANNELS.financeQuote, req),
    history: (req) => call(CHANNELS.financeHistory, req),
  },
  financeAccounts: {
    list: () => call(CHANNELS.financeAccountsList),
    test: (req) => call(CHANNELS.financeAccountTest, req),
    add: (req) => call(CHANNELS.financeAccountAdd, req),
    remove: (req) => call(CHANNELS.financeAccountRemove, req),
    snapshots: (req) => call(CHANNELS.financeAccountSnapshots, req),
  },
  ledger: {
    listBooks: () => call(CHANNELS.ledger, { op: 'listBooks' }),
    getBook: (req) => call(CHANNELS.ledger, { op: 'getBook', ...req }),
    createBook: (req) => call(CHANNELS.ledger, { op: 'createBook', ...req }),
    updateBook: (req) => call(CHANNELS.ledger, { op: 'updateBook', ...req }),
    upsertAccount: (req) => call(CHANNELS.ledger, { op: 'upsertAccount', ...req }),
    archiveAccount: (req) => call(CHANNELS.ledger, { op: 'archiveAccount', ...req }),
    post: (req) => call(CHANNELS.ledger, { op: 'post', ...req }),
    reverse: (req) => call(CHANNELS.ledger, { op: 'reverse', ...req }),
    journal: (req) => call(CHANNELS.ledger, { op: 'journal', ...req }),
    balances: (req) => call(CHANNELS.ledger, { op: 'balances', ...req }),
    report: (req) => call(CHANNELS.ledger, { op: 'report', ...req }),
    exportReport: (req) => call(CHANNELS.ledger, { op: 'exportReport', ...req }),
    importPick: (req) => call(CHANNELS.ledger, { op: 'importPick', ...req }),
    importPreview: (req) => call(CHANNELS.ledger, { op: 'importPreview', ...req }),
    importCommit: (req) => call(CHANNELS.ledger, { op: 'importCommit', ...req }),
    taxEstimate: (req) => call(CHANNELS.ledger, { op: 'taxEstimate', ...req }),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.ledgerChanged, handler),
  },
  markets: {
    series: (req) => call(CHANNELS.marketsSeries, req),
    quotes: (req) => call(CHANNELS.marketsQuotes, req),
    search: (req) => call(CHANNELS.marketsSearch, req),
    rates: () => call(CHANNELS.marketsRates),
    portfolio: () => call(CHANNELS.marketsPortfolioGet),
    apply: (req) => call(CHANNELS.marketsPortfolioApply, req),
    news: (req) => call(CHANNELS.marketsNews, req),
  },
  apiClient: {
    listCollections: (req) => call(CHANNELS.apiListCollections, req),
    readCollection: (req) => call(CHANNELS.apiReadCollection, req),
    saveCollection: (req) => call(CHANNELS.apiSaveCollection, req),
    importCollection: (req) => call(CHANNELS.apiImportCollection, req),
    deleteCollection: (req) => call(CHANNELS.apiDeleteCollection, req),
    exportCollection: (req) => call(CHANNELS.apiExportCollection, req),
    sendRequest: (req) => call(CHANNELS.apiSendRequest, req),
    cancelRequest: (req) => call(CHANNELS.apiCancelRequest, req),
    pickBinaryFile: () => call(CHANNELS.apiPickBinaryFile),
    listEnvironments: (req) => call(CHANNELS.apiListEnvironments, req),
    readEnvironment: (req) => call(CHANNELS.apiReadEnvironment, req),
    saveEnvironment: (req) => call(CHANNELS.apiSaveEnvironment, req),
    deleteEnvironment: (req) => call(CHANNELS.apiDeleteEnvironment, req),
    listHistory: (req) => call(CHANNELS.apiListHistory, req),
    clearHistory: (req) => call(CHANNELS.apiClearHistory, req),
    runScript: (req) => call(CHANNELS.apiRunScript, req),
    setScriptTrust: (req) => call(CHANNELS.apiSetScriptTrust, req),
    runCollection: (req) => call(CHANNELS.apiRunCollection, req),
    cancelRun: (req) => call(CHANNELS.apiCancelRun, req),
    onRunProgress: (handler) => subscribe(EVENT_CHANNELS.apiRunProgress, handler),
    onRunDone: (handler) => subscribe(EVENT_CHANNELS.apiRunDone, handler),
  },
  video: {
    project: {
      list: () => call(CHANNELS.videoProjectList),
      get: (req) => call(CHANNELS.videoProjectGet, req),
      create: (req) => call(CHANNELS.videoProjectCreate, req),
      remove: (req) => call(CHANNELS.videoProjectRemove, req),
    },
    studio: {
      start: (req) => call(CHANNELS.videoStudioStart, req),
      stop: (req) => call(CHANNELS.videoStudioStop, req),
      status: (req) => call(CHANNELS.videoStudioStatus, req),
    },
    render: {
      start: (req) => call(CHANNELS.videoRenderStart, req),
      cancel: (req) => call(CHANNELS.videoRenderCancel, req),
      list: (req) => call(CHANNELS.videoRenderList, req),
    },
    toolchain: (req) => call(CHANNELS.videoToolchain, req),
    files: (req) => call(CHANNELS.videoProjectFiles, req),
    readFile: (req) => call(CHANNELS.videoProjectReadFile, req),
    revealFile: (req) => call(CHANNELS.videoFileReveal, req),
    openFile: (req) => call(CHANNELS.videoFileOpen, req),
    root: {
      get: () => call(CHANNELS.videoRootGet),
      set: (req) => call(CHANNELS.videoRootSet, req),
      resolve: (req) => call(CHANNELS.videoRootResolve, req),
    },
    setup: (req) => call(CHANNELS.videoSetup, req),
    engine: {
      get: (req) => call(CHANNELS.videoEngineGet, req),
      set: (req) => call(CHANNELS.videoEngineSet, req),
    },
    onStudioChanged: (handler) => subscribe(EVENT_CHANNELS.videoStudioChanged, handler),
    onRenderProgress: (handler) => subscribe(EVENT_CHANNELS.videoRenderProgress, handler),
  },
  games: {
    settings: {
      get: () => call(CHANNELS.gamesSettingsGet),
      set: (req) => call(CHANNELS.gamesSettingsSet, req),
    },
    list: () => call(CHANNELS.gamesList),
    create: (req) => call(CHANNELS.gamesCreate, req),
    add: (req) => call(CHANNELS.gamesAdd, req),
    rename: (req) => call(CHANNELS.gamesRename, req),
    forget: (req) => call(CHANNELS.gamesForget, req),
    reveal: (req) => call(CHANNELS.gamesReveal, req),
    deleteInfo: (req) => call(CHANNELS.gamesDeleteInfo, req),
    delete: (req) => call(CHANNELS.gamesDelete, req),
    manifest: {
      get: (req) => call(CHANNELS.gamesGetManifest, req),
      set: (req) => call(CHANNELS.gamesSetManifest, req),
    },
    run: (req) => call(CHANNELS.gamesRun, req),
    stop: (req) => call(CHANNELS.gamesStop, req),
    reload: (req) => call(CHANNELS.gamesReload, req),
    // One-way, like `apps.setBounds` — fires every resize frame.
    setBounds: (req) => ipcRenderer.send(CHANNELS.gamesSetBounds, req),
    setVisible: (req) => ipcRenderer.send(CHANNELS.gamesSetVisible, req),
    toolbar: (req) => call(CHANNELS.gamesToolbar, req),
    juice: (req) => call(CHANNELS.gamesJuice, req),
    logs: (req) => call(CHANNELS.gamesLogs, req),
    kitUpgrade: (req) => call(CHANNELS.gamesKitUpgrade, req),
    doctor: (req) => call(CHANNELS.gamesDoctor, req),
    doctorFix: (req) => call(CHANNELS.gamesDoctorFix, req),
    levels: {
      list: (req) => call(CHANNELS.gamesLevels, req),
      get: (req) => call(CHANNELS.gamesLevelGet, req),
      set: (req) => call(CHANNELS.gamesLevelSet, req),
      notes: (req) => call(CHANNELS.gamesLevelNotesGet, req),
      setNotes: (req) => call(CHANNELS.gamesLevelNotesSet, req),
      history: (req) => call(CHANNELS.gamesLevelHistory, req),
      at: (req) => call(CHANNELS.gamesLevelAt, req),
      mapAsset: (req) => call(CHANNELS.gamesLevelMapAsset, req),
      model: (req) => call(CHANNELS.gamesLevelModel, req),
      prefabs: {
        list: (req) => call(CHANNELS.gamesLevelPrefabs, req),
        get: (req) => call(CHANNELS.gamesLevelPrefabGet, req),
        set: (req) => call(CHANNELS.gamesLevelPrefabSet, req),
        delete: (req) => call(CHANNELS.gamesLevelPrefabDelete, req),
      },
      assetThumb: (req) => call(CHANNELS.gamesLevelAssetThumb, req),
      terrainDetail: (req) => call(CHANNELS.gamesLevelTerrainDetail, req),
      preview: (req) => call(CHANNELS.gamesLevelPreview, req),
      previewEnd: (req) => call(CHANNELS.gamesLevelPreviewEnd, req),
      onEditorRequest: (handler) => subscribe(EVENT_CHANNELS.gamesLevelEditorRequest, handler),
      editorReply: (payload) => ipcRenderer.send(CHANNELS.gamesLevelEditorReply, payload),
      editorOpen: (scene) => ipcRenderer.send(CHANNELS.gamesLevelEditorOpen, scene),
    },
    goto: (req) => call(CHANNELS.gamesGoto, req),
    entities: {
      get: (req) => call(CHANNELS.gamesEntities, req),
      watch: (req) => {
        const watcherId = `w${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
        void call(CHANNELS.gamesEntitiesWatch, { gameId: req.gameId, watcherId, on: true });
        return () => {
          void call(CHANNELS.gamesEntitiesWatch, { gameId: req.gameId, watcherId, on: false });
        };
      },
    },
    onEntityState: (handler) => subscribe(EVENT_CHANNELS.gamesEntityState, handler),
    debug: (req) => call(CHANNELS.gamesDebug, req),
    navMesh: (req) => call(CHANNELS.gamesNavMesh, req),
    popOut: (req) => call(CHANNELS.gamesPopOut, req),
    popped: () => call(CHANNELS.gamesPopped),
    onPopState: (handler) => subscribe(EVENT_CHANNELS.gamesPopState, handler),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.gamesChanged, handler),
    onOpen: (handler) => subscribe(EVENT_CHANNELS.gamesOpen, handler),
    onRunState: (handler) => subscribe(EVENT_CHANNELS.gamesRunState, handler),
    onConsole: (handler) => subscribe(EVENT_CHANNELS.gamesConsole, handler),
    agent: {
      run: (req) => call(CHANNELS.gamesAgentRun, req),
      cancel: (req) => call(CHANNELS.gamesAgentCancel, req),
      undo: (req) => call(CHANNELS.gamesAgentUndo, req),
      onProgress: (handler) => subscribe(EVENT_CHANNELS.gamesAgentProgress, handler),
    },
    assets: {
      library: {
        list: () => call(CHANNELS.gamesLibraryList),
        read: (req) => call(CHANNELS.gamesLibraryRead, req),
        import: (req) => call(CHANNELS.gamesLibraryImport, req),
      },
      sources: (req) => call(CHANNELS.gamesAssetSources, req),
      import: (req) => call(CHANNELS.gamesImportAsset, req),
      resync: (req) => call(CHANNELS.gamesResync, req),
    },
    playtests: {
      list: (req) => call(CHANNELS.gamesPlaytests, req),
      run: (req) => call(CHANNELS.gamesPlaytestRun, req),
    },
    export: (req) => call(CHANNELS.gamesExport, req),
  },
  media: {
    project: {
      list: (req) => call(CHANNELS.mediaProjectList, req),
      create: (req) => call(CHANNELS.mediaProjectCreate, req),
      rename: (req) => call(CHANNELS.mediaProjectRename, req),
      remove: (req) => call(CHANNELS.mediaProjectRemove, req),
    },
    file: {
      list: (req) => call(CHANNELS.mediaFileList, req),
      read: (req) => call(CHANNELS.mediaFileRead, req),
      write: (req) => call(CHANNELS.mediaFileWrite, req),
      rename: (req) => call(CHANNELS.mediaFileRename, req),
      remove: (req) => call(CHANNELS.mediaFileRemove, req),
    },
    image: {
      providers: () => call(CHANNELS.mediaImageProviders),
      generate: (req) => call(CHANNELS.mediaImageGenerate, req),
      cancel: (req) => call(CHANNELS.mediaImageCancel, req),
      onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaImageProgress, handler),
    },
    library: {
      roots: () => call(CHANNELS.mediaLibraryRoots),
      addRoot: () => call(CHANNELS.mediaLibraryAddRoot),
      removeRoot: (req) => call(CHANNELS.mediaLibraryRemoveRoot, req),
      scan: (req) => call(CHANNELS.mediaLibraryScan, req),
      items: (req) => call(CHANNELS.mediaLibraryItems, req),
      progress: (req) => call(CHANNELS.mediaLibraryProgress, req),
      clearProgress: (req) => call(CHANNELS.mediaLibraryClearProgress, req),
      settings: () => call(CHANNELS.mediaLibrarySettingsGet),
      setSettings: (req) => call(CHANNELS.mediaLibrarySettingsSet, req),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaLibraryChanged, handler),
      onScanProgress: (handler) => subscribe(EVENT_CHANNELS.mediaLibraryScanProgress, handler),
      playlists: {
        list: () => call(CHANNELS.mediaLibraryPlaylists),
        create: (req) => call(CHANNELS.mediaLibraryPlaylistCreate, req),
        rename: (req) => call(CHANNELS.mediaLibraryPlaylistRename, req),
        setItems: (req) => call(CHANNELS.mediaLibraryPlaylistSetItems, req),
        delete: (req) => call(CHANNELS.mediaLibraryPlaylistDelete, req),
      },
      lan: {
        status: () => call(CHANNELS.mediaLibraryLanStatus),
        start: (req) => call(CHANNELS.mediaLibraryLanStart, req),
        stop: () => call(CHANNELS.mediaLibraryLanStop),
        regenerateToken: () => call(CHANNELS.mediaLibraryLanRegenerate),
        setSettings: (req) => call(CHANNELS.mediaLibraryLanSettingsSet, req),
        detectFfmpeg: () => call(CHANNELS.mediaLibraryLanDetectFfmpeg),
        chooseFfmpeg: () => call(CHANNELS.mediaLibraryLanChooseFfmpeg),
      },
    },
    animation: {
      list: () => call(CHANNELS.mediaAnimation, { op: 'list' }),
      importFiles: () => call(CHANNELS.mediaAnimation, { op: 'importFiles' }),
      importFolder: () => call(CHANNELS.mediaAnimation, { op: 'importFolder' }),
      importBytes: (req) => call(CHANNELS.mediaAnimation, { op: 'importBytes', ...req }),
      update: (req) => call(CHANNELS.mediaAnimation, { op: 'update', ...req }),
      remove: (req) => call(CHANNELS.mediaAnimation, { op: 'remove', ...req }),
      read: (req) => call(CHANNELS.mediaAnimation, { op: 'read', ...req }),
      sketchfabStatus: () => call(CHANNELS.mediaAnimation, { op: 'sketchfabStatus' }),
      sketchfabSearch: (req) => call(CHANNELS.mediaAnimation, { op: 'sketchfabSearch', ...req }),
      sketchfabDownload: (req) => call(CHANNELS.mediaAnimation, { op: 'sketchfabDownload', ...req }),
      sketchfabCancel: (req) => call(CHANNELS.mediaAnimation, { op: 'sketchfabCancel', ...req }),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaAnimationChanged, handler),
      onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaAnimationProgress, handler),
    },
    sfx: {
      status: () => call(CHANNELS.mediaSfx, { op: 'status' }),
      consent: (req) => call(CHANNELS.mediaSfx, { op: 'consent', ...req }),
      revokeConsent: () => call(CHANNELS.mediaSfx, { op: 'revokeConsent' }),
      install: () => call(CHANNELS.mediaSfx, { op: 'install' }),
      cancelInstall: () => call(CHANNELS.mediaSfx, { op: 'cancelInstall' }),
      uninstall: () => call(CHANNELS.mediaSfx, { op: 'uninstall' }),
      generate: (req) => call(CHANNELS.mediaSfx, { op: 'generate', ...req }),
      cancelGenerate: (req) => call(CHANNELS.mediaSfx, { op: 'cancelGenerate', ...req }),
      onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaSfxProgress, handler),
    },
    audio: {
      providers: () => call(CHANNELS.mediaAudioProviders),
      import: (req) => call(CHANNELS.mediaAudioImport, req),
      onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaAudioProgress, handler),
      generate: (req) => call(CHANNELS.mediaAudioGenerate, req),
      cancel: (req) => call(CHANNELS.mediaAudioCancel, req),
      engine: () => call(CHANNELS.mediaAudioEngine),
      installEngine: () => call(CHANNELS.mediaAudioEngineInstall),
      onEngineProgress: (handler) => subscribe(EVENT_CHANNELS.mediaAudioEngineProgress, handler),
      expand: (req) => call(CHANNELS.mediaAudioExpand, req),
      gm: {
        status: () => call(CHANNELS.mediaGmStatus),
        ensure: (req) => call(CHANNELS.mediaGmEnsure, req),
        load: (req) => call(CHANNELS.mediaGmLoad, req),
        onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaGmProgress, handler),
      },
    },
    music: {
      list: (req) => call(CHANNELS.mediaMusicList, req),
      read: (req) => call(CHANNELS.mediaMusicRead, req),
      write: (req) => call(CHANNELS.mediaMusicWrite, req),
      import: (req) => call(CHANNELS.mediaMusicImport, req),
      delete: (req) => call(CHANNELS.mediaMusicDelete, req),
      export: (req) => call(CHANNELS.mediaMusicExport, req),
      sendToGenerator: (req) => call(CHANNELS.mediaMusicSendToGenerator, req),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaMusicChanged, handler),
      onOpen: (handler) => subscribe(EVENT_CHANNELS.mediaMusicOpen, handler),
      agent: {
        run: (req) => call(CHANNELS.mediaMusicAgentRun, req),
        cancel: (req) => call(CHANNELS.mediaMusicAgentCancel, req),
        onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaMusicAgentProgress, handler),
      },
      chat: {
        read: (req) => call(CHANNELS.mediaMusicChat, { op: 'read', ...req }),
        write: (req) => call(CHANNELS.mediaMusicChat, { op: 'write', ...req }),
      },
      agy: {
        status: () => call(CHANNELS.mediaMusicAgy, { op: 'status' }),
        register: (req) => call(CHANNELS.mediaMusicAgy, { op: 'register', ...req }),
        unregister: () => call(CHANNELS.mediaMusicAgy, { op: 'unregister' }),
      },
    },
    model: {
      providers: () => call(CHANNELS.mediaModelProviders),
      generate: (req) => call(CHANNELS.mediaModelGenerate, req),
      cancel: (req) => call(CHANNELS.mediaModelCancel, req),
      export: (req) => call(CHANNELS.mediaModelExport, req),
      saveEdit: (req) => call(CHANNELS.mediaModelSaveEdit, req),
      library: {
        list: (req) => call(CHANNELS.mediaModelLibrary, { op: 'list', ...req }),
        migrate: (req) => call(CHANNELS.mediaModelLibrary, { op: 'migrate', ...req }),
        rename: (req) => call(CHANNELS.mediaModelLibrary, { op: 'rename', ...req }),
        move: (req) => call(CHANNELS.mediaModelLibrary, { op: 'move', ...req }),
        delete: (req) => call(CHANNELS.mediaModelLibrary, { op: 'delete', ...req }),
        duplicate: (req) => call(CHANNELS.mediaModelLibrary, { op: 'duplicate', ...req }),
        newGroup: (req) => call(CHANNELS.mediaModelLibrary, { op: 'newGroup', ...req }),
      },
      mesh: {
        read: (req) => call(CHANNELS.mediaModelMesh, { op: 'read', ...req }),
        write: (req) => call(CHANNELS.mediaModelMesh, { op: 'write', ...req }),
        appendOps: (req) => call(CHANNELS.mediaModelMesh, { op: 'appendOps', ...req }),
        readOps: (req) => call(CHANNELS.mediaModelMesh, { op: 'readOps', ...req }),
        writeTexture: (req) => call(CHANNELS.mediaModelMesh, { op: 'writeTexture', ...req }),
      },
      sf3d: {
        status: () => call(CHANNELS.mediaModelSf3d, { op: 'status' }),
        consent: (req) => call(CHANNELS.mediaModelSf3d, { op: 'consent', ...req }),
        revokeConsent: () => call(CHANNELS.mediaModelSf3d, { op: 'revokeConsent' }),
        install: () => call(CHANNELS.mediaModelSf3d, { op: 'install' }),
        cancelInstall: () => call(CHANNELS.mediaModelSf3d, { op: 'cancelInstall' }),
        uninstall: () => call(CHANNELS.mediaModelSf3d, { op: 'uninstall' }),
        generate: (req) => call(CHANNELS.mediaModelSf3d, { op: 'generate', ...req }),
        cancelGenerate: (req) => call(CHANNELS.mediaModelSf3d, { op: 'cancelGenerate', ...req }),
        onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaModelSf3dProgress, handler),
      },
      onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaModelProgress, handler),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaModelChanged, handler),
      onOpen: (handler) => subscribe(EVENT_CHANNELS.mediaModelOpen, handler),
    },
    terrain: {
      library: (req) => call(CHANNELS.mediaTerrainLibrary, req),
      get: (req) => call(CHANNELS.mediaTerrainGet, req),
      setSpec: (req) => call(CHANNELS.mediaTerrainSetSpec, req),
      setInput: (req) => call(CHANNELS.mediaTerrainSetInput, req),
      build: (req) => call(CHANNELS.mediaTerrainBuild, req),
      cancel: (req) => call(CHANNELS.mediaTerrainCancel, req),
      paint: (req) => call(CHANNELS.mediaTerrainPaint, req),
      roadKey: (req) => call(CHANNELS.mediaTerrainRoadKey, req),
      export: (req) => call(CHANNELS.mediaTerrainExport, req),
      onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaTerrainProgress, handler),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaTerrainChanged, handler),
      onOpen: (handler) => subscribe(EVENT_CHANNELS.mediaTerrainOpen, handler),
    },
    sprite: {
      library: (req) => call(CHANNELS.mediaSpriteLibrary, req),
      get: (req) => call(CHANNELS.mediaSpriteGet, req),
      setSpec: (req) => call(CHANNELS.mediaSpriteSetSpec, req),
      setReference: (req) => call(CHANNELS.mediaSpriteSetReference, req),
      generate: (req) => call(CHANNELS.mediaSpriteGenerate, req),
      cancel: (req) => call(CHANNELS.mediaSpriteCancel, req),
      patchFrames: (req) => call(CHANNELS.mediaSpritePatchFrames, req),
      export: (req) => call(CHANNELS.mediaSpriteExport, req),
      importMap: (req) => call(CHANNELS.mediaSpriteImportMap, req),
      onProgress: (handler) => subscribe(EVENT_CHANNELS.mediaSpriteProgress, handler),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaSpriteChanged, handler),
      onOpen: (handler) => subscribe(EVENT_CHANNELS.mediaSpriteOpen, handler),
      onRenderRequest: (handler) => subscribe(EVENT_CHANNELS.mediaSpriteRenderRequest, handler),
      renderReady: (req) => call(CHANNELS.mediaSpriteRenderReady, req),
      renderFrames: (req) => call(CHANNELS.mediaSpriteRenderFrames, req),
    },
    map: {
      get: (req) => call(CHANNELS.mediaMapGet, req),
      setView: (req) => call(CHANNELS.mediaMapSetView, req),
      sources: () => call(CHANNELS.mediaMapSources),
      cache: (req) => call(CHANNELS.mediaMapCache, req),
      capture: (req) => call(CHANNELS.mediaMapCapture, req),
      captureCancel: (req) => call(CHANNELS.mediaMapCaptureCancel, req),
      onCaptureProgress: (handler) => subscribe(EVENT_CHANNELS.mediaMapCaptureProgress, handler),
      onOpen: (handler) => subscribe(EVENT_CHANNELS.mediaMapOpen, handler),
    },
    reveal: (req) => call(CHANNELS.mediaReveal, req),
    ffmpegStatus: () => call(CHANNELS.mediaFfmpegStatus),
    export: (req) => call(CHANNELS.mediaExport, req),
    cancelExport: (req) => call(CHANNELS.mediaExportCancel, req),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.mediaChanged, handler),
    onExportProgress: (handler) => subscribe(EVENT_CHANNELS.mediaExportProgress, handler),
    doc: {
      edit: (req) => call(CHANNELS.mediaDocEdit, req),
      export: (req) => call(CHANNELS.mediaDocExport, req),
    },
  },
  suitePrefs: {
    get: () => call(CHANNELS.suitePrefsGet),
    set: (req) => call(CHANNELS.suitePrefsSet, req),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.suitePrefsChanged, handler),
  },
  loopRuns: {
    list: () => call(CHANNELS.loopRunsList),
    start: (req) => call(CHANNELS.loopRunsStart, req),
    stop: (req) => call(CHANNELS.loopRunsStop, req),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.loopRunsChanged, handler),
  },
  runs: {
    list: (req) => call(CHANNELS.runsList, req),
    get: (req) => call(CHANNELS.runsGet, req),
    footprint: (req) => call(CHANNELS.runsFootprint, req),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.runsChanged, handler),
  },
  loopDriver: {
    arm: (req) => call(CHANNELS.loopDriverArm, req),
    disarm: (req) => call(CHANNELS.loopDriverDisarm, req),
    state: () => call(CHANNELS.loopDriverState),
    onIteration: (handler) => subscribe(EVENT_CHANNELS.loopDriverIteration, handler),
    onChanged: (handler) => subscribe(EVENT_CHANNELS.loopDriverChanged, handler),
  },
  act: {
    status: () => call(CHANNELS.actStatus),
    workflows: (req) => call(CHANNELS.actWorkflows, req),
    run: (req) => call(CHANNELS.actRun, req),
    cancel: (req) => call(CHANNELS.actCancel, req),
    onLog: (handler) => subscribe(EVENT_CHANNELS.actLog, handler),
  },
  chats: {
    list: () => call(CHANNELS.chatsList),
    get: (req) => call(CHANNELS.chatsGet, req),
    create: (req) => call(CHANNELS.chatsCreate, req),
    update: (req) => call(CHANNELS.chatsUpdate, req),
    delete: (req) => call(CHANNELS.chatsDelete, req),
    send: (req) => call(CHANNELS.chatsSend, req),
    cancel: (req) => call(CHANNELS.chatsCancel, req),
    changeDiffs: (req) => call(CHANNELS.chatsChangeDiffs, req),
    resolveChanges: (req) => call(CHANNELS.chatsResolveChanges, req),
    skills: (req) => call(CHANNELS.chatsSkills, req),
    files: (req) => call(CHANNELS.chatsFiles, req),
    onEvent: (handler) => subscribe(EVENT_CHANNELS.chatsEvent, handler),
  },
  fs: {
    listDir: (req) => call(CHANNELS.fsListDir, req),
    readFile: (req) => call(CHANNELS.fsReadFile, req),
    writeFile: (req) => call(CHANNELS.fsWriteFile, req),
    create: (req) => call(CHANNELS.fsCreate, req),
    rename: (req) => call(CHANNELS.fsRename, req),
    delete: (req) => call(CHANNELS.fsDelete, req),
    dirStats: (req) => call(CHANNELS.fsDirStats, req),
    search: (req) => call(CHANNELS.fsSearch, req),
    listFiles: (req) => call(CHANNELS.fsListFiles, req),
  },
  metrics: {
    // `send`, not `invoke`, like `pty.input`: neither verb has an answer worth
    // waiting for, and `start` is re-sent on every cadence change — a
    // round-trip per flyout open would buy nothing.
    start: (req) => ipcRenderer.send(CHANNELS.metricsStart, req),
    stop: () => ipcRenderer.send(CHANNELS.metricsStop),
    onSample: (handler) => subscribe(EVENT_CHANNELS.metricsSample, handler),
  },
  diag: {
    // All `invoke`. Unlike `metrics`, every verb here has an answer the caller
    // cannot proceed without: whether the grant still applies, what may be
    // proposed, what the linter said.
    trustStatus: (req) => call(CHANNELS.diagTrustStatus, req),
    trust: (req) => call(CHANNELS.diagTrust, req),
    untrust: (req) => call(CHANNELS.diagUntrust, req),
    detect: (req) => call(CHANNELS.diagDetect, req),
    run: (req) => call(CHANNELS.diagRun, req),
  },
  scaffold: {
    plan: (req) => call(CHANNELS.scaffoldPlan, req),
    apply: (req) => call(CHANNELS.scaffoldApply, req),
    installUserSkills: (req = {}) => call(CHANNELS.scaffoldInstallUserSkills, req),
    listRepoSkills: (req) => call(CHANNELS.scaffoldListRepoSkills, req),
    listKnownSkills: (req) => call(CHANNELS.scaffoldListKnownSkills, req),
  },
  stats: {
    summary: (req) => call(CHANNELS.statsSummary, req),
  },
  tests: {
    discover: (req) => call(CHANNELS.testsDiscover, req),
    trustStatus: (req) => call(CHANNELS.testsTrustStatus, req),
    trust: (req) => call(CHANNELS.testsTrust, req),
    untrust: (req) => call(CHANNELS.testsUntrust, req),
    run: (req) => call(CHANNELS.testsRun, req),
    cancel: (req) => ipcRenderer.send(CHANNELS.testsCancel, req),
    onOutput: (handler) => subscribe(EVENT_CHANNELS.testsOutput, handler),
    onResult: (handler) => subscribe(EVENT_CHANNELS.testsResult, handler),
  },
  watch: {
    onEvent: (handler) => subscribe(EVENT_CHANNELS.watchEvent, handler),
  },
  settings: {
    sync: (req) => ipcRenderer.send(CHANNELS.settingsSync, req),
  },
  sync: {
    onStatus: (handler) => subscribe(EVENT_CHANNELS.syncStatus, handler),
  },
  lock: {
    set: (locked) => ipcRenderer.send(CHANNELS.lockSet, locked),
    get: () => call(CHANNELS.lockGet),
    setPasscode: (code) => call(CHANNELS.lockSetPasscode, code),
    verify: (code) => call(CHANNELS.lockVerify, code),
  },
  window: {
    minimize: () => ipcRenderer.send(CHANNELS.windowMinimize),
    toggleMaximize: () => ipcRenderer.send(CHANNELS.windowMaximizeToggle),
    close: () => ipcRenderer.send(CHANNELS.windowClose),
    getState: () => ipcRenderer.invoke(CHANNELS.windowState),
    onStateChange: (handler) => subscribe(EVENT_CHANNELS.windowStateChanged, handler),
    reload: (hard) => ipcRenderer.send(CHANNELS.windowReload, hard),
    zoom: (req) => ipcRenderer.send(CHANNELS.windowZoom, req),
    detach: (req) => ipcRenderer.send(CHANNELS.windowDetach, req),
    dock: (req) => ipcRenderer.send(CHANNELS.windowDock, req),
    focusRole: (req) => ipcRenderer.send(CHANNELS.windowFocusRole, req),
    list: () => call(CHANNELS.windowList),
    onWindowsChanged: (handler) => subscribe(EVENT_CHANNELS.windowsChanged, handler),
    relay: (message) => ipcRenderer.send(CHANNELS.windowRelay, message),
    onRelayed: (handler) => subscribe(EVENT_CHANNELS.windowRelayed, handler),
    reportRepo: (req) => ipcRenderer.send(CHANNELS.windowReportRepo, req),
  },
  menu: {
    onCommand: (handler) => subscribe(EVENT_CHANNELS.menuCommand, handler),
  },
  cli: {
    status: () => call(CHANNELS.cliStatus),
    install: (req) => call(CHANNELS.cliInstall, req),
    uninstall: () => call(CHANNELS.cliUninstall),
  },
  update: {
    check: () => ipcRenderer.send(CHANNELS.updateCheck),
    download: () => ipcRenderer.send(CHANNELS.updateDownload),
    restart: () => ipcRenderer.send(CHANNELS.updateRestart),
    setChannel: (req) => ipcRenderer.send(CHANNELS.updateSetChannel, req),
    onState: (handler) => subscribe(EVENT_CHANNELS.updateState, handler),
    releaseNotes: (req) => call(CHANNELS.updateReleaseNotes, req),
  },
  perf: {
    // Read once, here: the preload is the last place in the renderer's own
    // process tree where `process.env` exists. Everything downstream reads this
    // boolean, so an unset flag makes every mark site a single false check.
    enabled: perfEnabled(process.env),
    mark: (m) => ipcRenderer.send(MSTUDIO_PERF_MARK, m),
  },
  // The report feature's own preload half — the crash channel, the crash log and Report an Issue —
  // so Studio and every extracted app expose exactly the channels its main half registers.
  report: createReportBridge({ call, send: (channel, req) => ipcRenderer.send(channel, req), subscribe }),
  // Phase 119 Theme C: Midnite Git's host channel, for Studio's `git-host` rail view.
  forgeHost: createForgeHostBridge({ call }),
  // Studio's Startup view: the Startup module's own bridge half, so Studio and Midnite Startup expose the same ops.
  startup: createStartupBridge(ipcRenderer).startup,
  science: createScienceBridge(ipcRenderer).science,
  simulator: createSimulatorBridge(ipcRenderer).simulator,
  health: createHealthBridge(ipcRenderer).health,
  systemHealth: () => call(CHANNELS.systemHealth),
  systemHealthStartSshAgent: () => call(CHANNELS.systemHealthStartSshAgent),
  monitorAgentUsage: () => call(CHANNELS.monitorAgentUsage),
  // A `midnite://open` link for the launcher's router — the external hand-off transport.
  handoff: { open: (req) => call(CHANNELS.handoffOpen, req) },
  setup: {
    probe: (req) => call(CHANNELS.setupProbe, req),
    reveal: (req) => call(CHANNELS.setupReveal, req),
  },
  gitIdentity: {
    get: () => call(CHANNELS.gitIdentityGet),
    set: (req) => call(CHANNELS.gitIdentitySet, req),
  },
  systemMemory: () => call(CHANNELS.systemMemory),
  security: {
    scanContent: (req) => call(CHANNELS.securityScanContent, req),
  },
  ollama: {
    status: () => call(CHANNELS.ollamaStatus),
    list: () => call(CHANNELS.ollamaList),
    show: (req) => call(CHANNELS.ollamaShow, req),
    ps: () => call(CHANNELS.ollamaPs),
    pull: (req) => call(CHANNELS.ollamaPull, req),
    pullCancel: (req) => call(CHANNELS.ollamaPullCancel, req),
    delete: (req) => call(CHANNELS.ollamaDelete, req),
    create: (req) => call(CHANNELS.ollamaCreate, req),
    unload: (req) => call(CHANNELS.ollamaUnload, req),
    onPullProgress: (handler) => subscribe(EVENT_CHANNELS.ollamaPullProgress, handler),
    settings: {
      get: () => call(CHANNELS.ollamaSettingsGet),
      set: (req) => call(CHANNELS.ollamaSettingsSet, req),
    },
    app: {
      get: () => call(CHANNELS.ollamaAppGet),
      set: (req) => call(CHANNELS.ollamaAppSet, req),
    },
    launchClis: () => call(CHANNELS.ollamaLaunchClis),
    machine: () => call(CHANNELS.ollamaMachine),
    speedTest: (req) => call(CHANNELS.ollamaSpeedTest, req),
    search: (req) => call(CHANNELS.ollamaSearch, req),
    cloudList: () => call(CHANNELS.ollamaCloudList),
    signInStatus: () => call(CHANNELS.ollamaSignInStatus),
  },
  optimizer: {
    scan: (req) => call(CHANNELS.optimizerScan, req),
    onScanProgress: (handler) => subscribe(EVENT_CHANNELS.optimizerScanProgress, handler),
    clean: (req) => call(CHANNELS.optimizerClean, req),
    processes: () => call(CHANNELS.optimizerProcesses),
    kill: (req) => call(CHANNELS.optimizerKill, req),
    gpu: () => call(CHANNELS.optimizerGpu),
    trashSummary: () => call(CHANNELS.optimizerTrashSummary),
    emptyTrash: () => call(CHANNELS.optimizerTrashEmpty),
    systemCatalogue: () => call(CHANNELS.optimizerSystemCatalogue),
    systemScan: (req) => call(CHANNELS.optimizerSystemScan, req),
    onSystemScanProgress: (handler) =>
      subscribe(EVENT_CHANNELS.optimizerSystemScanProgress, handler),
    systemClean: (req) => call(CHANNELS.optimizerSystemClean, req),
    systemReclaim: (req) => call(CHANNELS.optimizerSystemReclaim, req),
    brokerSweepPlan: () => call(CHANNELS.optimizerBrokerSweepPlan),
    brokerSweep: (req) => call(CHANNELS.optimizerBrokerSweep, req),
    freeRamPlan: () => call(CHANNELS.optimizerFreeRamPlan),
    freeRam: (req) => call(CHANNELS.optimizerFreeRam, req),
  },
  protocol: {
    onDeepLink: (handler) => subscribe(EVENT_CHANNELS.deepLink, handler),
  },
  db: {
    listConnections: () => call(CHANNELS.dbListConnections),
    saveConnection: (req) => call(CHANNELS.dbSaveConnection, req),
    deleteConnection: (req) => call(CHANNELS.dbDeleteConnection, req),
    testConnection: (req) => call(CHANNELS.dbTestConnection, req),
    getSchema: (req) => call(CHANNELS.dbGetSchema, req),
    queryStart: (req) => call(CHANNELS.dbQueryStart, req),
    queryCancel: (req) => call(CHANNELS.dbQueryCancel, req),
    onQueryBatch: (handler) => subscribe(EVENT_CHANNELS.dbQueryBatch, handler),
    onQueryDone: (handler) => subscribe(EVENT_CHANNELS.dbQueryDone, handler),
  },
  knowledge: {
    getGraph: (req) => call(CHANNELS.knowledgeGetGraph, req),
    getNodeDetail: (req) => call(CHANNELS.knowledgeGetNodeDetail, req),
    checkGraph: (req) => call(CHANNELS.knowledgeCheckGraph, req),
    onLayoutProgress: (handler) => subscribe(EVENT_CHANNELS.knowledgeLayoutProgress, handler),
  },
  mcp: {
    get: () => call(CHANNELS.mcpGet),
    set: (req) => call(CHANNELS.mcpSet, req),
    calls: () => call(CHANNELS.mcpCalls),
  },
  agentAudit: {
    list: (req) => call(CHANNELS.agentAuditList, req),
    export: (req) => call(CHANNELS.agentAuditExport, req),
  },
  mcpTrust: {
    list: (req) => call(CHANNELS.mcpTrustList, req),
    approve: (req) => call(CHANNELS.mcpTrustApprove, req),
  },
  toolApproval: {
    onRequested: (handler) => subscribe(EVENT_CHANNELS.toolApprovalRequested, handler),
    onResolved: (handler) => subscribe(EVENT_CHANNELS.toolApprovalResolved, handler),
    answer: (req) => call(CHANNELS.toolApprovalAnswer, req),
    hookInfo: () => call(CHANNELS.toolApprovalHookInfo),
  },
  agentLimits: {
    onTripped: (handler) => subscribe(EVENT_CHANNELS.agentLimitTripped, handler),
    resolve: (req) => call(CHANNELS.agentLimitResolve, req),
  },
  companion: {
    snapshot: (req) => call(CHANNELS.companionSnapshot, req),
    digest: (req) => call(CHANNELS.companionDigest, req),
    ask: (req) => call(CHANNELS.companionAsk, req),
    /*
      The audio is passed straight through — `call` forwards the object to
      `ipcRenderer.invoke`, which structured-clones it, so a `Uint8Array`
      arrives in main as a `Uint8Array` rather than as a plain object. Same
      path `pty:data` and `sessions:transcript` already take in the other
      direction; nothing here copies or re-encodes it.
    */
    transcribe: (req) => call(CHANNELS.companionTranscribe, req),
    sttStatus: (req) => call(CHANNELS.companionSttStatus, req),
    sttSet: (req) => call(CHANNELS.companionSttSet, req),
    sttTest: (req) => call(CHANNELS.companionSttTest, req),
    /*
      Same pass-through as `transcribe` above, in the other direction: the
      returned `Uint8Array` (a WAV clip) structured-clones straight through
      `ipcRenderer.invoke` with no re-encoding.
    */
    ttsSynthesize: (req) => call(CHANNELS.companionTtsSynthesize, req),
    ttsStatus: (req) => call(CHANNELS.companionTtsStatus, req),
    // One-way — nothing comes back, matching `windowSetBackground`'s own
    // fire-and-forget `ipcRenderer.send` above rather than `call`'s `invoke`.
    ttsCancel: () => ipcRenderer.send(CHANNELS.companionTtsCancel),
    ttsReload: (req) => call(CHANNELS.companionTtsReload, req),
    ttsModelOnDisk: () => call(CHANNELS.companionTtsModelOnDisk, {}),
    // Phase 81 Theme F's one new pair — the tree's first main→renderer
    // request/reply. `onUiRequest` is subscribed only from the main window's
    // `app.tsx` (a popout never receives one — `ui-bridge.ts` always targets
    // `getMainWindow()`); `uiReply` answers it one-way, since main is already
    // holding the pending promise `ui-bridge.ts` keyed by the request's `id`.
    onUiRequest: (handler) => subscribe(EVENT_CHANNELS.companionUiRequest, handler),
    uiReply: (reply) => ipcRenderer.send(CHANNELS.companionUiReply, reply),
  },
  windowChrome,
  windowRole,
  confinement: {
    status: () => call(CHANNELS.confinementStatus),
  },
};

try {
  contextBridge.exposeInMainWorld('midniteStudio', bridge);
} catch {
  // contextIsolation disabled, or already exposed — nothing to do.
}
