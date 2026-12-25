/**
 * Every IPC channel name, in one module imported by main, preload AND the
 * renderer's types. A channel string is never written as a literal anywhere else
 * — a typo in one of the three places is otherwise a silent no-op at runtime.
 *
 * Naming: `mstudio:<domain>:<verb>`. Request/response channels go through
 * `ipcRenderer.invoke` / `ipcMain.handle`; stream channels are one-way
 * `webContents.send` pushes and are grouped under EVENT_CHANNELS.
 */
export const CHANNELS = {
  // --- repositories --------------------------------------------------------
  repoOpen: 'mstudio:repo:open',
  /** Native directory picker; resolves to null when the user cancels. */
  repoPickDirectory: 'mstudio:repo:pick-directory',
  repoList: 'mstudio:repo:list',
  repoClose: 'mstudio:repo:close',
  repoRefs: 'mstudio:repo:refs',
  repoWorktrees: 'mstudio:repo:worktrees',
  repoWorktreeAdd: 'mstudio:repo:worktree-add',
  repoWorktreeRemove: 'mstudio:repo:worktree-remove',
  /** User-defined sidebar order; re-persisted to `repos.json`. */
  repoReorder: 'mstudio:repo:reorder',
  /** `git clone <url>` into a user-chosen destination, then register it like
   *  `repoOpen` — the repo picker's clone half (Phase 90 Theme C). */
  repoClone: 'mstudio:repo:clone',
  /**
   * Resolve an abbreviated revision to its full 40-char commit sha.
   *
   * Its own channel rather than a flag on `commitDetail` because the caller
   * needs the answer *before* it decides what to select: a linkified `deadbee`
   * in a commit message has to become the selection, and a selection that is
   * not a full sha cannot match a graph row. `commitDetail` would hand back the
   * resolved sha too, but only after fetching a whole commit's worth of data
   * for a reference that might not resolve at all.
   */
  repoRevParse: 'mstudio:repo:rev-parse',

  // --- workspaces (Phase 155 Theme A) --------------------------------------
  /** All tracked workspaces, each loaded from its `.code-workspace` file. */
  workspaceList: 'mstudio:workspace:list',
  /** Create `<folderPath>/<name>.code-workspace`; refuses if the file already exists. */
  workspaceCreate: 'mstudio:workspace:create',
  /** Open an existing `.code-workspace` (native file dialog when `filePath` is omitted). */
  workspaceOpen: 'mstudio:workspace:open',
  /** Remove a workspace from Studio's `workspaces.json` without touching disk. */
  workspaceForget: 'mstudio:workspace:forget',
  /** Move the `.code-workspace` file to the OS Trash via `shell.trashItem`, then forget it. */
  workspaceDelete: 'mstudio:workspace:delete',
  /** Rename the `.code-workspace` file on disk and update `workspaces.json`. */
  workspaceRename: 'mstudio:workspace:rename',
  /** Update `midnite.icon` and/or `midnite.color` on a workspace file. */
  workspaceSetMeta: 'mstudio:workspace:set-meta',
  /** Add an open repo (by `repoId`) to a workspace's `folders`. */
  workspaceAddRepo: 'mstudio:workspace:add-repo',
  /** Remove an open repo (by `repoId`) from a workspace's `folders`. */
  workspaceRemoveRepo: 'mstudio:workspace:remove-repo',
  /** Pick an icon image rooted at the workspace folder; refuses files outside workspace + member folders. */
  workspacePickIcon: 'mstudio:workspace:pick-icon',

  // --- log stream ----------------------------------------------------------
  logStart: 'mstudio:log:start',
  logCancel: 'mstudio:log:cancel',

  // --- search stream & blame -----------------------------------------------
  searchStart: 'mstudio:search:start',
  searchCancel: 'mstudio:search:cancel',
  blameRead: 'mstudio:blame:read',

  // --- rebase --------------------------------------------------------------
  rebaseStart: 'mstudio:rebase:start',
  rebaseContinue: 'mstudio:rebase:continue',
  rebaseAbort: 'mstudio:rebase:abort',
  rebaseSkip: 'mstudio:rebase:skip',
  rebaseStatus: 'mstudio:rebase:status',

  // --- status --------------------------------------------------------------

  statusGet: 'mstudio:status:get',
  /**
   * Per-path line counts for a checkout — `git diff --numstat`, both sides.
   *
   * Its own channel rather than fields on `statusGet` because that call is the
   * sidebar's, once per checkout per repository, and it must stay one
   * subprocess. Only the panels that render numbers pay for the numbers.
   */
  statusCounts: 'mstudio:status:counts',
  commitDetail: 'mstudio:commit:detail',
  /** A path's diff in the worktree or the index. */
  fileDiff: 'mstudio:file:diff',
  /** A path's diff *inside a commit* — the worktree-scoped one can't answer this. */
  commitFileDiff: 'mstudio:commit:file-diff',
  /** A conflicted path's parsed regions, for the Studio (Phase 47 Theme D). */
  conflictRegions: 'mstudio:conflict:regions',
  /**
   * Whether a blob is already in the local object database (`git cat-file -e`)
   * — the gate on a pull request's "Fetch to compare" button (Phase 26 Theme H).
   */
  blobExists: 'mstudio:blob:exists',
  /** `+added -deleted` per commit for the graph's Diff column (batched; a merge against its first parent). */
  commitStats: 'mstudio:commit:stats',

  // --- remotes -------------------------------------------------------------
  remotesList: 'mstudio:remotes:list',
  /** "Mirror on push" (Phase 119 F): whether a remote also pushes to the local forge, and the switch. */
  remotesMirrorPushStatus: 'mstudio:remotes:mirror-push-status',
  remotesMirrorPushSet: 'mstudio:remotes:mirror-push-set',

  // --- hooks (Phase 78 Theme E, the write-side fingerprint) -----------------
  /** Whether the `prepare-commit-msg` stamp hook is installed for this repo, read off disk. */
  hooksStatus: 'mstudio:hooks:status',
  /** Installs the hook — refuses rather than overwrites a hook it did not put there. */
  hooksInstall: 'mstudio:hooks:install',
  /** Removes only the hook this same install put there; a no-op otherwise. */
  hooksUninstall: 'mstudio:hooks:uninstall',

  // --- forge (GitHub, via the user's own `gh` CLI) --------------------------
  //
  // Reads, plus ONE deliberate and narrow exception.
  //
  // Every channel here was read-only through Phases 17 and 19, on the rule
  // that the app links out for anything that changes state so a stale cache
  // can never cause a write. Phase 20 reverses that for pull-request review
  // specifically — and only there. The exception is bounded three ways, so it
  // stays auditable rather than becoming the new default:
  //
  // 1. The write channels are named below under their own heading, and every
  //    one of them is served by `forge/gh-write.ts`. `forge/gh-cli.ts` keeps
  //    its "strictly reads" doc comment, and that comment stays literally true.
  // 2. Nothing outside PR review is writable. No issues, no labels, no branch
  //    protection, no PR creation.
  // 3. They take a `repoId` like every read here; owner and repo are still
  //    resolved in main from `.git/config`, so the renderer never chooses what
  //    a subprocess is pointed at.
  /** Is `gh` installed and authenticated? Probed through a login shell. */
  forgeCliStatus: 'mstudio:forge:cli-status',
  /** Recent workflow runs for the repo's GitHub remote. */
  forgeRuns: 'mstudio:forge:runs',
  /** Open pull requests for the repo's GitHub remote. */
  forgePulls: 'mstudio:forge:pulls',
  /*
    The three channels below serve ONE opened pull request, and each is its own
    call for the same reason `forgeWorkflows` is separate from `forgeRuns`: the
    body, the patch and the conversation are payloads that dwarf the listing row
    they hang off, and a combined channel would make opening a PR fetch all
    three whichever tab the reader actually wanted.

    All three take a `repoId` and a PR number. Owner and repo are resolved in
    main from `.git/config`, never sent — see forge-handlers.ts.
  */
  /** One PR's metadata: body, head sha, base branch, line counts. */
  forgePullDetail: 'mstudio:forge:pull-detail',
  /** One PR's diff, parsed into per-file hunks in main and capped by bytes. */
  forgePullFiles: 'mstudio:forge:pull-files',
  /** One PR's top-level conversation — discussion comments and review submissions. */
  forgePullComments: 'mstudio:forge:pull-comments',
  /**
   * One PR's *inline* threads — the comments hanging off lines of the diff.
   *
   * Its own channel rather than a widening of `forgePullComments`, and the
   * reason is which tab reads it: the conversation is the Conversation tab's
   * payload and the threads are the Files tab's, so a combined channel would
   * make each tab fetch the other's. Same split, same reasoning as
   * `forgePullDetail` being separate from `forgePulls`.
   *
   * Read through `gh api graphql`, not REST — only GraphQL's
   * `reviewThreads` carries the resolved flag and the thread id a resolve
   * needs. See `ForgeReviewThread`.
   */
  forgePullThreads: 'mstudio:forge:pull-threads',

  // --- forge writes (Phase 20 Themes E, F and G) ---------------------------
  //
  // The nine channels below are the exception the block above documents, and
  // the whole of it. Every one is served by `forge/gh-write.ts`; nothing above
  // this heading writes anything.
  //
  // Theme E — inline threads:
  /** Start a new inline thread on a line of the PR's diff. */
  forgeReviewComment: 'mstudio:forge:review-comment',
  /** Add a reply to an existing inline thread. */
  forgeReviewReply: 'mstudio:forge:review-reply',
  /** Mark an inline thread resolved, or reopen it. */
  forgeResolveThread: 'mstudio:forge:resolve-thread',
  // Themes F and G — the review verdict, the merge, and the three nudges:
  /**
   * Submit a review: approve, request changes, or comment.
   *
   * One channel for three verbs because they are one GitHub action with an
   * `event` — `gh pr review` takes the verb as a flag, and three channels would
   * be three names for one command line.
   */
  forgePullReview: 'mstudio:forge:pull-review',
  /**
   * Add a top-level comment to the conversation.
   *
   * Separate from `forgePullReview` even though `--comment` looks similar: `gh
   * pr comment` posts a discussion comment, `gh pr review --comment` submits a
   * *review* that happens to carry no verdict. They land in different
   * collections and the Conversation tab renders them differently.
   */
  forgePullComment: 'mstudio:forge:pull-comment',
  /** Merge the pull request. The one irreversible call in this contract. */
  forgePullMerge: 'mstudio:forge:pull-merge',
  /** Ask one or more logins for a review. */
  forgePullRequestReview: 'mstudio:forge:pull-request-review',
  /** Take a draft pull request out of draft. */
  forgePullReady: 'mstudio:forge:pull-ready',
  /** Re-run a workflow run — every job, or only the failed ones. */
  forgeRunRerun: 'mstudio:forge:run-rerun',
  /**
   * Issues for the repo's GitHub remote.
   *
   * A repository with issues switched off answers `disabled`, not an error —
   * `gh issue list` exits non-zero for it, and that exit is a configuration
   * the UI states, not a fault it reports.
   */
  forgeIssues: 'mstudio:forge:issues',
  /**
   * One issue's metadata: body, plus every listing field. Its own channel
   * for the same reason `forgePullDetail` is separate from `forgePulls` — a
   * body is a payload the list never needs.
   */
  forgeIssueDetail: 'mstudio:forge:issue-detail',
  /**
   * One issue's conversation — reuses `forgePullComments`' own REST path and
   * parser, since GitHub models a PR's conversation as issue comments on the
   * issue-numbered route. No `reviews` half: reviews are a pull-request-only
   * concept.
   */
  forgeIssueComments: 'mstudio:forge:issue-comments',
  /**
   * A top-level comment on an issue's conversation (Phase 54 Theme G).
   *
   * `gh issue comment`, not `gh pr comment` — a different subcommand even
   * though both land in the same `issues/{n}/comments` REST collection, the
   * way `pullComment` and this one are two functions in `gh-write.ts` for one
   * shape of write.
   */
  forgeIssueComment: 'mstudio:forge:issue-comment',
  /**
   * Close or reopen an issue (Phase 54 Theme G).
   *
   * One channel with a target `state`, not two — the same reasoning
   * `forgeResolveThread`'s single `resolved` boolean gives: the UI has one
   * toggle, not two verbs to pick between.
   */
  forgeIssueSetState: 'mstudio:forge:issue-set-state',
  /** One run's job/step tree. Cached in main once the run has completed. */
  forgeRunDetail: 'mstudio:forge:run-detail',
  /** One run's (or job's) log, capped head-and-tail unless `full` is asked for. */
  forgeRunLog: 'mstudio:forge:run-log',
  /**
   * The repo's workflow definitions, for their file paths.
   *
   * Separate from `forgeRuns` on purpose: grouping runs needs only the
   * workflow id the run list already carries, so this second subprocess is
   * paid only when something needs to link to a `.yml`.
   */
  forgeWorkflows: 'mstudio:forge:workflows',
  /**
   * CI runs for a batch of commits, keyed by sha — the git graph's CI column.
   *
   * Batched rather than one call per commit: the graph asks for the page of
   * rows actually on screen, and main answers most of a page from one recent
   * `gh run list` before falling back to per-commit lookups. Read-only, like
   * every other forge read above.
   */
  forgeCommitRuns: 'mstudio:forge:commit-runs',

  // --- forge polling (Phase 84 Theme C) -------------------------------------
  // Interest-based: a window subscribes a `{repoId, kind}` pair while a forge
  // view is mounted and unsubscribes on unmount; `forge-poller.ts` polls only
  // the keys that have at least one subscriber, so a repo nobody is looking at
  // costs zero `gh` calls. One-way `ipcMain.on`, mirroring `pty:subscribe` —
  // the renderer learns the outcome from `forgeChanged`, not a return value.
  /** Register this window's interest in one forge listing for one repo. */
  forgeSubscribe: 'mstudio:forge:subscribe',
  /** Drop it — also done automatically when the window closes. */
  forgeUnsubscribe: 'mstudio:forge:unsubscribe',

  // --- forge accounts (Phase 90 Theme B) -------------------------------------
  //
  // The "who am I" concept this app has never had. Every channel here is
  // repo-agnostic — an account is a machine-wide identity, not something a
  // `repoId` scopes — which is why the request shapes below carry a `kind`
  // and a `host` rather than a repo. `add` doubles as validation: a PAT that
  // cannot answer `whoami` is never stored, so a successful response IS the
  // account. See `shared/src/domain/forge-account.ts` for the contract.
  /** Every stored account, non-secret. */
  forgeAccounts: 'mstudio:forge:accounts',
  /** Validate a credential against the provider's `whoami`, then store it. */
  forgeAccountAdd: 'mstudio:forge:account-add',
  /** Forget an account and its vaulted token, if any. */
  forgeAccountRemove: 'mstudio:forge:account-remove',
  /** Change which account is active. Theme C is what makes that mean
   *  anything beyond the stored pointer this channel writes. */
  forgeAccountSwitch: 'mstudio:forge:account-switch',
  /** What this provider kind can do — a placeholder matrix until Theme H. */
  forgeCapabilities: 'mstudio:forge:capabilities',
  /** The repos one account can reach — the repo picker's clone-or-open
   *  listing (Theme C). `unsupported` for every kind but `github` until
   *  Themes E-G land a real adapter. */
  forgeAccountReachableRepos: 'mstudio:forge:account-reachable-repos',

  // --- forge projects (GitHub ProjectV2 — Phase 40) -------------------------
  //
  // Its own `forge-project:` namespace rather than folded into `forge:` above:
  // ProjectV2 is GraphQL-only, served by its own `gh-project.ts` (Theme B), and
  // ships its own read/write split the same way the block above documents one
  // for PR review — `list`/`items`/`fields` never write, `set-field`/`add-item`
  // are the two writes this phase allows and nothing else. See
  // `shared/src/domain/forge-project.ts` for the contract these channels move.
  /** The ProjectV2 boards visible to the open repo's owner. */
  forgeProjectList: 'mstudio:forge-project:list',
  /** One board's items, paginated — see `ForgeProjectItemsResult.nextCursor`. */
  forgeProjectItems: 'mstudio:forge-project:items',
  /** One board's field definitions, for the table's columns. */
  forgeProjectFields: 'mstudio:forge-project:fields',
  /** `updateProjectV2ItemFieldValue` — the one per-cell write this phase allows. */
  forgeProjectSetField: 'mstudio:forge-project:set-field',
  /** `addProjectV2ItemById` — attach an existing issue or PR to the board. */
  forgeProjectAddItem: 'mstudio:forge-project:add-item',
  /** `clearProjectV2ItemFieldValue` — empty a cell, e.g. dropping a card on "No status". */
  forgeProjectClearField: 'mstudio:forge-project:clear-field',

  // --- forge issue and project CRUD (Phase 95 Theme D) -----------------------
  //
  // `ForgeAdapter.createIssue`/`editIssue`/`deleteIssue` and their project
  // siblings, dispatched through `registry.ts`'s `adapterFor` exactly like
  // every channel above — `forge-project-handlers.ts`'s own three writes
  // (`set-field`/`add-item`/`clear-field`) move onto that same dispatch in
  // this theme too, replacing the hardcoded `GITHUB_COM_FORGE` they used
  // before an adapter for every kind existed. Every provider's `ops`
  // capability (`capabilitiesFor(kind).ops`, `forge-account.ts`) says which of
  // these a given repo's forge actually answers — an unsupported op is a
  // rendered `ok: false`, never a channel that does not exist.
  /** `POST repos/{o}/{r}/issues` (or the provider's own create call). */
  forgeIssueCreate: 'mstudio:forge:issue-create',
  /** A partial edit — every field optional, an absent one left unchanged. */
  forgeIssueEdit: 'mstudio:forge:issue-edit',
  /** `gh issue delete --yes` (or the provider's own delete call). Blast-radius
   *  confirm is the caller's job (Theme E's dialog) — this channel only ever
   *  runs once a human has already confirmed. */
  forgeIssueDelete: 'mstudio:forge:issue-delete',
  /** `addSubIssue`/a native `blockedBy` mutation where one exists; a
   *  `Blocked by #N` body line everywhere else — see `ForgeLinkWriteResult`. */
  forgeIssuesLink: 'mstudio:forge:issues-link',
  /** The inverse of `forgeIssuesLink` — removes the same edge the same way it
   *  was written. */
  forgeIssuesUnlink: 'mstudio:forge:issues-unlink',
  /** A new ProjectV2 board (or the provider's own board-create call, where one exists). */
  forgeProjectCreate: 'mstudio:forge-project:create',
  /** Rename a board, or close/reopen it. */
  forgeProjectEdit: 'mstudio:forge-project:edit',
  /** Delete a board outright — irreversible on GitHub. Blast-radius confirm
   *  is the caller's job, as `forgeIssueDelete` documents above. */
  forgeProjectDelete: 'mstudio:forge-project:delete',
  /** `addProjectV2DraftIssue` — a new draft item typed straight onto the
   *  board, with no issue behind it. `forgeProjectAddItem` above stays the
   *  channel for attaching an *existing* issue or PR. */
  forgeProjectAddDraftItem: 'mstudio:forge-project:add-draft-item',
  /** `deleteProjectV2Item` — remove a row from the board (not the issue it
   *  points at). The inverse of `forgeProjectAddItem`/`-add-draft-item`. */
  forgeProjectRemoveItem: 'mstudio:forge-project:remove-item',

  /**
   * The wand (Phase 95 Theme E) — rewrite one issue/project field's text
   * through the provider's CLI headless, with its cheap model
   * (`shared/src/ai-models.ts`). Answers a `GitOpResult` envelope, the same
   * "no CLI is installed"/"it timed out" posture `companionAsk` already
   * takes: a missing agent CLI or an empty reply is a sentence the wand
   * renders beside the field, never a thrown error.
   */
  aiImproveField: 'mstudio:ai:improve-field',
  /**
   * "Write with AI" on the commit box — a Conventional Commits message drafted
   * from the staged diff (or the working-tree diff when nothing is staged) by
   * the active provider's fastest model. Read-only: main reads a diff and
   * answers a `GitOpResult`, nothing is staged or committed.
   */
  aiCommitMessage: 'mstudio:ai:commit-message',
  /**
   * Plan with AI (Phase 95 Theme F) — a fast, non-thinking model proposes a
   * project/task/blocked-by blueprint from a free-text prompt, headless,
   * with the same `GitOpResult` posture as `aiImproveField`. `main/ai/plan-
   * blueprint.ts` retries once on a reply the schema rejects before this
   * channel answers `{ok:false}`.
   */
  aiPlanBlueprint: 'mstudio:ai:plan-blueprint',

  // --- shell ---------------------------------------------------------------
  /**
   * Hand a URL to the OS browser. Protocol-restricted at both ends — see the
   * schema's refine and the main handler's re-check.
   */
  shellOpenExternal: 'mstudio:shell:open-external',
  /**
   * Reveal a repo-scoped path in the OS file manager. Repo scope only, the same
   * jail `fs-handlers.ts` confines every read through — this is a read, not a
   * write, but it still crosses into `~/.claude` if it were let to, which is why
   * it takes the narrower `FsRepoScope` rather than a bare absolute path.
   */
  shellShowItemInFolder: 'mstudio:shell:show-item-in-folder',
  /**
   * Put text on the system clipboard.
   *
   * Goes through main rather than `navigator.clipboard`: the packaged app loads
   * the renderer from `file://`, which is not guaranteed to be a secure context,
   * and the Async Clipboard API is gated on one. A copy button that works in
   * `moon run desktop:start` and silently fails in the shipped dmg is the worst
   * shape this could take.
   */
  clipboardWriteText: 'mstudio:clipboard:write-text',

  /** Best favicon/logo for a repo as a data URL (≤256 KB), or null. */
  repoLogo: 'mstudio:repo:logo',

  // --- mutating operations -------------------------------------------------
  opCheckout: 'mstudio:op:checkout',
  opBranchCreate: 'mstudio:op:branch-create',
  opBranchDelete: 'mstudio:op:branch-delete',
  opBranchRename: 'mstudio:op:branch-rename',
  opTagCreate: 'mstudio:op:tag-create',
  opMerge: 'mstudio:op:merge',
  opRebase: 'mstudio:op:rebase',
  opCherryPick: 'mstudio:op:cherry-pick',
  opReset: 'mstudio:op:reset',
  opStage: 'mstudio:op:stage',
  opUnstage: 'mstudio:op:unstage',
  opDiscard: 'mstudio:op:discard',
  /** Whole-file conflict resolution (Phase 47 Theme B) — accept-ours/theirs/base. */
  opConflictResolveWholeFile: 'mstudio:op:conflict-resolve-whole-file',
  /** One region within a conflicted path (Phase 47 Theme C) — ours/theirs/both. */
  opConflictApplyHunk: 'mstudio:op:conflict-apply-hunk',
  opCommit: 'mstudio:op:commit',
  opFetch: 'mstudio:op:fetch',
  opPull: 'mstudio:op:pull',
  opPush: 'mstudio:op:push',
  opAbort: 'mstudio:op:abort',
  opContinue: 'mstudio:op:continue',
  /** Blast radius for a destructive op — `rev-list --count` of orphaned commits. */
  opBlastRadius: 'mstudio:op:blast-radius',
  cliStatus: 'mstudio:cli:status',
  cliInstall: 'mstudio:cli:install',
  cliUninstall: 'mstudio:cli:uninstall',
  updateCheck: 'mstudio:update:check',
  updateDownload: 'mstudio:update:download',
  updateRestart: 'mstudio:update:restart',
  updateSetChannel: 'mstudio:update:set-channel',
  /** This version's changelog section, fetched from the public mirror repo. */
  updateReleaseNotes: 'mstudio:update:release-notes',
  systemHealth: 'mstudio:system:health',
  systemHealthStartSshAgent: 'mstudio:system:health:start-ssh-agent',
  /** Token totals read from each live agent session's own transcript (Phase 113 Theme I). */
  monitorAgentUsage: 'mstudio:monitor:agent-usage',
  /**
   * Cross-app hand-off (Phase 113, `docs/APPS.md` "The shared data plane"): main opens a
   * `midnite://open` link — and nothing else — for the launcher's router to take to the target app.
   */
  handoffOpen: 'mstudio:handoff:open',
  /** Which app can receive an agent-run hand-off (Phase 113 Theme O): names only, never a path. */
  handoffRunReceiver: 'mstudio:handoff:run-receiver',
  /** Probe setup-catalogue items by id (Phase 98 Theme D) — main owns the binary names, see `setup.ts`. */
  setupProbe: 'mstudio:setup:probe',
  /** Reveal a probed catalogue tool's binary in Finder, by catalogue id. */
  setupReveal: 'mstudio:setup:reveal',
  /** The global git identity, `git config --global user.name/email` (Phase 98 Theme F). */
  gitIdentityGet: 'mstudio:git-identity:get',
  gitIdentitySet: 'mstudio:git-identity:set',
  /** This Mac's installed RAM, for gating model downloads (Phase 98 Theme I). */
  systemMemory: 'mstudio:system:memory',
  /** The prompt-injection detector's score for a piece of text (Phase 121 Theme A). */
  securityScanContent: 'mstudio:security:scan-content',

  // --- ollama (Phase 96 Theme B) -----------------------------------------------
  /** `GET /api/version` — reachable/unreachable is ordinary data, never a `GitOpResult` failure. */
  ollamaStatus: 'mstudio:ollama:status',
  /** `GET /api/tags` — installed models. */
  ollamaList: 'mstudio:ollama:list',
  /** `POST /api/show` — one model's full detail, including derived `contextLength`. */
  ollamaShow: 'mstudio:ollama:show',
  /** `GET /api/ps` — currently loaded models. */
  ollamaPs: 'mstudio:ollama:ps',
  /** Starts a pull, returning immediately with a `pullId`; progress streams on `ollamaPullProgress`. */
  ollamaPull: 'mstudio:ollama:pull',
  ollamaPullCancel: 'mstudio:ollama:pull-cancel',
  ollamaDelete: 'mstudio:ollama:delete',
  /** `POST /api/create` — e.g. Theme G's one-click `<model>-64k` context variant. */
  ollamaCreate: 'mstudio:ollama:create',
  /** `keep_alive: 0` against `/api/generate` — unloads a running model, never stops the daemon. */
  ollamaUnload: 'mstudio:ollama:unload',
  /** Theme C — the persisted host override + default model; see `ollama/settings-store.ts`. */
  ollamaSettingsGet: 'mstudio:ollama:settings-get',
  ollamaSettingsSet: 'mstudio:ollama:settings-set',
  /** The Ollama desktop app's own settings (network, model folder, context, cloud, updates). */
  ollamaAppGet: 'mstudio:ollama:app-get',
  /** Writes them, quitting and reopening the app around the write when it is running. */
  ollamaAppSet: 'mstudio:ollama:app-set',
  /** Which of the featured `ollama launch` CLIs are installed on this Mac. */
  ollamaLaunchClis: 'mstudio:ollama:launch-clis',
  /** The chip and memory of the Mac the models run on; none for a server elsewhere. */
  ollamaMachine: 'mstudio:ollama:machine',
  /** Runs one short prompt on a model and keeps how fast it read and wrote. */
  ollamaSpeedTest: 'mstudio:ollama:speed-test',
  /**
   * Ollama library search (Phase 96 Theme D) — scrapes `ollama.com/search`
   * (no official search API exists); see `ollama/library-search.ts`. Cached
   * ~1h in main; a failed fetch serves the stale cache rather than an error.
   */
  ollamaSearch: 'mstudio:ollama:search',
  /**
   * The cloud catalogue (Phase 96 Theme F) — `GET https://ollama.com/api/tags`,
   * key-authenticated from the vault when `ollama.apiKey` is set.
   */
  ollamaCloudList: 'mstudio:ollama:cloud-list',
  /**
   * Whether the local daemon can already reach a `:cloud` model via `ollama
   * signin` — a cheap `show` probe on a known cloud model name. The "run
   * `ollama signin`" button itself needs no new channel: it reuses
   * `agent-page.tsx`'s `submitCommand()` precedent (open a shell pty, queue
   * the command), entirely renderer-side.
   */
  ollamaSignInStatus: 'mstudio:ollama:sign-in-status',

  // --- optimizer (Phase 59) ---------------------------------------------------
  /** Smart Scan across every registered repo/worktree, plus one optional extra root. */
  optimizerScan: 'mstudio:optimizer:scan',
  /** Move re-validated scan items to the trash — see `confineTree`. */
  optimizerClean: 'mstudio:optimizer:clean',
  /** The widened `agent-process.ts` process table (adds `rss=`/`pcpu=`). */
  optimizerProcesses: 'mstudio:optimizer:processes',
  /** `SIGTERM`, then `SIGKILL` after 3s, behind the argv-match PID-reuse guard. */
  optimizerKill: 'mstudio:optimizer:kill',
  /** Combined `app.getGPUInfo('complete')` model/VRAM plus the existing load probe. */
  optimizerGpu: 'mstudio:optimizer:gpu',
  /** Read-only: sizes `~/.Trash` plus every mounted volume's own Trash (Phase 74). */
  optimizerTrashSummary: 'mstudio:optimizer:trash-summary',
  /** Asks Finder to empty the Trash via `osascript` — fixed argv, no parameters (Phase 74). */
  optimizerTrashEmpty: 'mstudio:optimizer:trash-empty',
  /** The registry's labels/producers/ecosystem, no paths — Phase 73 Theme A/B. */
  optimizerSystemCatalogue: 'mstudio:optimizer:system-catalogue',
  /** Walks `DEFAULT_SYSTEM_CACHE_ENTRIES` only — never `knownRoots()`, never an extra root. */
  optimizerSystemScan: 'mstudio:optimizer:system-scan',
  /** Re-resolves + re-confines each named `entryId` fresh; never accepts a raw path. */
  optimizerSystemClean: 'mstudio:optimizer:system-clean',
  /** Runs one `DEFAULT_RECLAIM_COMMANDS` entry through `runProcess`, by `entryId` only. */
  optimizerSystemReclaim: 'mstudio:optimizer:system-reclaim',
  /** What a broker-dir sweep would delete (stale pid/token files, old logs) with sizes — deletes nothing. Phase 148 E. */
  optimizerBrokerSweepPlan: 'mstudio:optimizer:broker-sweep-plan',
  /** Unlinks the named files that the rules still call stale; never a path, only bare names in the broker dir. */
  optimizerBrokerSweep: 'mstudio:optimizer:broker-sweep',
  /** What Free RAM would end or discard, with RSS — a dry run that signals nothing. Phase 148 C. */
  optimizerFreeRamPlan: 'mstudio:optimizer:free-ram-plan',
  /** Ends the confirmed candidates through the existing guarded paths and reports the RSS actually freed. Phase 148 C. */
  optimizerFreeRam: 'mstudio:optimizer:free-ram',

  // --- stash -----------------------------------------------------------------
  /** Every stash entry for one checkout, newest first — same shape `for-each-ref` gets. */
  stashList: 'mstudio:stash:list',
  opStashPush: 'mstudio:stash:push',
  opStashPop: 'mstudio:stash:pop',
  opStashApply: 'mstudio:stash:apply',
  /**
   * Drop a stash entry. Its own response shape, not the plain `GitOpResult`
   * every other op returns — a drop captures the sha it just made
   * unreachable, so a later undo has an anchor to `git stash store` back
   * from. See `StashDropResultSchema`.
   */
  opStashDrop: 'mstudio:stash:drop',
  opStashBranch: 'mstudio:stash:branch',
  /**
   * `git stash store` — restore a previously-dropped stash from its captured
   * sha (Phase 22 Theme H's undo for `opStashDrop`). A plain `GitOpResult`:
   * unlike a drop this never discovers anything worth widening the response
   * for.
   */
  opStashStore: 'mstudio:stash:store',
  /** A stash entry's three-part file list (Phase 22 Theme D). See `StashDetailSchema`. */
  stashDetail: 'mstudio:stash:detail',
  /** One file's hunks within one part of a stash entry (Phase 22 Theme D). */
  stashDiff: 'mstudio:stash:diff',

  // --- reflog ----------------------------------------------------------------
  /** `readReflog` — the History view's reflog tab (Phase 22 Theme G). */
  reflogList: 'mstudio:reflog:list',

  // --- pty -----------------------------------------------------------------
  // `pty:*` owns the *process*; `terminal:*` below owns the durable *record*.
  // A session outlives its pty (that is the whole point of restoring one), so
  // conflating the two would tie a saved row to a pid that no longer exists.
  ptyCreate: 'mstudio:pty:create',
  ptyInput: 'mstudio:pty:input',
  ptyResize: 'mstudio:pty:resize',
  ptyKill: 'mstudio:pty:kill',
  /**
   * The current ring-buffer contents for a live pty, trimmed the same way a
   * restart's scrollback is.
   *
   * Its own invoke rather than bytes on `terminal:list`: the list answers once
   * at boot for every session, while a snapshot is needed per reveal for
   * exactly one — keeping the firehose out of the list keeps `hydrate` cheap
   * and a later reveal never sees a stale boot-time copy.
   */
  ptySnapshot: 'mstudio:pty:snapshot',

  // --- terminal sessions ---------------------------------------------------
  /** Restore: every saved session plus its replayable scrollback. */
  terminalList: 'mstudio:terminal:list',
  terminalSave: 'mstudio:terminal:save',
  terminalForget: 'mstudio:terminal:forget',
  terminalReorder: 'mstudio:terminal:reorder',
  /**
   * Re-adopt every live session in any broker — legacy and retired peers included — and give each one
   * `terminals.json` lost a recovered row. Answers what it recovered plus live/previous-build totals.
   */
  terminalRecoverDetached: 'mstudio:terminal:recover-detached',
  /** End sessions by id from main (kill the pty, archive the row) — for callers outside the panel. */
  terminalEndSessions: 'mstudio:terminal:end-sessions',
  /** End every session still running in a previous build's broker. */
  terminalEndPreviousBuild: 'mstudio:terminal:end-previous-build',
  /**
   * Read-only output tabs (a Guardian action's live run). Their own channels, not the pty ones: nothing
   * on this path can carry input, so a tab can never reach the run it shows.
   */
  terminalOutputList: 'mstudio:terminal:output-list',
  terminalOutputSnapshot: 'mstudio:terminal:output-snapshot',
  /** Drops the tab's buffer. The run it was showing carries on. */
  terminalOutputClose: 'mstudio:terminal:output-close',
  /** Built-in agents merged with the user's `agents.json`. */
  agentList: 'mstudio:agent:list',
  /** Force an install re-probe (bypasses the TTL); answers with the fresh snapshot. */
  agentRecheck: 'mstudio:agent:recheck',
  /** Installed Claude CLI: version + install method, probed via a login shell. */
  agentClaudeInfo: 'mstudio:agent:claude-info',
  /** Run the method-matched update command; resolves when it exits. */
  agentClaudeUpdate: 'mstudio:agent:claude-update',
  /** Reveal an agent binary or directory in the OS file manager. */
  agentRevealPath: 'mstudio:agent:reveal-path',
  /** Phase 115 B: count and size of the local history "Clear all local history" would delete. */
  privacyHistoryStats: 'mstudio:privacy:history-stats',
  /** Phase 115 B: delete scrollback, archived transcripts and logs (never live sessions or chats). */
  privacyHistoryClear: 'mstudio:privacy:history-clear',
  /** Phase 115 B: FileVault on/off, for the at-rest note. */
  privacyFileVault: 'mstudio:privacy:file-vault',
  /** Phase 115 B: open System Settings ▸ Privacy & Security ▸ FileVault. */
  privacyOpenFileVault: 'mstudio:privacy:open-file-vault',
  /** Phase 135 F: the files a switched-off feature keeps under userData, with sizes — "Delete this feature's data"'s blast radius. */
  featuresDataDescribe: 'mstudio:features:data-describe',
  /** Phase 135 F: move those files to the Trash; refused while the feature is on. */
  featuresDataDelete: 'mstudio:features:data-delete',

  // --- session history (Phase 67) ------------------------------------------
  // The sessions you *closed*. `terminal:*` above owns rows that still exist;
  // these own the ones that do not, and the transcripts they left behind. A
  // close moves a record from the first set to the second — which is why there
  // is no `sessions:save`: nothing writes here except an ending.
  /** Every archived session, newest first. No request payload. */
  sessionsHistory: 'mstudio:sessions:history',
  /**
   * One archived transcript, structured-cloned as raw bytes — never base64,
   * for the same reason `pty:data` is not, and up to `SCROLLBACK_BYTES` of it.
   */
  sessionsTranscript: 'mstudio:sessions:transcript',
  /**
   * Delete one record, or every record when `sessionId` is null.
   *
   * One channel rather than two: the confirm dialog and the blast radius are
   * the same shape in both cases, and a second channel would duplicate both.
   * This is the **only** path that unlinks an archived transcript.
   */
  sessionsPurge: 'mstudio:sessions:purge',
  /**
   * Request/refresh the agent conversation id (e.g. Claude or Codex UUID)
   * for a live or closed session (Phase 86).
   */
  sessionsConversationId: 'mstudio:sessions:conversation-id',

  // --- unified session view (Phase 146) ------------------------------------
  /** Switch a unified agent session between Chat and Terminal views. */
  sessionSwitchView: 'mstudio:session:switch-view',

  // --- notes (Phase 86 Theme F) --------------------------------------------
  /** Every saved note for a repository (or all repositories when omitted). */
  notesList: 'mstudio:notes:list',
  /** Persist a created or updated note to disk. */
  notesSave: 'mstudio:notes:save',
  /** Delete a note from disk. */
  notesDelete: 'mstudio:notes:delete',
  /** Rewrite a repository's manual order. */
  notesReorder: 'mstudio:notes:reorder',
  /** The review cards that are due now for a notebook, built from its notes (Phase 113 Theme M). */
  notesReviewDue: 'mstudio:notes:review-due',
  /** Grade one review card; main reschedules it and answers when it is next due. */
  notesReviewGrade: 'mstudio:notes:review-grade',
  /**
   * Quick capture: append a note. Main picks the target (Mind's notebook when the
   * launcher lists Mind as installed, a local Inbox otherwise) and says where it went.
   */
  notesCapture: 'mstudio:notes:capture',
  /** Store an image/video for a note under the notes data dir; answers its `mstudio-file://notes/…` ref (Notes unit C). */
  notesSaveAsset: 'mstudio:notes:save-asset',

  // --- prompts (Phase 110 Theme A) ------------------------------------------
  // Prompt templates: a repository's `.midnite/prompts/<id>.json` and the app-wide
  // user library. The directory is created on the first save, never on a read.
  /** Every template in the user library, plus the repository's when a `repoId` is given. */
  promptsList: 'mstudio:prompts:list',
  /** Write one template to a scope; main stamps `createdAt`/`updatedAt`. */
  promptsSave: 'mstudio:prompts:save',
  /** Remove one template from a scope. */
  promptsDelete: 'mstudio:prompts:delete',
  /**
   * The newest commits of one checkout's HEAD, as one reply (Phase 110 Theme B, `{{repo.log}}`). Not the
   * log stream: that is single per window, and a second reader would cancel the graph view's.
   */
  promptsHistory: 'mstudio:prompts:history',

  // --- browser (Phase 32) ---------------------------------------------------
  // A `WebContentsView` per tab, owned by `browser-service.ts`. Chrome state
  // (nav, title, favicon, loading) pushes over the single `browserEvent`
  // channel below rather than one channel per kind — see BrowserEventSchema.
  browserCreate: 'mstudio:browser:create',
  browserClose: 'mstudio:browser:close',
  browserNavigate: 'mstudio:browser:navigate',
  browserBack: 'mstudio:browser:back',
  browserForward: 'mstudio:browser:forward',
  browserReload: 'mstudio:browser:reload',
  browserStop: 'mstudio:browser:stop',
  browserSetBounds: 'mstudio:browser:set-bounds',
  browserSetVisible: 'mstudio:browser:set-visible',
  /** Which tab is on top — only one view is ever attached-and-visible. */
  browserActivate: 'mstudio:browser:activate',
  browserDevtools: 'mstudio:browser:devtools',
  browserFind: 'mstudio:browser:find',
  browserFindStop: 'mstudio:browser:find-stop',
  browserClearData: 'mstudio:browser:clear-data',
  /**
   * An absolute zoom factor for one tab (Theme G) — never a delta. The
   * renderer already owns per-origin persistence (`browser-store.ts`'s
   * `zoomByOrigin`), and a delta channel would make main the source of truth
   * for state only the renderer keeps.
   */
  browserZoom: 'mstudio:browser:zoom',
  /**
   * Is anything listening on `127.0.0.1:<port>`? (Phase 71 Theme C.)
   *
   * A renderer cannot open a TCP socket, so dev-server detection needs main
   * for exactly this one question. Loopback only, and the port range is bound
   * in the schema — those two constraints are what keep one narrow channel
   * from becoming a port scanner. It ANSWERS a question; it never navigates.
   */
  browserDevServerProbe: 'mstudio:browser:dev-server-probe',
  /**
   * Opts a tab out of the idle discard sweep (Phase 84 Theme F) — the tab
   * strip's "Keep awake". Mirrored into main rather than derived there:
   * `browser-store.ts` is the only place a tab's full record lives, and main
   * tracks only the one boolean it needs to gate its own sweep.
   */
  browserSetKeepAwake: 'mstudio:browser:set-keep-awake',
  /**
   * How long a hidden tab (Phase 84 Theme F) may sit idle before its
   * `WebContentsView` is discarded — pushed on mount and on every
   * `Settings ▸ Browser` change, mirroring `browserZoom`'s "renderer owns
   * it, main just needs to know" shape. `0` disables discard entirely.
   */
  browserSetDiscardMs: 'mstudio:browser:set-discard-ms',
  /** User response to an in-tab permission prompt (Phase 117 Theme B). */
  browserPermissionResponse: 'mstudio:browser:permission-response',
  /** List remembered site permissions for Settings ▸ Browser (Phase 117 Theme B). */
  browserPermissionsList: 'mstudio:browser:permissions:list',
  /** Revoke one site permission (Phase 117 Theme B). */
  browserPermissionRevoke: 'mstudio:browser:permission:revoke',
  /** Reset all site permissions (Phase 117 Theme B). */
  browserPermissionsReset: 'mstudio:browser:permissions:reset',
  /** Toggle Chromium spellchecking for browser partitions (Phase 117 Theme B). */
  browserSetSpellcheck: 'mstudio:browser:set-spellcheck',
  /** Site-safety switches: interstitial proceed + reputation feeds (Phase 117 Theme C). */
  browserSetSiteSafety: 'mstudio:browser:set-site-safety',
  /** "Proceed for this session" past a certificate / known-bad interstitial (Phase 117 Theme C). */
  browserProceedSite: 'mstudio:browser:proceed-site',
  /** Downloads opt-in + quarantine folder (Phase 117 Theme D). */
  browserSetDownloads: 'mstudio:browser:set-downloads',
  /** User answer to a download confirm (Phase 117 Theme D). */
  browserDownloadResponse: 'mstudio:browser:download-response',
  /** Tracker / cookie / referrer / UA switches (Phase 117 Theme E). */
  browserSetPrivacy: 'mstudio:browser:set-privacy',
  /** Per-site tracker-protection exception (Phase 117 Theme E). */
  browserTrackerSiteException: 'mstudio:browser:tracker-site-exception',
  /** Starts an agent session on a tab with an origin allowlist (Phase 117 Theme G). */
  browserAgentStart: 'mstudio:browser:agent-start',
  /** Ends an agent session: the user takes the wheel (Phase 117 Theme G). */
  browserAgentStop: 'mstudio:browser:agent-stop',
  /** Runs one of the six agent tools; page text returns only as `UntrustedPageContent` (Phase 117 Theme G). */
  browserAgentTool: 'mstudio:browser:agent-tool',
  /** The user's answer to a `needsUser` pause (Phase 117 Theme G). */
  browserAgentRespond: 'mstudio:browser:agent-respond',
  /** Clears the system clipboard from the ClickFix bar (Phase 117 Theme G). */
  browserClipboardClear: 'mstudio:browser:clipboard-clear',
  /** The ClickFix clipboard watch switch, Settings ▸ Browser (Phase 117 Theme G). */
  browserSetClipboardWatch: 'mstudio:browser:set-clipboard-watch',

  // --- third-party apps rail (Phase 83 Themes A/B) ---------------------------
  // One `WebContentsView` per ENABLED app, owned by `web-apps-service.ts` — the
  // same one-service-owns-the-map shape as `browser-service.ts`, but each app
  // gets its own `persist:app-<id>` partition instead of sharing one. No
  // per-app chrome events: these apps have no tab strip and no navigation
  // affordance for the renderer to reflect.
  /** Constructs (if needed) and shows the app's view. */
  webAppsEnable: 'mstudio:web-apps:enable',
  /** Tears down the view only — the partition's on-disk session data survives. */
  webAppsDisable: 'mstudio:web-apps:disable',
  /** Fires every resize frame, same as `browserSetBounds` — no round trip. */
  webAppsSetBounds: 'mstudio:web-apps:set-bounds',
  /**
   * Which enabled app is on top in the flyout — only one view is ever
   * attached-and-visible per window, mirroring `browserActivate` (Theme C).
   */
  webAppsActivate: 'mstudio:web-apps:activate',
  /**
   * Which partitions hold a sign-in — cookie counts and the sites they belong to, never a value
   * (Phase 113 Theme J slice 3; the Vault lists it).
   */
  webAppsSignIns: 'mstudio:web-apps:sign-ins',
  /** Sign out of one web app: clears that one partition's storage. Behind the Vault's blast-radius confirm. */
  webAppsSignOut: 'mstudio:web-apps:sign-out',

  // --- filesystem (Phase 16 reads, Phase 24 writes) -------------------------
  // Reads are scope: repo | claude-home, exactly as before. The four write
  // channels below are repo scope ONLY — `FsWriteScopeSchema` has no
  // `claude-home` member, so a write naming it fails zod parsing at the
  // boundary rather than being refused by a handler someone could later "fix".
  // Every one goes through `fs-scope-write.ts`'s jail, never `confineToRoot`.
  fsListDir: 'mstudio:fs:list-dir',
  fsReadFile: 'mstudio:fs:read-file',
  /** Overwrite an existing file's content. Refuses on a moved `FsVersion`. */
  fsWriteFile: 'mstudio:fs:write-file',
  /** New file or folder. The parent is confined; the final segment is not resolved. */
  fsCreate: 'mstudio:fs:create',
  /** Rename or move within the repo. Both endpoints are confined independently. */
  fsRename: 'mstudio:fs:rename',
  /** Trash, not `unlink` — recoverable in the Finder. */
  fsDelete: 'mstudio:fs:delete',
  /**
   * A directory's file count and total bytes, for a delete confirm's blast
   * radius. Bounded by `FS_DIR_STATS_WALK_CAP` — a truncated flag says so
   * rather than the count silently understating a huge tree.
   */
  fsDirStats: 'mstudio:fs:dir-stats',
  /** `git grep` over the tracked working tree — repo scope only, read-only. */
  fsSearch: 'mstudio:fs:search',
  /** List tracked and untracked repository files via `git ls-files` — Phase 23 Theme G. */
  fsListFiles: 'mstudio:fs:list-files',

  // --- system metrics (Phase 18) -------------------------------------------
  // One-way `send`s, not `invoke`s: neither has anything to report back, and
  // the renderer fires `start` again whenever the cadence changes (the flyout
  // opening escalates to 2s, closing drops to 5s). Main treats a repeat start
  // as a re-arm rather than a second sampler — see metrics-service.ts.
  //
  // No `repoId` and no path: these read the machine, not a repository.
  metricsStart: 'mstudio:metrics:start',
  metricsStop: 'mstudio:metrics:stop',

  // --- repo diagnostics (Phase 18) -----------------------------------------
  // The one place this app runs a binary out of a directory the user merely
  // opened to look at. Everything here is gated on an explicit per-repository
  // trust grant recorded against the exact command — see
  // desktop/src/main/diagnostics/, which states the policy in full.
  //
  // Every one of these takes a `repoId` and NOTHING else. Not a path, and
  // above all not a command: main resolves the checkout through
  // `resolveWorkdir` and reads the command from its own store, so the renderer
  // cannot name what gets executed. Same rule as forge-handlers.ts, and it
  // matters more here.
  /** Is diagnostics enabled for this repo, and does the grant still apply? */
  diagTrustStatus: 'mstudio:diag:trust-status',
  /** Record a grant for a command the user has just been shown. */
  diagTrust: 'mstudio:diag:trust',
  /** Revoke. The configured command survives; the grant does not. */
  diagUntrust: 'mstudio:diag:untrust',
  /** What the detector registry can propose for this repo. Runs nothing. */
  diagDetect: 'mstudio:diag:detect',
  /** Run the trusted command and parse its output. Manual, never automatic. */
  diagRun: 'mstudio:diag:run',

  // --- repository statistics (Phase 19) ------------------------------------
  /**
   * Every dashboard figure in one payload — the calendar, contributors, the
   * activity feed, churn and repo health.
   *
   * One channel rather than seven, because they are seven foldings of a single
   * history traversal. Seven channels would mean seven walks of the same log,
   * which on a large repository is the difference between a dashboard that
   * opens and one that hangs.
   */
  statsSummary: 'mstudio:stats:summary',

  // --- repository tests (Phase 19) ------------------------------------------
  // Discovery runs no repo-local code — it reads package.json/moon.yml and
  // config-file presence, same posture as `diagDetect`. Execution is the
  // second arbitrary-code-execution surface after diagnostics and rides the
  // same trust policy, granted per SUITE rather than per repo — see
  // desktop/src/main/testing/, which states the policy in full.
  /** Suites this checkout declares. Runs nothing; safe unprompted. */
  testsDiscover: 'mstudio:tests:discover',
  /** Is this suite trusted to run, and does the grant still apply? */
  testsTrustStatus: 'mstudio:tests:trust-status',
  /** Record a grant for a suite the user has just been shown. */
  testsTrust: 'mstudio:tests:trust',
  /** Revoke. Re-discovering and re-trusting is one click. */
  testsUntrust: 'mstudio:tests:untrust',
  /** Spawn a trusted suite. Resolves with a run id immediately — see `testsOutput`. */
  testsRun: 'mstudio:tests:run',
  /** Kill an in-flight run's whole process tree. */
  testsCancel: 'mstudio:tests:cancel',

  // --- councils (Phase 34) ---------------------------------------------------
  // A council is global, not per-repo — see `council.ts`'s own doc comment.
  // Member/synthesizer processes are spawned and read through the existing
  // `pty:*` channels above (`onData`/`onExit`/`snapshot`), filtered by the
  // `ptyId` a live `CouncilRunGet` answer carries — no separate event channel
  // for their output.
  // --- custom agents (Phase 154) ---------------------------------------------
  // A profile is global, not per-repo: one user-level `agent-profiles.json`.
  agentProfileList: 'mstudio:agent-profile:list',
  agentProfileSave: 'mstudio:agent-profile:save',
  agentProfileDelete: 'mstudio:agent-profile:delete',
  agentProfileExport: 'mstudio:agent-profile:export',
  agentProfileImport: 'mstudio:agent-profile:import',
  agentProfilePrepareLaunch: 'mstudio:agent-profile:prepare-launch',
  councilList: 'mstudio:council:list',
  councilGet: 'mstudio:council:get',
  councilCreate: 'mstudio:council:create',
  councilUpdateMembers: 'mstudio:council:update-members',
  councilRemove: 'mstudio:council:remove',
  councilRunStart: 'mstudio:council:run-start',
  councilRunGet: 'mstudio:council:run-get',
  councilRunListForCouncil: 'mstudio:council:run-list',
  councilRunSkipMember: 'mstudio:council:run-skip-member',
  councilRunRetryMember: 'mstudio:council:run-retry-member',
  councilRunCancel: 'mstudio:council:run-cancel',
  councilRunContinue: 'mstudio:council:run-continue',
  councilRecommend: 'mstudio:council:recommend',
  councilGenerate: 'mstudio:council:generate',

  // --- FAB loop runs (Phase 35) ----------------------------------------------
  // The durable trace of the FAB panel's loop runs. `start` is announced by the
  // renderer (it owns session creation); the run's END is owned by MAIN — a
  // natural exit is finalised off the pty exit itself, so a renderer reload
  // mid-run cannot lose the `endedAt`. `stop` is keyed by sessionId, not runId,
  // so a remounted tab needs no bookkeeping to stop what it started.
  loopRunsList: 'mstudio:loop-runs:list',
  loopRunsStart: 'mstudio:loop-runs:start',
  loopRunsStop: 'mstudio:loop-runs:stop',
  // Phase 94 Theme C: the loop driver. The renderer arms; main owns the timer, the stop conditions
  // and the re-prompt, and asks the arming window (the session host) for each fresh session.
  loopDriverArm: 'mstudio:loops:driver:arm',
  loopDriverDisarm: 'mstudio:loops:driver:disarm',
  loopDriverState: 'mstudio:loops:driver:state',
  // Phase 94 Theme D: the four run ledgers read as one list. Read-only; each ledger keeps its own file.
  runsList: 'mstudio:runs:list',
  runsGet: 'mstudio:runs:get',
  // Phase 94 Theme G: a run's commits mapped onto the repo's knowledge graph — the canvas's footprint filter.
  runsFootprint: 'mstudio:runs:footprint',

  // --- workflows (Phase 43) --------------------------------------------------
  // A workflow is global, not per-repo, and nothing here touches git — see
  // `workflow.ts`'s own doc comment, including why these are `workflow*` and
  // never `forgeWorkflow*` (that name is taken, by GitHub Actions).
  // `run` mints the runId in MAIN and returns it immediately; progress arrives
  // as a bare `workflowRunChanged` ping the renderer answers with a re-fetch.
  workflowList: 'mstudio:workflow:list',
  workflowSave: 'mstudio:workflow:save',
  workflowDelete: 'mstudio:workflow:delete',
  workflowRun: 'mstudio:workflow:run',
  workflowCancel: 'mstudio:workflow:cancel',
  /** Phase 97 Theme G — the run panel's Resume action on an `interrupted` run. */
  workflowResume: 'mstudio:workflow:resume',
  /** Phase 97 Theme L — the template gallery's user section (built-ins are shared data, not a channel). */
  workflowTemplatesList: 'mstudio:workflow-templates:list',
  workflowTemplateSave: 'mstudio:workflow-templates:save',
  workflowTemplateDelete: 'mstudio:workflow-templates:delete',
  workflowRunsList: 'mstudio:workflow-runs:list',
  workflowRunsGet: 'mstudio:workflow-runs:get',
  /** Phase 97 Theme D — decide a `gate` node waiting for approval, from the run panel. */
  workflowGateDecide: 'mstudio:workflow:gate-decide',
  /**
   * One-way, fire-and-forget (Theme I) — the same shape `updateSetChannel`
   * uses for a renderer setting that reaches main: `ipcMain.on`, not a
   * request/response `invoke`. Sent on change only, not synced on boot,
   * matching that precedent's own posture; main starts at the constants in
   * `workflow.ts` until the Settings page is opened and changed.
   */
  workflowSetDefaults: 'mstudio:workflow:set-defaults',

  // --- settings mirror (Phase 84 Theme B.4) ----------------------------------
  /**
   * Renderer → main, fire-and-forget, mirroring `workflowSetDefaults`'s own
   * shape: `ui-store` pushes a small snapshot of the settings `fetch-
   * scheduler.ts` needs on change and on boot, so main can run the timer
   * without a second settings store to keep in sync. `ui-store` stays the
   * sole owner; `settings-mirror.ts` only remembers the last snapshot it was
   * sent.
   */
  settingsSync: 'mstudio:settings:sync',

  // --- workflow demo API (Phase 43 Theme D) ----------------------------------
  // A real `node:http` CRUD server bound to 127.0.0.1 on an EPHEMERAL port, so
  // an HTTP workflow is testable on a machine with no network. Off by default,
  // started explicitly — a server that starts because you opened a view is a
  // surprise, and on macOS can raise a firewall prompt nobody asked for.
  demoApiStart: 'mstudio:demo-api:start',
  demoApiStop: 'mstudio:demo-api:stop',
  demoApiStatus: 'mstudio:demo-api:status',

  // --- video (Phase 44) -------------------------------------------------------
  // Video Studio is global, not per-repo, and this app ships no Remotion
  // dependency anywhere — see `video.ts`'s own doc comment. Projects are
  // discovered from disk, not registered, so there is no `videoProjectSave`.
  videoProjectList: 'mstudio:video:project-list',
  videoProjectGet: 'mstudio:video:project-get',
  videoProjectCreate: 'mstudio:video:project-create',
  videoProjectRemove: 'mstudio:video:project-remove',
  videoStudioStart: 'mstudio:video:studio-start',
  videoStudioStop: 'mstudio:video:studio-stop',
  videoStudioStatus: 'mstudio:video:studio-status',
  videoRenderStart: 'mstudio:video:render-start',
  videoRenderCancel: 'mstudio:video:render-cancel',
  videoRenderList: 'mstudio:video:render-list',
  videoToolchain: 'mstudio:video:toolchain',
  /**
   * A shallow, read-only listing of one video-scoped directory (Theme D/G):
   * `<root>/assets/`, `<project>/input/` or `<project>/output/`. Its own
   * small surface rather than a new `fs-scope.ts` variant — nothing here
   * ever writes, so the read-only fs jail's write-adjacent surface area
   * (`fsListDir` and friends) gains no video-shaped hole to reason about.
   */
  videoProjectFiles: 'mstudio:video:project-files',
  videoProjectReadFile: 'mstudio:video:project-read-file',
  /**
   * Reveal-in-Finder / play-in-default-app on a listed file (Theme E), both
   * hand-offs to Electron's `shell` module — read-only, no new write surface.
   * Re-confines `{area, projectId, name}` against the video root itself
   * rather than trusting a path the renderer already listed, the same
   * distrust `videoProjectReadFile` already applies to `relPath`.
   */
  videoFileReveal: 'mstudio:video:file-reveal',
  videoFileOpen: 'mstudio:video:file-open',
  /** The Settings page's own read/write of the one setting Video Studio has. */
  videoRootGet: 'mstudio:video:root-get',
  videoRootSet: 'mstudio:video:root-set',
  /** Phase 99 Theme D — resolve (and adopt) the Video tab's root for the active repo. */
  videoRootResolve: 'mstudio:video:root-resolve',
  /** Phase 99 Theme D — Setup Video: scaffold `templates/media-video/` into the repo. */
  videoSetup: 'mstudio:video:setup',
  /** Phase 99 Theme H — read / switch a video root's engine (Remotion | HyperFrames). */
  videoEngineGet: 'mstudio:video:engine-get',
  videoEngineSet: 'mstudio:video:engine-set',

  // --- games (Phase 107) -----------------------------------------------------
  // Games are not repo media — each is its own git repo — so they take the
  // `mstudio:games:` prefix, as Video takes `mstudio:video:`. Themes A (repos,
  // settings) and B (runner) own these; later themes append their channels.
  gamesSettingsGet: 'mstudio:games:settings-get',
  gamesSettingsSet: 'mstudio:games:settings-set',
  gamesList: 'mstudio:games:list',
  gamesCreate: 'mstudio:games:create',
  gamesAdd: 'mstudio:games:add',
  /** Game management (Phase 149 Theme I). */
  gamesRename: 'mstudio:games:rename',
  gamesForget: 'mstudio:games:forget',
  gamesReveal: 'mstudio:games:reveal',
  gamesDeleteInfo: 'mstudio:games:delete-info',
  gamesDelete: 'mstudio:games:delete',
  gamesGetManifest: 'mstudio:games:get-manifest',
  gamesSetManifest: 'mstudio:games:set-manifest',
  gamesRun: 'mstudio:games:run',
  gamesStop: 'mstudio:games:stop',
  gamesReload: 'mstudio:games:reload',
  gamesSetBounds: 'mstudio:games:set-bounds',
  gamesSetVisible: 'mstudio:games:set-visible',
  gamesToolbar: 'mstudio:games:toolbar',
  gamesJuice: 'mstudio:games:juice',
  gamesLogs: 'mstudio:games:logs',
  gamesKitUpgrade: 'mstudio:games:kit-upgrade',
  /** Phase 149 Theme C: diagnose a game against the Midnite game standard (read-only). */
  gamesDoctor: 'mstudio:games:doctor',
  /** Phase 149 Theme D: apply one safe doctor fix — one commit on `midnite-game.json` (or a kit-upgrade branch). */
  gamesDoctorFix: 'mstudio:games:doctor-fix',
  /** Levels (Phase 132 Theme C): `levels/<scene>.tmj` list, read, write-and-commit, and the scene jump. */
  gamesLevels: 'mstudio:games:levels',
  gamesLevelGet: 'mstudio:games:level-get',
  gamesLevelSet: 'mstudio:games:level-set',
  /** Phase 145 Theme B: a level's commit history (`git log -z` over `levels/<scene>.tmj`) and its content at a commit. */
  gamesLevelHistory: 'mstudio:games:level-history',
  gamesLevelNotesGet: 'mstudio:games:level-notes-get',
  gamesLevelNotesSet: 'mstudio:games:level-notes-set',
  gamesLevelAt: 'mstudio:games:level-at',
  gamesLevelMapAsset: 'mstudio:games:level-map-asset',
  /** A game's `model` asset bytes for the level editor's 3D view (Phase 136 Theme F). */
  gamesLevelModel: 'mstudio:games:level-model',
  /** Prefabs (Phase 139 Theme F): `levels/prefabs/<name>.prefab.json` list, read, write-and-commit, delete-and-commit. */
  gamesLevelPrefabs: 'mstudio:games:level-prefabs',
  gamesLevelPrefabGet: 'mstudio:games:level-prefab-get',
  gamesLevelPrefabSet: 'mstudio:games:level-prefab-set',
  gamesLevelPrefabDelete: 'mstudio:games:level-prefab-delete',
  /** A game image/sprite/tileset/background asset's thumbnail source as a data URL (Phase 139 Theme A). */
  gamesLevelAssetThumb: 'mstudio:games:level-asset-thumb',
  gamesLevelTerrainDetail: 'mstudio:games:level-terrain-detail',
  /** Phase 140 Theme B: run the editor's unsaved level in the runner (in-memory overlay), and drop the overlay. */
  gamesLevelPreview: 'mstudio:games:level-preview',
  gamesLevelPreviewEnd: 'mstudio:games:level-preview-end',
  /** Phase 138 Theme C: the renderer's one-way answer to a main -> renderer level-editor request. */
  gamesLevelEditorReply: 'mstudio:games:level-editor-reply',
  /** Phase 138 Theme C: the renderer's one-way presence — which scene the level editor shows, or null. */
  gamesLevelEditorOpen: 'mstudio:games:level-editor-open',
  gamesGoto: 'mstudio:games:goto',
  /** Phase 140 Theme D: read a running game's live entities once, and (un)subscribe the editor to the 4 Hz poller. */
  gamesEntities: 'mstudio:games:entities',
  gamesEntitiesWatch: 'mstudio:games:entities-watch',
  /** Phase 140 Theme G: switch the running game's debug overlays, and read its nav-mesh for the editor. */
  gamesDebug: 'mstudio:games:debug',
  gamesNavMesh: 'mstudio:games:nav-mesh',
  /** Move a game's runner view into the `game` popout window (Theme B). */
  gamesPopOut: 'mstudio:games:pop-out',
  /** Which game the `game` popout hosts, if any. */
  gamesPopped: 'mstudio:games:popped',
  /** Start an agent (or Ollama) run on a game — commit per changing pass (Theme M). */
  gamesAgentRun: 'mstudio:games:agent-run',
  gamesAgentCancel: 'mstudio:games:agent-cancel',
  /** Undo turn: revert the game's newest agent commit. */
  gamesAgentUndo: 'mstudio:games:agent-undo',
  /** The picker's candidates for one tab, across the registered repos (Theme N). */
  gamesAssetSources: 'mstudio:games:asset-sources',
  /** List the shared asset library's collections and assets (read-only). */
  gamesLibraryList: 'mstudio:games:library-list',
  /** Read one confined library file for preview. */
  gamesLibraryRead: 'mstudio:games:library-read',
  /** Copy a shared-library asset into a game's `assets/` and commit it, recording where it came from. */
  gamesLibraryImport: 'mstudio:games:library-import',
  /** Copy a media item into a game's `assets/` and commit it (Theme N). */
  gamesImportAsset: 'mstudio:games:import-asset',
  /** Check imported assets against their sources, or re-import the changed ones (Theme N). */
  gamesResync: 'mstudio:games:resync',
  /** Play-tests (Theme O): list `playtests/*.json`, and run some or all of them. */
  gamesPlaytests: 'mstudio:games:playtests',
  gamesPlaytestRun: 'mstudio:games:playtest-run',
  /** Export a game as a folder, a zip or one HTML file (Theme P). */
  gamesExport: 'mstudio:games:export',

  // --- media (Phase 99 Theme A) ----------------------------------------------
  // Repo-scoped media store under `<repo>/.midnite/media/<tab>/<project>/`.
  // Every op answers the `GitOpResult` envelope and confines each path to that
  // root (`main/media/media-store.ts`). Themes B–E build on these, not on the
  // generic `fs*` channels.
  mediaProjectList: 'mstudio:media:project-list',
  mediaProjectCreate: 'mstudio:media:project-create',
  mediaProjectRename: 'mstudio:media:project-rename',
  /** To the Trash (`shell.trashItem`), never a permanent delete. */
  mediaProjectRemove: 'mstudio:media:project-remove',
  mediaFileList: 'mstudio:media:file-list',
  mediaFileRead: 'mstudio:media:file-read',
  mediaFileWrite: 'mstudio:media:file-write',
  mediaFileRename: 'mstudio:media:file-rename',
  /** To the Trash, like `mediaProjectRemove`. */
  mediaFileRemove: 'mstudio:media:file-remove',
  /** Reveal a project or file in Finder; `path` omitted reveals the project. */
  mediaReveal: 'mstudio:media:reveal',
  // Images (Theme C) — generation runs in main through `main/media/image/`;
  // keys stay in the secrets vault. Progress streams on `mediaImageProgress`.
  mediaImageProviders: 'mstudio:media:image-providers',
  mediaImageGenerate: 'mstudio:media:image-generate',
  mediaImageCancel: 'mstudio:media:image-cancel',
  // Audio (Theme E) — the `AudioProvider` seam in `main/media/audio/`; its only
  // adapter today is Import (native dialog in main). Progress on `mediaAudioProgress`.
  mediaAudioProviders: 'mstudio:media:audio-providers',
  mediaAudioImport: 'mstudio:media:audio-import',
  // Local generation (MusicGen in a utilityProcess) and its optional Ollama assist.
  mediaAudioGenerate: 'mstudio:media:audio-generate',
  mediaAudioCancel: 'mstudio:media:audio-cancel',
  mediaAudioEngine: 'mstudio:media:audio-engine',
  mediaAudioEngineInstall: 'mstudio:media:audio-engine-install',
  mediaAudioExpand: 'mstudio:media:audio-expand',
  /** Media ▸ SFX, Stable Audio Open Small — see `SfxRequestSchema`. Progress on `mediaSfxProgress`. */
  mediaSfx: 'mstudio:media:sfx',
  /** Media ▸ Animations (Phase 125) — the global clip library; see `AnimationRequestSchema`. */
  mediaAnimation: 'mstudio:media:model-animation',
  /** Science notebooks (Phase 126) — one `op` union; see `ScienceRequestSchema`. */
  science: 'mstudio:science:notebook',
  /** Health logs, foods and plans (Phase 128) — one `op` union; see `HealthRequestSchema`. */
  health: 'mstudio:health:op',
  /** Midnite Git's dashboard and mirror picker (Phase 119 Theme C) — one `op` union; see `ForgeHostRequestSchema`. */
  forgeHost: 'mstudio:forge-host:op',
  /** Simulator scenarios (Phase 127) — one `op` union; see `SimulatorRequestSchema`. */
  simulator: 'mstudio:simulator:scenario',
  /** Double-entry books (Phase 129) — one `op` union; see `LedgerRequestSchema`. */
  ledger: 'mstudio:ledger:op',
  // General MIDI instrument samples (Phase 101 Theme D) — cached per program under `userData`.
  mediaGmStatus: 'mstudio:media:gm-status',
  mediaGmEnsure: 'mstudio:media:gm-ensure',
  mediaGmLoad: 'mstudio:media:gm-load',
  // Music editor (Phase 101 Theme B): songs are <name>.mid + <name>.song.json inside an Audio project; main owns the MIDI I/O.
  mediaMusicList: 'mstudio:media:music-list',
  mediaMusicRead: 'mstudio:media:music-read',
  mediaMusicWrite: 'mstudio:media:music-write',
  mediaMusicImport: 'mstudio:media:music-import',
  mediaMusicDelete: 'mstudio:media:music-delete',
  // Phase 101 Themes J/K: export a song (.mid/WAV/MP3) and hand a rendered reference to Generator.
  mediaMusicExport: 'mstudio:media:music-export',
  mediaMusicSendToGenerator: 'mstudio:media:music-send-to-generator',
  // Music agents (Phase 101 Theme H): an engine writes or refines a song; Antigravity's MCP registration lives in Settings.
  mediaMusicAgentRun: 'mstudio:media:music-agent-run',
  mediaMusicAgentCancel: 'mstudio:media:music-agent-cancel',
  mediaMusicAgy: 'mstudio:media:music-agy',
  // Phase 101 Theme I: the song's chat thread, stored beside it as <name>.chat.json.
  mediaMusicChat: 'mstudio:media:music-chat',
  // Library (Phase 113 Theme R) — the local media library: roots the user picked (the picker runs in main),
  // scans, items, watch progress and settings. Bytes stream on `mstudio-file://library/…`, never over IPC.
  mediaLibraryRoots: 'mstudio:media:library-roots',
  mediaLibraryAddRoot: 'mstudio:media:library-add-root',
  mediaLibraryRemoveRoot: 'mstudio:media:library-remove-root',
  mediaLibraryScan: 'mstudio:media:library-scan',
  mediaLibraryItems: 'mstudio:media:library-items',
  mediaLibraryProgress: 'mstudio:media:library-progress',
  mediaLibraryClearProgress: 'mstudio:media:library-clear-progress',
  mediaLibrarySettingsGet: 'mstudio:media:library-settings-get',
  mediaLibrarySettingsSet: 'mstudio:media:library-settings-set',
  // Library playlists and LAN sharing (Phase 113 Theme R slice 2): the server binds one private address the
  // user picked, only while they have it on; links carry a sharing token; bytes come only through `resolveFile`.
  mediaLibraryPlaylists: 'mstudio:media:library-playlists',
  mediaLibraryPlaylistCreate: 'mstudio:media:library-playlist-create',
  mediaLibraryPlaylistRename: 'mstudio:media:library-playlist-rename',
  mediaLibraryPlaylistSetItems: 'mstudio:media:library-playlist-set-items',
  mediaLibraryPlaylistDelete: 'mstudio:media:library-playlist-delete',
  mediaLibraryLanStatus: 'mstudio:media:library-lan-status',
  mediaLibraryLanStart: 'mstudio:media:library-lan-start',
  mediaLibraryLanStop: 'mstudio:media:library-lan-stop',
  mediaLibraryLanRegenerate: 'mstudio:media:library-lan-regenerate',
  mediaLibraryLanSettingsSet: 'mstudio:media:library-lan-settings-set',
  mediaLibraryLanDetectFfmpeg: 'mstudio:media:library-lan-detect-ffmpeg',
  mediaLibraryLanChooseFfmpeg: 'mstudio:media:library-lan-choose-ffmpeg',
  // Capture (Phase 113 Theme K) — stills, recordings, the shortcut, clipboard history and Send to (`capture.ts`).
  // Every still and stream is for a source the user picked; bytes are served on `mstudio-file://capture/…`.
  // Settings ▸ Permissions: live macOS TCC reads (never prompting), deep links, and a gated `tccutil reset`.
  permissionsStatus: 'mstudio:permissions:status',
  permissionsOpenPane: 'mstudio:permissions:open-pane',
  permissionsReset: 'mstudio:permissions:reset',
  permissionsRelaunch: 'mstudio:permissions:relaunch',
  captureStatus: 'mstudio:capture:status',
  captureRequestPermission: 'mstudio:capture:request-permission',
  captureOpenPermissionSettings: 'mstudio:capture:open-permission-settings',
  captureSources: 'mstudio:capture:sources',
  captureStill: 'mstudio:capture:still',
  captureRegionBegin: 'mstudio:capture:region-begin',
  captureRegionPending: 'mstudio:capture:region-pending',
  captureRegionFinish: 'mstudio:capture:region-finish',
  captureRegionCancel: 'mstudio:capture:region-cancel',
  captureRecordingArm: 'mstudio:capture:recording-arm',
  captureRecordingBegin: 'mstudio:capture:recording-begin',
  captureRecordingChunk: 'mstudio:capture:recording-chunk',
  captureRecordingFinish: 'mstudio:capture:recording-finish',
  captureRecordingAbort: 'mstudio:capture:recording-abort',
  captureList: 'mstudio:capture:list',
  captureDelete: 'mstudio:capture:delete',
  captureReveal: 'mstudio:capture:reveal',
  captureCopy: 'mstudio:capture:copy',
  captureSettingsSet: 'mstudio:capture:settings-set',
  captureClipboardList: 'mstudio:capture:clipboard-list',
  captureClipboardCopy: 'mstudio:capture:clipboard-copy',
  captureClipboardDelete: 'mstudio:capture:clipboard-delete',
  captureClipboardClear: 'mstudio:capture:clipboard-clear',
  captureAttachment: 'mstudio:capture:attachment',
  captureSendToCreator: 'mstudio:capture:send-to-creator',
  // Phase 113 Theme K slice 2: the desktop-wide region overlay (`captureRegionStart` from the app window; the
  // three `captureOverlay*` only from the overlay window, answered for its one-time token), Midnite Capture's
  // "Open in Midnite Studio" and Studio's import of that capture.
  captureRegionStart: 'mstudio:capture:region-start',
  captureOverlayFrame: 'mstudio:capture:overlay-frame',
  captureOverlayConfirm: 'mstudio:capture:overlay-confirm',
  captureOverlayCancel: 'mstudio:capture:overlay-cancel',
  captureOpenInStudio: 'mstudio:capture:open-in-studio',
  captureImport: 'mstudio:capture:import',
  // Models — LLM-authored 3D (`main/media/model/`): provider probe, generate, cancel, save-as. Progress on `mediaModelProgress`.
  mediaModelProviders: 'mstudio:media:model-providers',
  mediaModelGenerate: 'mstudio:media:model-generate',
  mediaModelCancel: 'mstudio:media:model-cancel',
  mediaModelExport: 'mstudio:media:model-export',
  mediaModelSaveEdit: 'mstudio:media:model-save-edit',
  /** The Models library (folders, groups, model.json) — see `ModelLibraryRequestSchema`. */
  mediaModelLibrary: 'mstudio:media:model-library',
  /** Sculpt meshes (Phase 104 Theme A) — `ModelMeshRequestSchema`'s `op` union over `.mesh.bin` + `.ops.jsonl`. */
  mediaModelMesh: 'mstudio:media:model-mesh',
  /** SF3D, the opt-in local image-to-3D tier — see `Sf3dRequestSchema`. Progress on `mediaModelSf3dProgress`. */
  mediaModelSf3d: 'mstudio:media:model-sf3d',
  // Terrain (`main/media/terrain/`, Phase 105): library ops, spec, inputs, build. Progress on `mediaTerrainProgress`.
  mediaTerrainLibrary: 'mstudio:media:terrain-library',
  mediaTerrainGet: 'mstudio:media:terrain-get',
  mediaTerrainSetSpec: 'mstudio:media:terrain-set-spec',
  mediaTerrainSetInput: 'mstudio:media:terrain-set-input',
  mediaTerrainBuild: 'mstudio:media:terrain-build',
  mediaTerrainCancel: 'mstudio:media:terrain-cancel',
  /** Theme F — the land-cover paint override. Answers "not available yet" until it lands. */
  mediaTerrainPaint: 'mstudio:media:terrain-paint',
  /** Theme H — pick the roads colour key. Answers "not available yet" until it lands. */
  mediaTerrainRoadKey: 'mstudio:media:terrain-road-key',
  /** Theme I — the terrain pack. Answers "not available yet" until it lands. */
  mediaTerrainExport: 'mstudio:media:terrain-export',
  // Sprites (`main/media/sprite/`, Phase 106): library ops, spec, reference, generation jobs. Progress on `mediaSpriteProgress`.
  mediaSpriteLibrary: 'mstudio:media:sprite-library',
  mediaSpriteGet: 'mstudio:media:sprite-get',
  mediaSpriteSetSpec: 'mstudio:media:sprite-set-spec',
  mediaSpriteSetReference: 'mstudio:media:sprite-set-reference',
  mediaSpriteGenerate: 'mstudio:media:sprite-generate',
  mediaSpriteCancel: 'mstudio:media:sprite-cancel',
  mediaSpritePatchFrames: 'mstudio:media:sprite-patch-frames',
  /** Theme G — the sprite pack. Answers "not available yet" until it lands. */
  mediaSpriteExport: 'mstudio:media:sprite-export',
  /** Theme J — import a Tiled `.tmj` (tilesets embedded or `.tsj` beside it) as a new map asset. */
  mediaSpriteImportMap: 'mstudio:media:sprite-import-map',
  /** Theme E — the window answers a `mediaSpriteRenderRequest` (within 10 s, or the job fails). */
  mediaSpriteRenderReady: 'mstudio:media:sprite-render-ready',
  /** Theme E — one batch of rendered frames; resolves once main has processed it (the back-pressure). */
  mediaSpriteRenderFrames: 'mstudio:media:sprite-render-frames',
  // Maps (`main/media/map/`, Phase 108): the project file and the tile sources served on `mstudio-tile:`.
  /** `{repoId, project}` → `map.json` (defaults when missing; defaults + `warning` when corrupt). */
  mediaMapGet: 'mstudio:media:map-get',
  /** Shallow-merges a validated patch into `map.json` (the renderer debounces viewport saves). */
  mediaMapSetView: 'mstudio:media:map-set-view',
  /** Which sources are usable — a keyed source learns only *whether* its key is set. */
  mediaMapSources: 'mstudio:media:map-sources',
  /** The tile cache under userData: `status` / `clear` / `set-cap`. */
  mediaMapCache: 'mstudio:media:map-cache',
  /** Capture for Terrain (Theme D): resolves with the result when the run ends; one at a time. */
  mediaMapCapture: 'mstudio:media:map-capture',
  /** `{captureId}` — aborts the running capture and leaves nothing behind. */
  mediaMapCaptureCancel: 'mstudio:media:map-capture-cancel',
  /** `probeBinary('ffmpeg')` — gates every ffmpeg-backed export. */
  mediaFfmpegStatus: 'mstudio:media:ffmpeg-status',
  /** Native save dialog → ffmpeg; resolves when the export ends. Progress on `mediaExportProgress`. */
  mediaExport: 'mstudio:media:export',
  mediaExportCancel: 'mstudio:media:export-cancel',
  /** Docs (Theme B): run one AI edit headless — returns replacement markdown, writes nothing. */
  mediaDocEdit: 'mstudio:media:doc-edit',
  /** Docs (Theme B): save dialog → write md/html, or `printToPDF` the html. No ffmpeg. */
  mediaDocExport: 'mstudio:media:doc-export',

  // --- chats (the Chats page) ------------------------------------------------
  // Conversations with the roster's agent CLIs and local Ollama models, stored
  // main-side (`<userData>/chats/`). A turn's text streams on
  // `EVENT_CHANNELS.chatsEvent`; every op here answers a `GitOpResult`.
  /** Every chat's summary row — filtering and grouping are the renderer's. */
  chatsList: 'mstudio:chats:list',
  /** One whole chat, messages and change sets included (patch text excluded). */
  chatsGet: 'mstudio:chats:get',
  /** An empty chat with its engine/model/mode/repo — the first send names it. */
  chatsCreate: 'mstudio:chats:create',
  /** Rename, pin, or change a chat's engine, model, mode or repo. */
  chatsUpdate: 'mstudio:chats:update',
  /** Delete chats (and their sandboxes and stored patches). Cancels a running turn first. */
  chatsDelete: 'mstudio:chats:delete',
  /** Start a turn — resolves once it has STARTED; text arrives on `chatsEvent`. */
  chatsSend: 'mstudio:chats:send',
  /** Kill the chat's running turn (process group) and settle its message as cancelled. */
  chatsCancel: 'mstudio:chats:cancel',
  /** The parsed `FileDiff` of every file in a change set, for the review modal. */
  chatsChangeDiffs: 'mstudio:chats:change-diffs',
  /**
   * Accept or reject files/hunks of a change set. Accepts are applied to the
   * real checkout as a patch through the per-repo write queue; a patch that no
   * longer applies answers `{ok:false, kind:'conflict'}`.
   */
  chatsResolveChanges: 'mstudio:chats:resolve-changes',
  /** The skills the chat's agent can run, scanned from its skill folders — the composer's `/` picker. */
  chatsSkills: 'mstudio:chats:skills',
  /** The files a chat's agent can reach (repo working tree, or its scratch dir) — the composer's `@` picker. */
  chatsFiles: 'mstudio:chats:files',

  // --- onboarding kit scaffold (Phase 49) -----------------------------------
  // `plan` reads the template tree and the target repo, hashes both sides and
  // classifies every entry — it writes nothing. `apply` writes only the exact
  // paths the renderer is holding an approved plan for, re-hashing each one
  // immediately before writing. Both take a `repoId`, never a raw path: main
  // resolves the checkout through `resolveWorkdir`, same rule as `diag*` above.
  scaffoldPlan: 'mstudio:scaffold:plan',
  scaffoldApply: 'mstudio:scaffold:apply',
  scaffoldInstallUserSkills: 'mstudio:scaffold:install-user-skills',
  // Reads the open repo's `<dir>/skills/*/SKILL.md` frontmatter. Writes nothing.
  scaffoldListRepoSkills: 'mstudio:scaffold:list-repo-skills',
  // The Loops composer's skill suggestions: bundled kit + repo + ~/.claude. Writes nothing.
  scaffoldListKnownSkills: 'mstudio:scaffold:list-known-skills',

  // --- window chrome -------------------------------------------------------
  windowMinimize: 'mstudio:window:minimize',
  windowMaximizeToggle: 'mstudio:window:maximize-toggle',
  windowClose: 'mstudio:window:close',
  windowState: 'mstudio:window:state',
  /** Renderer → main: retint the native window backing to match the theme. */
  windowSetBackground: 'mstudio:window:set-background',
  /**
   * Renderer → main: reload the window. Payload is `hard: boolean` — `false`
   * mirrors a browser's plain refresh (`webContents.reload`), `true` mirrors
   * a hard refresh that bypasses the HTTP cache (`webContents.reloadIgnoringCache`).
   */
  windowReload: 'mstudio:window:reload',
  /**
   * Phase 91 Theme D — the lock screen's authority lives in main, not in renderer state a reload
   * rehydrates to `false`. Renderer → main: the screen is now locked / unlocked (`boolean`).
   * While locked, `windowReload` is refused.
   */
  lockSet: 'mstudio:lock:set',
  /** Renderer → main (invoke): `{ locked, hasPasscode }`, read on mount to hydrate the overlay. */
  lockGet: 'mstudio:lock:get',
  /** Renderer → main (invoke): set (`string`) or clear (`null`) the passcode. Main hashes it with scrypt. */
  lockSetPasscode: 'mstudio:lock:set-passcode',
  /** Renderer → main (invoke): a candidate passcode in, a boolean out. The expected code never leaves main. */
  lockVerify: 'mstudio:lock:verify',
  /**
   * Renderer → main: zoom the HOST window's own renderer (not a browser
   * tab's `WebContentsView` — see `browserZoom` above). Exists because
   * `packages/app` may not import `electron` and so has no legal way to
   * call `webFrame`/`webContents.setZoomLevel` itself; needed once
   * `browser.zoomIn`/`zoomOut`/`zoomReset` (Phase 32 Theme G) claimed
   * `Mod+=`/`Mod+-`/`Mod+0` and the host's own `zoomIn`/`zoomOut`/`resetZoom`
   * menu roles lost their native accelerator to the collision — the menu
   * item's click still zooms the window; this channel is what a keystroke
   * reaches instead, while the browser pane is not the one that owns it.
   */
  windowZoom: 'mstudio:window:zoom',

  // --- multi-window (Phase 55) -----------------------------------------------
  /** Detach a panel role into its own `BrowserWindow`, creating it if needed. */
  windowDetach: 'mstudio:window:detach',
  /** Re-dock a popout's panel back into the main window, closing the popout. */
  windowDock: 'mstudio:window:dock',
  /** Every currently-open window, main included. */
  windowList: 'mstudio:window:list',
  /** Focus (and un-minimize) the window hosting a role, without detaching it. */
  windowFocusRole: 'mstudio:window:focus-role',
  /**
   * Renderer → main, fire-and-forget: rebroadcast a cross-window sync message
   * (Theme E) to every *other* window. The main-process relay is the
   * authoritative transport — `BroadcastChannel` is a same-origin fast path
   * layered on top, and cannot be relied on alone once the packaged app loads
   * renderers from `file://`, where origins can be opaque per window.
   */
  windowRelay: 'mstudio:window:relay',
  /**
   * Renderer → main, fire-and-forget: report which repo this window is
   * currently showing (`ui-store`'s `selectedRepoId`), sent on mount and on
   * every change (Phase 84 Theme D). Main stores it against the sender's
   * `BrowserWindow` id so `listWindows()` can answer honestly instead of the
   * `repoId: null` every `WindowDescriptor` carried before this — the
   * groundwork a later phase's per-repo broadcast scoping builds on.
   */
  windowReportRepo: 'mstudio:window:report-repo',
  /** Subscribe this window to one pty's output — see `pty-service.ts`'s registry. */
  ptySubscribe: 'mstudio:pty:subscribe',
  ptyUnsubscribe: 'mstudio:pty:unsubscribe',

  // --- database (Phase 61) ---------------------------------------------------
  // A DataGrip-style database client. Connections are non-secret except for a
  // transient password on save/test, which `credential-vault.ts` encrypts
  // immediately — see `ConnectionConfig`'s own doc comment for why the shape
  // never carries one. `dbQueryStart`/`dbQueryCancel` mirror `logStart`/
  // `logCancel`: the result streams over `dbQueryBatch`/`dbQueryDone` below
  // rather than returning whole, for the same reason a `SELECT *` log stream
  // does not return whole. `dbGetSchema` and `dbApplyEdit` are contract
  // constants ahead of their consuming views (schema tree, inline edit) —
  // exercisable from a test before either view exists.
  dbListConnections: 'mstudio:db:list-connections',
  dbSaveConnection: 'mstudio:db:save-connection',
  dbDeleteConnection: 'mstudio:db:delete-connection',
  dbTestConnection: 'mstudio:db:test-connection',
  dbGetSchema: 'mstudio:db:get-schema',
  /** Theme H's generated `UPDATE`, parameterised and staleness-checked. */
  dbApplyEdit: 'mstudio:db:apply-edit',
  dbQueryStart: 'mstudio:db:query-start',
  dbQueryCancel: 'mstudio:db:query-cancel',

  // --- crash & error reporting (Phase 65) ----------------------------------
  // `mstudio:report:*`, NOT `mstudio:diag:*` — that prefix already belongs to
  // the per-repo lint runner above, which is a different thing entirely
  // (it runs a binary out of a repository; this writes a line to a log file).
  /**
   * Renderer → main, one-way `send`: a crash the renderer caught.
   *
   * Fire-and-forget on purpose. A crash report has no reply worth waiting for,
   * and the renderer sending it may be seconds from being reloaded by
   * `render-process-gone` — an `invoke` whose promise never settles is one more
   * thing for an already-broken renderer to trip over.
   */
  reportError: 'mstudio:report:error',
  /** Where the log file is, so a user on a support thread can say where it is. */
  reportLogPath: 'mstudio:report:log-path',
  /** The boot line plus the tail of the sink, redacted — one paste-able block. */
  reportBundle: 'mstudio:report:bundle',
  /**
   * Reveal the log in the OS file manager.
   *
   * Takes **no path.** `shellShowItemInFolder` confines its target under a
   * repository root (`fs-handlers.ts`), and a file in `userData` is under no
   * repository; widening that guard to reach it would weaken a check that is
   * correct, to serve a case it was never about. So this channel reveals the
   * one file main already knows, and a channel that accepts no path is a
   * channel with nothing to defend.
   */
  reportReveal: 'mstudio:report:reveal',
  /**
   * File an issue on the app's own public tracker — Phase 93.
   *
   * Extends this same `mstudio:report:*` group rather than a new `mstudio:
   * issues:*` domain: this is bug/feature reporting, always against the fixed
   * `bilo-io/midnite-apps` (`APP_ISSUES_REPO` in `release.ts`), never the
   * per-repo issue creation a future Phase 54 follow-up might add under its
   * own, different, channel prefix.
   */
  reportSubmitIssue: 'mstudio:report:submit-issue',
  /**
   * The report feature's own reads and hand-offs (`packages/features/report`), so a suite app wires
   * one `report` namespace rather than `forge`, `shell` and `clipboard` beside it: `gh`'s readiness,
   * opening a midnite-apps issue page (jailed to that repo's issues — `ReportOpenUrlRequest`), and
   * Copy report.
   */
  reportGhStatus: 'mstudio:report:gh-status',
  reportOpenUrl: 'mstudio:report:open-url',
  reportCopy: 'mstudio:report:copy',

  // --- api client (Phase 66) ---------------------------------------------------
  // A Postman-compatible client. Collections live repo-local, under
  // `.midnite/api/` in the *open* repository — every read/write channel below
  // takes a `repoId`, resolved through the repo registry exactly as
  // `repo-handlers.ts` does, never a raw path. `apiSendRequest` is a single
  // `invoke`, not a stream: the response body is capped before it reaches the
  // renderer, so there is no unbounded payload to chunk the way `dbQueryBatch`
  // chunks a result set. `apiCancelRequest` is still its own channel, keyed by
  // `requestId`, exactly as `DbQueryCancelRequest` is.
  apiListCollections: 'mstudio:api-client:list-collections',
  apiReadCollection: 'mstudio:api-client:read-collection',
  apiSaveCollection: 'mstudio:api-client:save-collection',
  /** Opens the native file picker in main; the renderer never sees a path. */
  apiImportCollection: 'mstudio:api-client:import-collection',
  apiDeleteCollection: 'mstudio:api-client:delete-collection',
  /** Opens the native save dialog in main; writes the identical bytes `apiSaveCollection` would. */
  apiExportCollection: 'mstudio:api-client:export-collection',
  apiSendRequest: 'mstudio:api-client:send-request',
  apiCancelRequest: 'mstudio:api-client:cancel-request',
  /**
   * Opens the native file picker in main for the Body tab's `binary` mode
   * and a `form-data` file-type row (Phase 66 Theme D) — same reasoning as
   * `apiImportCollection`: the renderer never sees a path it did not pick
   * through this dialog. Takes no payload; the picked path (or `null` on
   * cancel) is the whole response.
   */
  apiPickBinaryFile: 'mstudio:api-client:pick-binary-file',

  // --- api client environments (Phase 70 Theme A) -----------------------------
  // One environment per file at `.midnite/api/environments/<slug>.postman_
  // environment.json`, beside `collections/` — same repo, same `repoId`
  // resolution, same shape of four verbs as the group above. `apiSaveEnvironment`
  // is the one with a real decision inside its envelope's success arm (see
  // `SaveEnvironmentOutcomeSchema`): a save that would write a secret into an
  // unprotected repo answers `needs-confirm` rather than writing anything,
  // and the renderer re-sends the identical payload with `confirmed: true`.
  apiListEnvironments: 'mstudio:api-client:list-environments',
  apiReadEnvironment: 'mstudio:api-client:read-environment',
  apiSaveEnvironment: 'mstudio:api-client:save-environment',
  apiDeleteEnvironment: 'mstudio:api-client:delete-environment',

  // --- api client request history (Phase 70 Theme D) --------------------------
  // `.midnite/api/history.local.json`, 200-capped and redacted — see
  // `history.ts`. Recording is not its own channel: `apiSendRequest`'s own
  // handler appends a row after every settled response, since only main ever
  // has the resolved URL and the secret-typed environment values a row's
  // redaction needs. These two are the renderer's read/clear surface.
  apiListHistory: 'mstudio:api-client:list-history',
  apiClearHistory: 'mstudio:api-client:clear-history',

  // --- api client scripts (Phase 70 Theme B) -----------------------------------
  // The sandboxed `pm.*` runner. `apiRunScript` is a plain `handle` — bounded
  // by its own timeout, exactly as `apiSendRequest` is bounded by its
  // transport timeout — even though the sandbox itself runs in a spawned
  // `utilityProcess`, not main (see `script-runner.ts`'s header for why: no
  // Electron APIs and no main-process privileges on the far side of a
  // sandbox escape). `apiSetScriptTrust` is the renderer's only way to
  // persist a collection's consent decision; the marker itself lives in a
  // gitignored sibling `.local.json`, never the collection, so trusting a
  // collection once can never trust it for a teammate who pulls the repo.
  apiRunScript: 'mstudio:api-client:run-script',
  apiSetScriptTrust: 'mstudio:api-client:set-script-trust',

  // --- api client collection runner (Phase 70 Theme C) ------------------------
  // A flat, depth-first walk of a collection's (or one folder's) item tree,
  // calling `sendApiRequest` then `runScript` per request. `apiRunCollection`
  // resolves immediately with `ApiRunStartOutcome` — `started` or
  // `needs-consent`, mirroring `apiRunScript`'s own trust gate, checked once
  // for the whole run rather than per request — and every result streams over
  // `apiRunProgress`/`apiRunDone` below, exactly as `dbQueryStart`'s results
  // stream over `dbQueryBatch`/`dbQueryDone`. `apiCancelRun` is keyed by
  // `runId`, the collection-runner equivalent of `apiCancelRequest`.
  apiRunCollection: 'mstudio:api-client:run-collection',
  apiCancelRun: 'mstudio:api-client:cancel-run',

  // --- MCP server (Phase 57 Themes E, F) --------------------------------------
  // The server itself is a Unix socket (`main/mcp/server.ts`), not `ipcMain` —
  // an MCP caller has no `event.sender` for `handleFromSender` to resolve. These
  // three channels are the Settings page's own read/write of the enable flag
  // and diagnostics, mirroring `videoRootGet`/`videoRootSet`'s shape.
  /** The enable flag plus live status — is it actually listening, and where. */
  mcpGet: 'mstudio:mcp:get',
  /** Turn the server on or off. Persists through `mcp-store.ts` before acting. */
  mcpSet: 'mstudio:mcp:set',
  /** The last 50 tool calls from the in-memory audit ring. Pulled, never pushed. */
  mcpCalls: 'mstudio:mcp:calls',

  // --- the agent audit trail (Phase 121 Theme G) ------------------------------
  /** A window of the durable audit trail, newest first, filtered by kind, session and time. Pulled, never pushed. */
  agentAuditList: 'mstudio:agent-audit:list',
  /** Writes the (filtered) trail as redacted NDJSON to a path the user picks in a main-side save dialog. */
  agentAuditExport: 'mstudio:agent-audit:export',
  /** The user's answer on a tripped-limit notification: resume, stop or raise the limit (Phase 121 Theme F). */
  agentLimitResolve: 'mstudio:agent-limits:resolve',
  /** The MCP servers a repo's agents will load, each with its trust verdict and diff (Phase 121 Theme C). */
  mcpTrustList: 'mstudio:mcp-trust:list',
  /** Approves one server's current config (and observed tools) into the allowlist. */
  mcpTrustApprove: 'mstudio:mcp-trust:approve',

  // --- the companion's grounding (Phase 79 Theme B) ---------------------------
  // Two invoke channels, both read-only, both *composed* in main out of the
  // Phase 57 MCP tools rather than parsing git themselves — the companion lives
  // in the same process, so `dispatchMcpCall` is a function call, not a socket
  // round-trip, and the MCP server does not have to be enabled for either of
  // these to answer (see `main/companion/`).
  /** Where the repo stands right now — branch, ahead/behind, dirty counts, live sessions, open PRs, failing checks. */
  companionSnapshot: 'mstudio:companion:snapshot',
  /** What landed since the companion last greeted this repo, and what is still in flight. */
  companionDigest: 'mstudio:companion:digest',
  /**
   * One headless question to the installed agent CLI (Phase 79 Theme E).
   *
   * The companion's ONE route to a model, and it is the same CLI the app
   * already launches in a pty — `runProcess` in print mode (Decision 9), never
   * an SDK and never an API key. Two jobs ride the one channel: routing a
   * sentence the keyword grammar did not recognise, and summarising an agent's
   * answer for speech. Both are constrained to `CompanionAskReplySchema`'s
   * JSON and re-validated on arrival, because a CLI's stdout is exactly the
   * input that must not be trusted to be the shape it was asked for.
   *
   * Answers with a `GitOpResult` envelope rather than a bare value: "no CLI is
   * installed" is a normal outcome the script has a line for, not an
   * exception.
   */
  companionAsk: 'mstudio:companion:ask',
  /**
   * The renderer's one-way reply to `EVENT_CHANNELS.companionUiRequest`
   * (Phase 81 Theme F) — `{ id, result: GitOpResult<CompanionUiResultValue> }`,
   * resolving `ui-bridge.ts`'s pending promise for that `id`. `ipcRenderer.send`,
   * not `invoke`: the answer main is waiting on is the promise itself, not a
   * second return value.
   */
  companionUiReply: 'mstudio:companion:ui-reply',

  // --- the companion's voice (Phase 79 Theme F; local engine Phase 80 Theme C) -
  // Speech *in* needs all four below, because the recogniser is a paid cloud
  // endpoint and its key must never reach the renderer: the blob crosses here,
  // the request is made in main with a key `safeStorage` decrypted on the way
  // past, and only the text comes back. Speech *out* used to need no channel
  // at all — `speechSynthesis` is a renderer API and the OS voices are already
  // there — but that stopped being true the moment a second engine
  // (`kokoro-js`, née `sherpa-onnx-node`, a native module) became the
  // preferred voice: it can only run in main, so `companionTtsSynthesize`
  // carries text in and synthesized audio out. `speechSynthesis` itself is
  // still called directly from the renderer as the fail-soft fallback when
  // the channel below errors.
  /**
   * Text in, one WAV clip out — the local voice engine (originally Phase 80
   * Theme C on `sherpa-onnx-node`; now `kokoro-js`/Kokoro-82M).
   *
   * The engine (a native module underneath, same category as `node-pty`)
   * loads a voice lazily on first call and never in the renderer, per
   * `packages/app`'s JS-budget guardrail. Answers `GitOpResult` rather than a
   * bare value, following `companionTranscribe`'s precedent exactly: "the
   * model failed to load" and "synthesis failed" are normal outcomes the
   * renderer falls back to `speechSynthesis` for, not exceptions.
   *
   * The audio comes back as a `Uint8Array` WAV, structured-cloned exactly as
   * `companionTranscribe`'s input and `pty:data` already are — no channel
   * here re-encodes to base64.
   */
  companionTtsSynthesize: 'mstudio:companion:tts-synthesize',
  /**
   * Which engine is actually speaking right now, and why it fell back if it
   * has (Phase 80 Theme C follow-up — the local voice engaged invisibly, with
   * no status, no download indicator and no diagnosis when it silently used
   * `speechSynthesis` instead).
   *
   * Read-only and side-effecting only in the specific sense that the first
   * call (or one with `retry: true`) kicks off `ensureVoice()` in
   * `tts.ts` if the voice isn't on disk yet — so opening Settings ▸ Companion
   * ▸ Voice is what starts the one-time ~77 MB download, not the first
   * utterance. `synthesizeSpeech`'s three failure modes (native module
   * missing, download failed, synthesis threw) are surfaced verbatim rather
   * than collapsed into one generic "unavailable".
   */
  companionTtsStatus: 'mstudio:companion:tts-status',
  /**
   * Drop whatever the local voice engine has queued but not yet started
   * synthesizing — Ad Hoc: the engine swap to a `utilityProcess` worker
   * (`tts-broker.ts`) means an interrupt (Escape, a click, a new utterance)
   * now has something worth cancelling in main rather than just aborting the
   * renderer's own queue. One-way (`ipcRenderer.send`/`handleSend`), not
   * `handleOp`: there is nothing to answer — `speaker.ts`'s
   * `createLocalSpeaker.cancel()` fires this alongside its existing
   * `AudioBufferSourceNode.stop()` and local-queue clear, and moves on. A job
   * already dispatched to the worker (mid-`generate()`) cannot be aborted —
   * ONNX inference exposes no cooperative cancellation — so this drops only
   * what has not started; the renderer's own `active !== item` guard already
   * discards a stale reply for one that had.
   */
  companionTtsCancel: 'mstudio:companion:tts-cancel',
  /**
   * Settings' "Reload local engine" control (Ad Hoc: recover from a crashed
   * worker without restarting the app) — tears down the `tts-broker.ts`
   * worker if one is running (a crashed one, a wedged one, or a healthy one
   * the user just wants a fresh process for after changing the voice),
   * forks a new one, and answers with that fresh worker's own
   * `companionTtsStatus` value, never a separate vocabulary: a caller that
   * already renders `CompanionTtsStatusResponse` has one shape to branch on
   * for "did the reload actually leave the engine ready", not two. Always
   * `{ok:true}`, exactly like `companionTtsStatus` — a reload that leaves
   * the engine `'failed'` is a normal outcome the UI renders, not an IPC
   * failure.
   */
  companionTtsReload: 'mstudio:companion:tts-reload',
  /**
   * Whether the local voice's model is on disk (Phase 109 Theme F) — the
   * voice audition's "local or system voices?" check. Read off disk in main,
   * never by asking the worker, which would start the download a check only
   * asked about. Always `{ok:true}`.
   */
  companionTtsModelOnDisk: 'mstudio:companion:tts-model-on-disk',
  /**
   * One utterance in, its transcript out.
   *
   * The audio is a `Uint8Array`, structured-cloned exactly as `pty:data` and
   * `sessions:transcript` are — base64 would cost a third more wire and two
   * copies for a payload that is already megabytes at the cap.
   */
  companionTranscribe: 'mstudio:companion:transcribe',
  /**
   * Which providers have a key stored, and whether `safeStorage` works here.
   *
   * A read, so the Settings page can render "configured" on mount without
   * spending a network round-trip (or a cent) on {@link companionSttTest}.
   */
  companionSttStatus: 'mstudio:companion:stt-status',
  /** Store or clear a provider's key. An empty string clears it. */
  companionSttSet: 'mstudio:companion:stt-credential-set',
  /** Run a one-second silent clip through the provider and report the round-trip. */
  companionSttTest: 'mstudio:companion:stt-credential-test',

  // --- secrets (Phase 76 Theme D) -------------------------------------------
  /** Read one enum-keyed secret from main's `safeStorage` vault. */
  secretsGet: 'mstudio:secrets:get',
  /** Write or clear one enum-keyed secret — never crosses back to the renderer on read. */
  secretsSet: 'mstudio:secrets:set',
  /**
   * Whether a secret is set, without ever returning it (Phase 96 Theme F).
   * `secretsGet` already exists and DOES return the plaintext value — that
   * is fine for `finance.twelveData` (the renderer calls the finance API
   * directly), but `ollama.apiKey` must never cross the bridge at all, so
   * its Settings page calls this instead of `secretsGet`.
   */
  secretsHas: 'mstudio:secrets:has',

  // --- vault grants (Phase 113 Theme J slice 2) -----------------------------
  /** Which apps may read which vault namespaces/entries — names only, never a value. */
  vaultGrantsList: 'mstudio:vault:grants:list',
  /** Grant an app a namespace (every entry, or the named ones). Studio and Vault need none. */
  vaultGrantSet: 'mstudio:vault:grants:set',
  /** Take a grant back — one namespace, or every grant the app holds. */
  vaultGrantRevoke: 'mstudio:vault:grants:revoke',
  /** Which apps have paired with the vault host, and any pairing conflict — names and times, never a key. */
  vaultPairingsList: 'mstudio:vault:pairings:list',
  /** Clear one app's pairing (user-initiated, the only way to re-pair): its next hello binds afresh. */
  vaultPairingUnpair: 'mstudio:vault:pairings:unpair',

  // --- vault lock, audit & breach (Phase 118) -------------------------------
  vaultLockStatus: 'mstudio:vault:lock:status',
  vaultLock: 'mstudio:vault:lock:lock',
  vaultUnlock: 'mstudio:vault:lock:unlock',
  vaultAuditList: 'mstudio:vault:audit:list',
  vaultAuditVerify: 'mstudio:vault:audit:verify',
  vaultAuditExport: 'mstudio:vault:audit:export',
  vaultBreachCheck: 'mstudio:vault:breach:check',
  /** Reveal a secret once over a dedicated short-lived channel (Phase 118 Theme C). */
  vaultRevealOnce: 'mstudio:vault:reveal-once',
  /** Copy a secret directly to clipboard with SHA-256 auto-clear timer (Phase 118 Theme C). */
  vaultCopyOnce: 'mstudio:vault:copy-once',
  // --- vault secret scanning & hooks (Phase 118 Theme F) --------------------
  vaultScanHistory: 'mstudio:vault:scan:history',
  vaultHookStatus: 'mstudio:vault:hook:status',
  vaultHookInstall: 'mstudio:vault:hook:install',
  vaultHookUninstall: 'mstudio:vault:hook:uninstall',
  // --- vault encrypted export & import (Phase 118 Theme G) -------------------
  vaultExport: 'mstudio:vault:export',
  vaultImportPreview: 'mstudio:vault:import:preview',
  vaultImport: 'mstudio:vault:import',
  vaultPickExportPath: 'mstudio:vault:pick:export-path',
  vaultPickImportPath: 'mstudio:vault:pick:import-path',

  // --- finance proxy (Phase 76 Theme D) -------------------------------------
  /** Search crypto/stock symbols — provider fetches run in main. */
  financeSearch: 'mstudio:finance:search',
  /** Live quote for one asset — Twelve Data key stays in main. */
  financeQuote: 'mstudio:finance:quote',
  /** Seven-day history for one asset. */
  financeHistory: 'mstudio:finance:history',

  // --- markets: the Finance dashboard ----------------------------------------
  // Key-free public data, fetched in main only. Every price is USD; the
  // renderer converts through `marketsRates`.
  /** OHLC candles for a batch of assets over one timescale. */
  marketsSeries: 'mstudio:markets:series',
  /** Latest USD price for a batch of assets. */
  marketsQuotes: 'mstudio:markets:quotes',
  /** Stock/ETF/crypto symbol autocomplete. */
  marketsSearch: 'mstudio:markets:search',
  /** The USD-base exchange-rate table, refreshed hourly in main. */
  marketsRates: 'mstudio:markets:rates',
  /** The simulated portfolio: balances, holdings, transaction log, watchlist. */
  marketsPortfolioGet: 'mstudio:markets:portfolio-get',
  /** Apply one deposit / withdraw / buy / sell / watch to the portfolio. */
  marketsPortfolioApply: 'mstudio:markets:portfolio-apply',
  /** Headlines from RSS feeds and Google News searches. */
  marketsNews: 'mstudio:markets:news',

  // --- finance accounts: read-only brokerage and exchange connectors (Phase 113 Theme P slice 2) ---
  // No channel here places, amends or cancels an order, withdraws or transfers; no response carries a credential.
  /** The connectors the add form offers, and the saved accounts' non-secret metadata. */
  financeAccountsList: 'mstudio:finance:accounts-list',
  /** Check a credential set against its provider without saving it. Values never answer back. */
  financeAccountTest: 'mstudio:finance:account-test',
  /** Verify, then save an account; its credential goes into the vault, write-only. */
  financeAccountAdd: 'mstudio:finance:account-add',
  /** Forget an account and delete its stored credential. */
  financeAccountRemove: 'mstudio:finance:account-remove',
  /** Balances, positions, allocation and performance for every account (or one), cached with a TTL. */
  financeAccountSnapshots: 'mstudio:finance:account-snapshots',

  // --- knowledge (Phase 87) ---------------------------------------------------
  // The Knowledge view's read-only surface over `graphify-out/graph.json`. The
  // app never runs graphify (phase doc, Decision 4) — every channel below only
  // ever reads a file that is already on disk or answers from an in-memory
  // cache built from it. `knowledgeGetGraph` resolves once the graph is fully
  // laid out (from Theme A's cache, or after a cold ForceAtlas2 pass in a
  // worker thread) — see `EVENT_CHANNELS.knowledgeLayoutProgress` for what
  // fills the gap while a cold pass runs. `knowledgeGetNodeDetail` is the
  // click-to-open fetch: the lean graph never carries `source_file`/
  // `source_location` for all 14,881 nodes, so one node's detail is its own
  // round trip, by id, on demand.
  /** The active repo's lean, laid-out graph — nodes, links, positions, `built_at_commit`. */
  knowledgeGetGraph: 'mstudio:knowledge:get-graph',
  /** One node's `source_file`/`source_location`, fetched by id for a click-to-open. */
  knowledgeGetNodeDetail: 'mstudio:knowledge:get-node-detail',
  /**
   * Theme F's own channel: a `stat`, not a read, of whether the active repo has
   * a `graphify-out/graph.json` at all. Deliberately separate from
   * `knowledgeGetGraph` — that call parses the file and, on a cold cache, runs
   * a multi-second ForceAtlas2 pass, which must never fire just from a rail
   * row asking "should I grey myself out" every time the selected repo
   * changes.
   */
  knowledgeCheckGraph: 'mstudio:knowledge:check-graph',

  // --- security findings ---------------------------------------------------
  /** List security findings with optional filters (Phase 120 Theme A). */
  securityFindingsList: 'mstudio:security:findings-list',
  /** Update the status of a security finding (Phase 120 Theme A). */
  securityFindingsSetStatus: 'mstudio:security:findings-set-status',
  /** Perform a remediation action on a security finding (Phase 120 Theme A & H). */
  securityFindingsAct: 'mstudio:security:findings-act',
  /** What a remediation action would touch, computed now, for its blast-radius confirm (Phase 120 Theme H). */
  securityFindingsActPreview: 'mstudio:security:findings-act-preview',

  // --- vanguard sensor host + settings (Phase 120 Theme B) ---------------------
  /** Every registered sensor's state, for the Sensors tab. */
  vanguardSensors: 'mstudio:vanguard:sensors',
  /** Run one sensor now. */
  vanguardSensorRun: 'mstudio:vanguard:sensor-run',
  /** Run a Guard sweep now (Phase 122 Theme H): the tab's Sweep now button and the `guard.sweep` command. */
  guardSweepNow: 'mstudio:guard:sweep-now',
  /** Forget every visited origin kept for the Guard sites check (Phase 122 Theme E): Settings ▸ Browser's Clear button. */
  guardClearBrowserHistory: 'mstudio:guard:clear-browser-history',
  /** Read the persisted Vanguard settings. */
  vanguardSettingsGet: 'mstudio:vanguard:settings-get',
  /** Merge a partial update into the persisted Vanguard settings. */
  vanguardSettingsSet: 'mstudio:vanguard:settings-set',
  /** The view was opened: in Studio this is what lets the enabled sensors start. */
  vanguardViewOpened: 'mstudio:vanguard:view-opened',
  /** Reveal the quarantine folder in the OS file manager. */
  vanguardOpenQuarantine: 'mstudio:vanguard:open-quarantine',
  /** The modal's answer to an auto-paused agent session: resume or kill (Phase 120 Theme G). */
  vanguardAgentPauseResolve: 'mstudio:vanguard:agent-pause-resolve',
  /** The network sensor's last snapshot of outbound connections, for the Network tab (Phase 120 Theme E). */
  vanguardConnections: 'mstudio:vanguard:connections',
  /** Which malware scan engines are installed, and the last scan (Phase 120 Theme F). */
  vanguardMalwareStatus: 'mstudio:vanguard:malware-status',
  /** Run one on-demand malware scan (downloads, a repo, a folder, or the home folder). */
  vanguardMalwareScan: 'mstudio:vanguard:malware-scan',
  /** Stop the malware scan that is running; findings already found are kept. */
  vanguardMalwareScanCancel: 'mstudio:vanguard:malware-scan-cancel',
  /** The quarantine list and the response actions this app cannot run (Phase 120 Theme H). */
  vanguardResponseState: 'mstudio:vanguard:response-state',
  /** Current cached or freshly fetched global cyberattack map snapshot. */
  vanguardCyberThreatsGet: 'mstudio:vanguard:cyber-threats-get',
  /** Force-refresh the global cyberattack map feeds from main. */
  vanguardCyberThreatsRefresh: 'mstudio:vanguard:cyber-threats-refresh',
  // --- the tool-call policy (Phase 121 Theme B) --------------------------------
  /** The user's answer on an approval card: approve once, approve for this session, or deny. */
  toolApprovalAnswer: 'mstudio:tool-approval:answer',
  /** Hook script path and snippet template for CLI PreToolUse configuration in Setup wizard. */
  toolApprovalHookInfo: 'mstudio:tool-approval:hook-info',
  /** Whether sandbox-exec is usable here and whether new sessions are confined (Phase 121 Theme E). */
  confinementStatus: 'mstudio:security:confinement-status',
  // --- suite-prefs (Phase 123 Theme L.1) --------------------------------------
  /** The suite-wide preferences file, every group defaulted, plus which groups it actually holds. */
  suitePrefsGet: 'mstudio:suite-prefs:get',
  /** Replace one group (`{ key, value }`, validated against that key's schema). */
  suitePrefsSet: 'mstudio:suite-prefs:set',
  // --- suite-link (retired-link landing) --------------------------------------
  /** The landing a launcher link asked for, once (`SuiteLinkLanding | null`): a cold start's renderer takes what arrived before it mounted. */
  suiteLinkTake: 'mstudio:suite-link:take',
  /** The suite app's own release notes (Phase 131 Theme E): main answers for itself, so the request names no app or version. */
  suiteReleaseNotes: 'mstudio:suite:release-notes',
  /** Read-only repository list from the shared runtime directory for suite app titlebar breadcrumbs. */
  suiteReposList: 'mstudio:suite:repos-list',
  // --- startup (Phase 130 Theme B) --------------------------------------------
  /** Midnite Startup's one channel: a `StartupRequest` (`op` union) in, a `StartupResult` out. */
  startup: 'mstudio:startup:op',

  // --- local CI with act (Phase 119 Theme D) ------------------------------------
  /** Is `act` installed (path, version) and is a container runtime up. */
  actStatus: 'mstudio:act:status',
  /** A repo's `.github/workflows` files and their jobs. */
  actWorkflows: 'mstudio:act:workflows',
  /** Run one job with `act`; resolves with the final result, log lines arrive on `EVENT_CHANNELS.actLog`. */
  actRun: 'mstudio:act:run',
  /** Kill a run's child process. */
  actCancel: 'mstudio:act:cancel',
} as const;

/** One-way pushes from main → renderer (`webContents.send`). */
export const EVENT_CHANNELS = {
  /** A batch of laid-out graph rows for an in-flight log stream. */
  logBatch: 'mstudio:log:batch',
  /** The log stream finished (or was cancelled). */
  logDone: 'mstudio:log:done',
  /** A batch of search hits (commits or content) for an in-flight search stream. */
  searchBatch: 'mstudio:search:batch',
  /** The search stream finished (or was cancelled / truncated). */
  searchDone: 'mstudio:search:done',
  /** Something changed on disk — see WatchEvent.kind. */

  watchEvent: 'mstudio:watch:event',
  /** Raw pty output, as a Uint8Array (structured clone — never base64). */
  ptyData: 'mstudio:pty:data',
  ptyExit: 'mstudio:pty:exit',
  /**
   * What is actually running inside a pty changed — an agent started or quit.
   *
   * An event rather than a request because the renderer has no way to know when
   * to ask: `$ codex` typed into a plain shell is indistinguishable from any
   * other keystroke until the process exists. Emitted only on a *change*, so an
   * idle terminal produces no traffic at all.
   */
  ptyAgentChanged: 'mstudio:pty:agent-changed',
  /**
   * The shell's foreground process changed — a command started or finished.
   *
   * `command: null` means the shell is back at a bare prompt with nothing in
   * the foreground; a non-null value is held by the renderer until the next
   * change, so a session's auto-name survives the command finishing.
   *
   * Not an edge: besides changes, it is sent after every probe that finds the shell at its prompt
   * (`atPrompt`), and to every window subscribed to the pty.
   */
  ptyCommandChanged: 'mstudio:pty:command-changed',
  /**
   * A live pty's guessed activity changed — thinking, waiting, idle, or `null`
   * for "the detector has nothing to say" (no marker set, or disabled).
   *
   * Emitted from main's single `ptyData` send site rather than from the
   * renderer, so the status bar's agent count stays right while the terminal
   * panel is collapsed and every `TerminalView` is unmounted.
   */
  ptyActivity: 'mstudio:pty:activity',
  /** Window maximized/fullscreen state changed, for the frameless TitleBar. */
  windowStateChanged: 'mstudio:window:state-changed',
  /** A native-menu item fired — carries a CommandId, dispatched like a keybinding. */
  menuCommand: 'mstudio:menu:command',
  /**
   * Main → renderer: open the report dialog — the Help ▸ Report an Issue… item of an app with no
   * command palette (`reportIssueMenuItem`, the report feature). Studio routes the same click
   * through `menuCommand` as `app.reportIssue` instead.
   */
  reportOpen: 'mstudio:report:open',
  /**
   * The tree's first main→renderer request (Phase 81 Theme F) —
   * `{ id, action: CompanionUiAction }`, sent only to `getMainWindow()`
   * (`main/companion/ui-bridge.ts`) and answered one-way over
   * `CHANNELS.companionUiReply`. Every other channel in this section is a
   * push with no reply; this is the one exception, and it exists because an
   * agent asking `ui.navigate`/`ui.command` to do something needs to learn
   * whether it actually happened.
   */
  companionUiRequest: 'mstudio:companion:ui-request',
  /** stdout/stderr chunks from an in-flight Claude CLI update. */
  agentClaudeUpdateData: 'mstudio:agent:claude-update-data',
  /** The install probe's state or results changed — see `AgentStatusEvent`. */
  agentStatus: 'mstudio:agent:status',
  /**
   * One reading of CPU/RAM/GPU/disk. A metric the machine cannot report is
   * OMITTED from the payload rather than sent as zero — see MetricSample.
   */
  metricsSample: 'mstudio:metrics:sample',
  /** Live stdout/stderr chunks from an in-flight suite run — `{runId, chunk}`. */
  testsOutput: 'mstudio:tests:output',
  /** A run finished (or was cancelled) — `{runId, suiteId, result}`. */
  testsResult: 'mstudio:tests:result',
  /** A discriminated-union chrome event for one browser tab — see BrowserEventSchema. */
  browserEvent: 'mstudio:browser:event',
  /**
   * A loop run record changed in main — started, stopped, or finalised off a
   * pty exit. Carries nothing: the history list re-fetches `loopRunsList`,
   * which is tiny (capped) and saves inventing a second shape for one row.
   */
  loopRunsChanged: 'mstudio:loop-runs:changed',
  /** Phase 94 C: main asks the session host to start one driver iteration — a `LoopDriverIterationEvent`. */
  loopDriverIteration: 'mstudio:loops:driver:iteration',
  /** Phase 94 C: an armed loop's driver state changed. A ping; the consumer re-fetches `loopDriverState`. */
  loopDriverChanged: 'mstudio:loops:driver:changed',
  /** Phase 94 D: any of the four run ledgers changed. A ping; the consumer re-fetches `runsList`. */
  runsChanged: 'mstudio:runs:changed',
  /**
   * A workflow run advanced — started, a node settled, cancelled, finished.
   * Carries nothing, exactly as `loopRunsChanged` does: the consumer re-fetches
   * the one run it is looking at. A per-node payload would need an ordering
   * guarantee and a reconciliation story in the renderer; a ping plus a
   * re-fetch needs neither.
   */
  workflowRunChanged: 'mstudio:workflow:run-changed',
  /**
   * An `agent`/`script` workflow node (Phase 95 Theme J) started a real
   * terminal session — main creates the `TerminalSession` and its pty
   * directly (the engine runs in main already), so there is no
   * `terminal:save`/`pty:create` round trip from the renderer to hang this
   * off; the renderer instead adopts the session this event hands it
   * (`use-workflow-node-sessions.ts`), exactly as `hydrate()` adopts a
   * restored one, then follows its `ptyData`/`ptyExit` like any other.
   */
  workflowNodeSessionStarted: 'mstudio:workflow:node-session-started',
  /** Main opened a read-only output tab: adopt it and bring it into view. */
  terminalOutputOpened: 'mstudio:terminal:output-opened',
  /** Text for one output tab, with the offset it starts at so a snapshot and a live chunk never overlap. */
  terminalOutputData: 'mstudio:terminal:output-data',
  /** The run behind an output tab ended. The tab stays readable. */
  terminalOutputEnded: 'mstudio:terminal:output-ended',
  /** A studio's status changed — see `VideoStudioChangedEventSchema`. */
  videoStudioChanged: 'mstudio:video:studio-changed',
  /** A render's status/progress advanced — see `VideoRenderProgressEventSchema`. */
  videoRenderProgress: 'mstudio:video:render-progress',
  /** The games on disk changed — see `GamesChangedPayload`. */
  gamesChanged: 'mstudio:games:changed',
  /** Phase 138 Theme C: main asks the open level editor something — see `GamesLevelEditorRequestPayload`. */
  gamesLevelEditorRequest: 'mstudio:games:level-editor-request',
  /** A game run's lifecycle state changed — see `GameRunStatePayload`. */
  gamesRunState: 'mstudio:games:run-state',
  /** Phase 140 Theme D: a running game's entity snapshot, while the editor watches — see `GameEntityStatePayload`. */
  gamesEntityState: 'mstudio:games:entity-state',
  /** A batch of a run's console entries — see `GameConsolePayload`. */
  gamesConsole: 'mstudio:games:console',
  /** `game_open` (an agent over MCP) asked the window to show a game — see `GamesOpenPayload`. */
  gamesOpen: 'mstudio:games:open',
  /** The popped-out game changed — see `GamesPopStatePayload`. */
  gamesPopState: 'mstudio:games:pop-state',
  /** A game agent run advanced — see `GamesAgentProgressPayload`. */
  gamesAgentProgress: 'mstudio:games:agent-progress',
  /** A repo's media store changed on disk — see `MediaChangedEventSchema`. */
  mediaChanged: 'mstudio:media:changed',
  /** The media library's roots, items, progress or settings changed — see `LibraryChangedSchema`. */
  mediaLibraryChanged: 'mstudio:media:library-changed',
  /** A library scan advanced — see `LibraryScanProgressSchema`. */
  mediaLibraryScanProgress: 'mstudio:media:library-scan-progress',
  /** Captures, the clipboard history, settings or permission changed, or the shortcut fired — see `CaptureChangedSchema`. */
  captureChanged: 'mstudio:capture:changed',
  /** An image generation's progress — see `ImageGenerateProgressEventSchema`. */
  mediaImageProgress: 'mstudio:media:image-progress',
  /** An audio import advanced — see `AudioProgressEventSchema`. */
  mediaAudioProgress: 'mstudio:media:audio-progress',
  /** The local audio model is downloading or loading — see `AudioEngineProgressSchema`. */
  mediaAudioEngineProgress: 'mstudio:media:audio-engine-progress',
  /** The Stable Audio Open Small install or a generation advanced — see `SfxProgressEventSchema`. */
  mediaSfxProgress: 'mstudio:media:sfx-progress',
  /** The animation library changed — see `AnimationChangedEventSchema`. */
  mediaAnimationChanged: 'mstudio:media:model-animation-changed',
  /** A bulk animation import advanced — see `AnimationProgressEventSchema`. */
  mediaAnimationProgress: 'mstudio:media:model-animation-progress',
  /** A book's revision moved (Phase 129) — see `LedgerChangedPayloadSchema`. */
  ledgerChanged: 'mstudio:ledger:changed',
  /** A General MIDI sample set is downloading — see `GmProgressSchema`. */
  mediaGmProgress: 'mstudio:media:gm-progress',
  /** A 3D model generation advanced — see `ModelGenerateProgressEventSchema`. */
  mediaModelProgress: 'mstudio:media:model-progress',
  /** An agent edited a model (in-app iterative run or an MCP session) — see `ModelChangedEventSchema`. */
  mediaModelChanged: 'mstudio:media:model-changed',
  /** `model_open` asked the window to show a model — see `ModelOpenEventSchema`. */
  mediaModelOpen: 'mstudio:media:model-open',
  /** The SF3D install or a generation advanced — see `Sf3dProgressEventSchema`. */
  mediaModelSf3dProgress: 'mstudio:media:model-sf3d-progress',
  /** A terrain build advanced — see `TerrainProgressEventSchema`. */
  mediaTerrainProgress: 'mstudio:media:terrain-progress',
  /** A terrain's spec or build changed (revision bump) — see `TerrainChangedEventSchema`. */
  mediaTerrainChanged: 'mstudio:media:terrain-changed',
  /** `terrain_open` (Theme J) asked the window to show a terrain — see `TerrainOpenEventSchema`. */
  mediaTerrainOpen: 'mstudio:media:terrain-open',
  /** A map capture advanced — see `MapCaptureProgressEventSchema`. */
  mediaMapCaptureProgress: 'mstudio:media:map-capture-progress',
  /** An agent edited a song (an engine's run or an MCP session) — see `MusicChangedEventSchema`. */
  mediaMusicChanged: 'mstudio:media:music-changed',
  /** `music_open` asked the window to show a song — see `MusicOpenEventSchema`. */
  mediaMusicOpen: 'mstudio:media:music-open',
  /** A music agent run advanced — see `MusicAgentProgressEventSchema`. */
  mediaMusicAgentProgress: 'mstudio:media:music-agent-progress',
  /** `map_goto` (Phase 108 Theme I) asked the window to fly the map somewhere — see `MapOpenEventSchema`. */
  mediaMapOpen: 'mstudio:media:map-open',
  /** A sprite job advanced — see `SpriteProgressEventSchema`. */
  mediaSpriteProgress: 'mstudio:media:sprite-progress',
  /** A sprite asset's spec, frames or job state changed (revision bump) — see `SpriteChangedEventSchema`. */
  mediaSpriteChanged: 'mstudio:media:sprite-changed',
  /** `sprite_open` (Theme K) asked the window to show an asset — see `SpriteOpenEventSchema`. */
  mediaSpriteOpen: 'mstudio:media:sprite-open',
  /** Main asks the window to render a Models character into frames (Theme E) — see `SpriteRenderRequestEventSchema`. */
  mediaSpriteRenderRequest: 'mstudio:media:sprite-render-request',
  /** A chat turn's text or state advanced — see `ChatEventSchema`. */
  chatsEvent: 'mstudio:chats:event',
  /** One output line of an in-flight local `act` run - see `ActLogEventSchema`. */
  actLog: 'mstudio:act:log',
  /** An export advanced — see `MediaExportProgressEventSchema`. */
  mediaExportProgress: 'mstudio:media:export-progress',
  /** Smart Scan's walk advanced — `{done, total}` — see `OptimizerScanProgressEventSchema`. */
  optimizerScanProgress: 'mstudio:optimizer:scan-progress',
  /** The system-cache walk advanced — its own event, its own single-flight controller. */
  optimizerSystemScanProgress: 'mstudio:optimizer:system-scan-progress',
  /** Free RAM asks the renderer to drop its in-memory resource caches (the preload runs `webFrame.clearCache()`). Phase 148 C. */
  optimizerClearRendererCache: 'mstudio:optimizer:clear-renderer-cache',
  updateState: 'mstudio:update:state',
  deepLink: 'mstudio:protocol:deep-link',
  /**
   * The open-window list changed — a popout was created, closed, or re-docked.
   * Its own name rather than `windowStateChanged`, which already means
   * maximize/fullscreen/focus for the frameless `<TitleBar>` and has three
   * live consumers keyed on that shape.
   */
  windowsChanged: 'mstudio:window:windows-changed',
  /** A `windowRelay` message rebroadcast to every window except its origin. */
  windowRelayed: 'mstudio:window:relayed',

  /**
   * A forge poll changed something for `{repoId, kind}` (Phase 84 Theme C) —
   * carries no payload beyond the ping, exactly like `loopRunsChanged`: the
   * subscriber re-fetches the listing it already holds. Sent only to windows
   * subscribed to that key, via `broadcastToWindowsOnRepo`.
   */
  forgeChanged: 'mstudio:forge:changed',
  /**
   * One background sync source's health for a repo changed (Phase 84 Themes
   * B/C) — a failure, a recovery, or a backoff window opening or closing.
   * Feeds Theme I's liveness dot and its popover; sent only to windows
   * showing `repoId`, via `broadcastToWindowsOnRepo`.
   */
  syncStatus: 'mstudio:sync:status',

  /** A batch of rows for an in-flight query stream — mirrors `logBatch`. */
  dbQueryBatch: 'mstudio:db:query-batch',
  /** The query stream finished (or was cancelled) — mirrors `logDone`. */
  dbQueryDone: 'mstudio:db:query-done',

  /** One request leaf's just-settled result, during an in-flight collection
   *  run (Phase 70 Theme C) — mirrors `dbQueryBatch`. */
  apiRunProgress: 'mstudio:api-client:run-progress',
  /** The run finished (or was aborted) — carries the whole `ApiRunSummary`,
   *  mirroring `dbQueryDone`. */
  apiRunDone: 'mstudio:api-client:run-done',

  /**
   * A pull's progress advanced (or finished/failed/was cancelled), keyed by
   * the `pullId` `ollamaPull` returned — see `OllamaPullProgressEventSchema`.
   * Coalesced in the pull queue to roughly 10 events/s per pull.
   */
  ollamaPullProgress: 'mstudio:ollama:pull-progress',

  /**
   * A cold ForceAtlas2 pass advanced — `{repoId, done, total}` — Theme D's
   * progress bar for the (cache-miss) case where the layout genuinely has to
   * run. Sent only to the window that asked, mirroring `handleFromSender`'s
   * own reasoning in `handle.ts`: a popout's own knowledge canvas must not
   * wait forever on progress `getMainWindow()` never sends it.
   */
  knowledgeLayoutProgress: 'mstudio:knowledge:layout-progress',

  /**
   * Security findings changed in the ledger (Phase 120 Theme A).
   * Carries no payload; renderer re-fetches via securityFindingsList.
   */
  securityFindingsChanged: 'mstudio:security:findings-changed',

  /** An agent session tripped a rate or spend limit and was interrupted (Phase 121 Theme F). Carries an AgentLimitTrip. */
  agentLimitTripped: 'mstudio:agent-limits:tripped',

  /** A sensor's state or the settings changed (Phase 120 Theme B). Carries nothing; re-fetch. */
  vanguardChanged: 'mstudio:vanguard:changed',

  /** A finding paused an agent session; every window shows the resume-or-kill modal (Phase 120 Theme G). Carries an AgentPausePrompt. */
  vanguardAgentPaused: 'mstudio:vanguard:agent-paused',

  /** The global cyberattack map snapshot updated in main. Carries nothing; re-fetch. */
  vanguardCyberThreatsChanged: 'mstudio:vanguard:cyber-threats-changed',

  /** The tool-call policy asked about a call and is waiting for a human (Phase 121 Theme B). Carries a ToolApprovalRequest. */
  toolApprovalRequested: 'mstudio:tool-approval:requested',
  /** An approval card was answered or timed out; every window drops it (Phase 121 Theme B). Carries a ToolApprovalResolved. */
  toolApprovalResolved: 'mstudio:tool-approval:resolved',
  /**
   * The suite-prefs file changed — this app's own write, or another app's seen through
   * `fs.watch` (debounced 100 ms). Carries a SuitePrefsSnapshot (Phase 123 Theme L.1).
   */
  suitePrefsChanged: 'mstudio:suite-prefs:changed',
  /** A launcher link reached an already-running host (its `second-instance` argv). Carries a SuiteLinkLanding. */
  suiteLinkOpen: 'mstudio:suite-link:open',
  /** The Startup workspace was written. Carries a StartupChangedEvent. */
  startupChanged: 'mstudio:startup:changed',
  /** A tracked `.code-workspace` file was added, removed, or edited (Phase 155 Theme A). Carries full `WorkspaceDescriptor[]`. */
  workspaceChanged: 'mstudio:workspace:changed',
} as const;

/**
 * CLI switch carrying the frameless flag from main into the preload.
 *
 * Passed via `webPreferences.additionalArguments` rather than re-derived in the
 * preload from `process.platform`. The window options in main are the single
 * source of truth for whether the native title bar was dropped; a second
 * platform check in the preload is a copy that silently disagrees the moment
 * the window-creation logic gains a condition (a setting, a platform, a debug
 * flag) — and the symptom is an app-drawn title bar stacked on a native one.
 */
export const WINDOW_FRAMELESS_ARG = '--mstudio-frameless=';

/**
 * The capture region overlay's one-time token (Phase 113 Theme K), passed to the overlay window as an
 * `additionalArguments` entry and read by its preload, which sends it with every overlay call. Main
 * answers the overlay channels only for the token of the overlay open now.
 */
export const CAPTURE_OVERLAY_ARG = '--midnite-capture-overlay=';
/** The overlay window's one global: `window.midniteCaptureOverlay` (`CaptureOverlayBridge`). */
export const CAPTURE_OVERLAY_GLOBAL = 'midniteCaptureOverlay';

/**
 * CLI switch carrying `app.getVersion()` from main into the preload.
 *
 * Here rather than on a channel for the same reason `homeDir` is a value: it
 * never changes for the life of the process, and the rail's version pill needs
 * it on its first paint — an async round-trip would render an empty pill and
 * then fill it in. And it has to come from main at all because only main can
 * ask Electron: the renderer's own `package.json` version is the *source*
 * version, which is the packaged app's only by the lockstep release rule, and
 * silently wrong the moment that rule bends.
 */
export const APP_VERSION_ARG = '--mstudio-app-version=';

/**
 * CLI switch carrying a popout's `WindowRole` from main into the preload.
 *
 * Not a `?window=<role>` query string: this is the established mechanism for
 * per-window facts (see `WINDOW_FRAMELESS_ARG`/`APP_VERSION_ARG`), it arrives
 * typed at the bridge boundary, and it survives `loadFile` in the packaged
 * build where there is no query string to carry. Absent or unrecognised falls
 * back to `'main'` — see `main.tsx`.
 */
export const WINDOW_ROLE_ARG = '--mstudio-window-role=';

/**
 * CLI switch carrying `os.homedir()` from main into the preload.
 *
 * Same route as `APP_VERSION_ARG`: a plain value the terminal header needs on
 * first paint, and only main can read from the host OS. A sandboxed preload
 * cannot import `node:os`.
 */
export const HOME_DIR_ARG = '--mstudio-home-dir=';

/**
 * CLI switch carrying `os.hostname()` from main into the preload.
 *
 * Same route as `HOME_DIR_ARG` — the hostname badge in the terminal header
 * wants it synchronously, and `node:os` is unavailable under `sandbox: true`.
 */
export const HOSTNAME_ARG = '--mstudio-hostname=';

export type ChannelName = (typeof CHANNELS)[keyof typeof CHANNELS];
export type EventChannelName = (typeof EVENT_CHANNELS)[keyof typeof EVENT_CHANNELS];
