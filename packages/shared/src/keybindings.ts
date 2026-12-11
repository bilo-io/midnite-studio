/**
 * Command identifiers and the default keymap.
 *
 * Every user-triggerable action is a CommandId, and *nothing* dispatches a
 * keystroke directly. Three sources feed the same dispatcher: the renderer's
 * key handler, the native menu (`mstudio:menu:command`), and the command
 * palette. One registry means a menu item and its shortcut can never drift,
 * and the palette gets its contents for free — including the ids below that
 * have no chord at all (`view.refresh`, `sync.fetch`, `op.abort`,
 * `op.continue`, …), declared here so the palette and the native menu list
 * them as present-but-unbound, exactly like every other command.
 */

/**
 * Palette section headings. A plain string literal union rather than derived
 * from the `id` prefix (e.g. `sync.` → `'sync'`): the prefixes are consistent
 * by habit, not by contract, and a palette that regroups itself when someone
 * renames an id is a palette with a trap in it. `status.focus` and
 * `status.commit` share a prefix and land in different groups — `focus` is a
 * view action, `commit` is a status action — which a derived group could
 * never express.
 */
export type CommandGroup =
  | 'repository'
  | 'view'
  | 'sync'
  | 'terminal'
  | 'status'
  | 'graph'
  | 'operation'
  | 'palette'
  | 'files'
  | 'window';

/**
 * Where a command is allowed to fire. The terminal swallows almost every
 * keystroke (it must — `Ctrl+C` belongs to the shell), so a chord only escapes
 * xterm when its command is `global`. See the allow-list in
 * `app/src/services/keybindings`.
 */
export type CommandScope = 'global' | 'app';

type CommandDescriptorInput = {
  id: string;
  /** Shown in the native menu and the command palette. */
  label: string;
  group: CommandGroup;
  /**
   * Normalised chord: modifiers in the order `Cmd+Ctrl+Alt+Shift`, then the key
   * (`KeyboardEvent.key`, lowercased for printable characters). `Mod` means
   * Cmd on macOS and Ctrl elsewhere. Omitted entirely for a command with no
   * shortcut — it is still a first-class palette row.
   */
  chord?: string;
  /** Meaningless without a `chord`; defaults to `'app'` when one is present. */
  scope?: CommandScope;
};

/**
 * The single source of truth. `CommandId`, `COMMAND_IDS`, `DEFAULT_KEYMAP` and
 * `GLOBAL_CHORDS` all derive from this array — there is deliberately nowhere
 * else to add a command.
 */
export const COMMANDS = [
  /**
   * Ctrl+` on EVERY platform, macOS included. macOS reserves Cmd+` for
   * "cycle windows within an application" — taking it would break a system
   * gesture, and VS Code sets the same precedent with Ctrl+` on mac.
   * `global` scope: this must work while the terminal itself has focus, so
   * it's on the xterm escape allow-list.
   */
  {
    id: 'terminal.toggle',
    label: 'Toggle Terminal',
    group: 'terminal',
    chord: 'Ctrl+`',
    scope: 'global',
  },
  /**
   * The terminal toggle's own chord plus Shift — one gesture family: Ctrl+`
   * opens/closes the panel, holding Shift as well switches it between half
   * and full height. Ctrl, not Mod, for the same reason as `terminal.toggle`:
   * the pair must feel identical on every platform, and on macOS Mod is Cmd.
   */
  {
    id: 'terminal.toggleHalfMaximized',
    label: 'Toggle Terminal Half / Full Height',
    group: 'terminal',
    chord: 'Ctrl+Shift+`',
    scope: 'global',
  },
  { id: 'terminal.toggleDock', label: 'Dock Terminal to Bottom / Right', group: 'terminal' },
  { id: 'terminal.focus', label: 'Focus Terminal', group: 'terminal' },
  /**
   * Chord-free escape hatch for WebGL glyph-atlas corruption: clears the glyph
   * atlas and repaints every mounted terminal. See `xterm-atlas-guard.ts`.
   */
  { id: 'terminal.repaint', label: 'Repaint Terminals', group: 'terminal' },
  /**
   * `Mod+w` closes whichever session is selected (with the same "still
   * running" confirm the session list's own close button shows). `app`
   * scope, same reasoning as `repos.toggle`: it needs no reach through
   * xterm itself, and doing so on non-mac platforms would steal Ctrl+W from
   * readline's own delete-word-backward binding.
   *
   * `Mod+t` is an App-Switcher-style HUD, not a one-shot action:
   * `TerminalSwitcherOverlay` (`app/src/features/terminal/`) puts up an
   * overlay on the first press, "Terminal" highlighted first and every
   * INSTALLED agent after it (an agent that fails the install probe never
   * appears here — that is the titlebar primary-agent picker's job, not
   * this HUD's). Each further Mod+T tap while Mod stays held advances the
   * highlight; releasing Mod commits — a plain shell for "Terminal", a new
   * session for an agent — exactly like `browser.toggle`'s own Mod+B HUD
   * below. A quick tap-and-release still reads as "just open a terminal",
   * unchanged from before this overlay existed, because "Terminal" sits at
   * index 0. See the collision note on `browser.newTab`/`browser.closeTab`
   * below — these two chords are shared three ways.
   */
  { id: 'terminal.new', label: 'New Terminal', group: 'terminal', chord: 'Mod+t' },
  { id: 'terminal.close', label: 'Close Terminal', group: 'terminal', chord: 'Mod+w' },
  /**
   * Chord-free: a rare repair, not a reflex. Re-adopts every live session in any broker (a previous
   * build's included) and rebuilds the rows `terminals.json` lost, so detached agents list again.
   */
  { id: 'terminal.recoverDetached', label: 'Recover Detached Sessions', group: 'terminal' },
  /**
   * Chord-free (Phase 148 Theme E): the monitor flyout's Clean system. Scans the Optimizer's system
   * caches and the broker directory's leftovers, then asks one confirm before anything is removed.
   */
  { id: 'system.cleanSystem', label: 'Clean System', group: 'view' },
  /**
   * Chord-free (Phase 148 Theme C): the monitor flyout's Free RAM. Lists previous-build sessions, lost
   * brokers, hidden tabs and renderer caches, then asks one confirm before anything is ended.
   */
  { id: 'system.freeRam', label: 'Free RAM', group: 'view' },
  /**
   * Mod+g ("G" for Git). `app` scope, unlike the terminal toggle: showing the
   * repository list while the terminal has focus is not something you reach
   * for mid-command.
   */
  { id: 'repos.toggle', label: 'Toggle Repositories', group: 'view', chord: 'Mod+g' },
  /**
   * Mod+b toggles the browser pane — a chrome stub with no engine yet, but a
   * real panel rather than a notice. `app` scope, like `repos.toggle`: a
   * browser is not something you reach for mid-command with the terminal
   * focused.
   */
  { id: 'browser.toggle', label: 'Toggle Browser', group: 'view', chord: 'Mod+b' },
  /**
   * Mod+l — "L" for Loops, which is what this used to open directly. Phase 58
   * Theme E put a menu behind it instead (Loops, Notes, and two disabled
   * future leaves, each one mnemonic-keystroke away once the menu is open),
   * so the label changed with the behaviour: a stale "Toggle Loop Panel"
   * would surface in the palette and the native menu bar, not just in source.
   * It used to be Mod+m, picked by elimination back when g and b were the
   * taken letters; a mnemonic that names the panel beats one that names the
   * leftovers, and Loops is still one keystroke behind this one (`L`, then `L`
   * again) rather than two.
   *
   * Listed in `TERMINAL_YIELD_COMMANDS` below, unlike the g/b toggles beside
   * it: `Mod` is Ctrl off macOS, and `Ctrl+L` there is the shell's own
   * clear-screen. The dispatcher grabs every bound chord app-wide, terminal
   * focus included, so `app` scope alone would swallow it.
   */
  { id: 'fab.toggle', label: 'Quick Access', group: 'view', chord: 'Mod+l' },
  /**
   * Chord-free, like `view.refresh`/`sync.fetch` above: Notes is one of the
   * quick-access menu's own rows (`N`), so a global chord for it would be a
   * second way to reach the same place rather than a saved keystroke. Palette
   * and menu-bar discoverability only.
   */
  { id: 'notes.toggle', label: 'Notes', group: 'view' },
  /**
   * The companion panel (Phase 79 Theme C). Chord-free, for the same reason
   * `notes.toggle` above is and then one more.
   *
   * The same reason: the companion is one of the quick-access menu's own rows
   * (`C`), so `Mod+l` then `C` already reaches it in two keystrokes and a
   * global chord would be a second door on the same room.
   *
   * The one more: the letter this command would want is `C`, and `Mod+c` is
   * copy on every platform. `Mod+Shift+c` is DevTools' element picker in every
   * Chromium, this app's renderer included. Neither is available, and taking a
   * third letter that does not name the feature teaches nothing — so the menu
   * mnemonic is the whole keyboard path, and this row exists for the palette
   * and the menu bar.
   *
   * Palette and menu labels for a chord-free command come from `COMMANDS`, not
   * `DEFAULT_KEYMAP` (which drops every entry with no chord) — read from the
   * keymap this renders as the raw id.
   */
  { id: 'companion.toggle', label: 'Companion', group: 'view' },
  /**
   * Flip where a link opens between the embedded browser and the system one
   * (Phase 71 Theme A). Deliberately chord-free: the modifiers are the
   * per-click escape hatch (`Shift` for the system browser, `Mod` for the
   * other one), so this row is for changing the standing preference without
   * walking to Settings ▸ Browser — a want, not a keystroke worth a chord.
   *
   * A chord-free command's palette and menu label has to come from `COMMANDS`,
   * not `DEFAULT_KEYMAP`, which drops every entry with no chord; read from the
   * keymap it would render as the raw id.
   */
  { id: 'link.toggleTarget', label: 'Toggle Where Links Open', group: 'view' },
  /**
   * Open the forge account switcher (Phase 90 Theme L) wherever
   * `forgeSwitcherPlacement` has mounted it — the title bar or the rail — and
   * Settings ▸ Accounts when the placement is `'hidden'`. Chord-free: switching
   * identity is a deliberate act a few times a day, not a reflex worth a
   * global chord, and with no chord there is nothing that could fight the
   * terminal for a keystroke (`TERMINAL_YIELD_COMMANDS`). The per-account
   * "Switch to <login>" rows beside it are dynamic palette entries
   * (`createForgeAccountsSource`), not commands — an account id is runtime
   * data this array cannot name.
   */
  { id: 'account.switcher.open', label: 'Switch Forge Account…', group: 'view' },
  /**
   * Open the workspace quick-pick (Phase 155 Theme C) — lists workspaces plus
   * "None" so the user can activate or clear a workspace from the palette.
   */
  { id: 'workspace.activate', label: 'Activate Workspace…', group: 'view' },
  /**
   * Open the setup overlay (Phase 98 Theme A) — the first-run walkthrough of
   * git, forges, accounts and toolchain. It opens by itself only on a fresh
   * profile; this is how everyone else reaches it. Chord-free: setup is a
   * once-in-a-while act, not a reflex worth a global chord.
   */
  { id: 'setup.open', label: 'Run Setup Wizard', group: 'view' },
  /**
   * Open the dev server detected for the active repository (Phase 71 Theme C).
   * Absent from the palette's own list when nothing is listening — detection
   * is a hint, and a disabled row teaches nothing an absent one does not.
   */
  { id: 'browser.openDevServer', label: 'Open Dev Server', group: 'view' },
  /**
   * Mod+Shift+a for the commit-activity timeline. Shifted because plain Mod+a
   * is select-all everywhere text can be selected, and `app` scope like the
   * other panel toggles: a chart is not something you reach for mid-command.
   */
  { id: 'activity.toggle', label: 'Toggle Activity Timeline', group: 'view', chord: 'Mod+Shift+a' },
  /**
   * The browser's own tab chords (Theme C), all sharing a chord with an
   * app-wide command that means something else with the pane closed —
   * `Mod+w` is `repo.close`, `Mod+1`/`Mod+2` are `graph.focus`/`status.focus`.
   * `use-keybindings.ts` resolves the collision by preferring a `browser.*`
   * binding ONLY while `browserOpen` is true, so Mod+w still closes the
   * repository the rest of the time. An app-scoped Mod+w with no such
   * carve-out would close the window's repository out from under a browser
   * user reaching to close a tab — the scoping is load-bearing, not cosmetic.
   *
   * `Mod+w`/`Mod+t` are a THREE-way chord now: `terminal.close`/`terminal.new`
   * (below) sit between the browser reading and the app-wide fallback, so
   * `use-keybindings.ts`'s priority is browser (pane open) > terminal (a
   * session exists to act on) > repo.close/unbound. Neither of these gets a
   * native Electron menu accelerator (see `menu.ts`) — an OS-level accelerator
   * fires unconditionally regardless of which of the three contexts is
   * actually active, which is exactly the bug this carve-out exists to avoid.
   */
  { id: 'browser.newTab', label: 'New Browser Tab', group: 'view', chord: 'Mod+t' },
  { id: 'browser.closeTab', label: 'Close Browser Tab', group: 'view', chord: 'Mod+w' },
  { id: 'browser.nextTab', label: 'Next Browser Tab', group: 'view', chord: 'Ctrl+Tab' },
  { id: 'browser.prevTab', label: 'Previous Browser Tab', group: 'view', chord: 'Ctrl+Shift+Tab' },
  /**
   * The first history chords in the app — `title-bar-nav.tsx`'s Back/Forward
   * buttons call `viewHistory` directly today and carry no chord at all.
   * Panel-local (Phase 42 Theme D): the handler no-ops unless the Councils
   * panel that owns the active `panel-stack` is mounted.
   */
  { id: 'panel.back', label: 'Back', group: 'view', chord: 'Mod+[' },
  { id: 'panel.forward', label: 'Forward', group: 'view', chord: 'Mod+]' },
  { id: 'browser.reopenTab', label: 'Reopen Closed Browser Tab', group: 'view', chord: 'Mod+Shift+t' },
  /**
   * `Mod+f` for the browser's own find bar (Theme G) — declared here rather
   * than left unbound the way this doc originally recorded it, because
   * `search.open` took `Mod+Shift+f` instead. Must appear in BOTH
   * `YIELD_ROOTS` entries below: `.monaco-editor`, because `Mod+f` is
   * Monaco's own find widget, and `.xterm`, because off macOS `Mod` is
   * `Ctrl` and `Ctrl+F` is readline's forward-char. Adding this binding is
   * what makes those two yield entries newly necessary — before it, the
   * dispatcher found no candidate for `Mod+f` at all and did nothing.
   */
  { id: 'browser.find', label: 'Find in Page', group: 'view', chord: 'Mod+f' },
  /**
   * `Mod+=`/`Mod+-`/`Mod+0` — the browser TAB's own zoom (an absolute
   * factor, persisted per origin in `browser-store.ts`; never the host
   * window's). These collide with the host window's `zoomIn`/`zoomOut`/
   * `resetZoom` menu roles, which fire whenever the window is focused
   * regardless of context — `menu.ts` strips their native accelerator for
   * exactly this reason, and `app.zoomIn`/`zoomOut`/`zoomReset` below (same
   * three chords) are what the keystroke resolves to instead while the
   * browser pane is not the one that owns it. `use-keybindings.ts`'s
   * existing `browser.*`-prefix preference (built for `Mod+w`/`Mod+t`) does
   * the routing for free — no dispatcher change needed for a THIRD
   * `browser.*` chord family.
   */
  { id: 'browser.zoomIn', label: 'Zoom In (Browser)', group: 'view', chord: 'Mod+=' },
  { id: 'browser.zoomOut', label: 'Zoom Out (Browser)', group: 'view', chord: 'Mod+-' },
  { id: 'browser.zoomReset', label: 'Reset Zoom (Browser)', group: 'view', chord: 'Mod+0' },
  /** The host window's own zoom — see `browser.zoomIn`'s comment just above. */
  { id: 'app.zoomIn', label: 'Zoom In', group: 'view', chord: 'Mod+=' },
  { id: 'app.zoomOut', label: 'Zoom Out', group: 'view', chord: 'Mod+-' },
  { id: 'app.zoomReset', label: 'Reset Zoom', group: 'view', chord: 'Mod+0' },
  /**
   * DevTools for the active browser tab, and wiping the `persist:browser`
   * partition — both chord-free (Theme G). `clearData` stays OUT of
   * `PALETTE_SAFE` (it destroys every logged-in session in the partition);
   * `devtools` goes in.
   */
  { id: 'browser.devtools', label: 'Toggle Browser DevTools', group: 'view' },
  { id: 'browser.clearData', label: 'Clear Browsing Data', group: 'view' },
  { id: 'browser.selectTab1', label: 'Select Browser Tab 1', group: 'view', chord: 'Mod+1' },
  { id: 'browser.selectTab2', label: 'Select Browser Tab 2', group: 'view', chord: 'Mod+2' },
  { id: 'browser.selectTab3', label: 'Select Browser Tab 3', group: 'view', chord: 'Mod+3' },
  { id: 'browser.selectTab4', label: 'Select Browser Tab 4', group: 'view', chord: 'Mod+4' },
  { id: 'browser.selectTab5', label: 'Select Browser Tab 5', group: 'view', chord: 'Mod+5' },
  { id: 'browser.selectTab6', label: 'Select Browser Tab 6', group: 'view', chord: 'Mod+6' },
  { id: 'browser.selectTab7', label: 'Select Browser Tab 7', group: 'view', chord: 'Mod+7' },
  { id: 'browser.selectTab8', label: 'Select Browser Tab 8', group: 'view', chord: 'Mod+8' },
  /** 9 always means "the last tab", regardless of count — matches every browser's own convention. */
  { id: 'browser.selectTab9', label: 'Select Last Browser Tab', group: 'view', chord: 'Mod+9' },
  { id: 'repo.open', label: 'Open Repository…', group: 'repository', chord: 'Mod+o' },
  { id: 'repo.close', label: 'Close Repository', group: 'repository', chord: 'Mod+w' },
  /**
   * Refresh (refetch the repo's git data) and Fetch below are both deliberately
   * chord-free: `Mod+r` and `Mod+Shift+r` now mean what they mean in every
   * browser and Electron app — reload the window, and reload it bypassing the
   * cache. Both stay first-class palette and menu rows; the git-data refresh
   * they used to own is also what a window reload does on its way back up, so
   * losing the chord costs a keystroke, not a capability.
   */
  { id: 'view.refresh', label: 'Refresh', group: 'view' },
  /**
   * `Mod+r` / `Mod+Shift+r`, the browser reload pair — plain, and bypassing
   * the HTTP cache. `global` scope: they escape xterm and reload even when
   * the terminal is focused, behaving identically everywhere across the app.
   */
  { id: 'app.reload', label: 'Reload', group: 'view', chord: 'Mod+r', scope: 'global' },
  { id: 'app.hardReload', label: 'Hard Reload', group: 'view', chord: 'Mod+Shift+r', scope: 'global' },
  /**
   * Mod+Shift+l, the shifted sibling of `fab.toggle`'s Mod+l — the same letter,
   * one modifier apart, for the two things the "L" surfaces do. It replaces
   * Mod+Alt+l, which shared no family with anything and on macOS types a `¬`
   * into whatever has focus if the app ever misses it. No terminal carve-out
   * needed: `Ctrl+Shift+L` is not a readline binding, unlike bare `Ctrl+L`.
   */
  { id: 'app.lock', label: 'Lock Screen', group: 'view', chord: 'Mod+Shift+l' },
  { id: 'app.screensaver', label: 'Start Screensaver', group: 'view' },
  /**
   * Opens the report-an-issue dialog from anywhere — the Help menu and the palette — rather than
   * only from Settings ▸ Monitor and the release-notes panel. Chord-free: it is rare, and nothing is
   * filed until the dialog's own Submit.
   */
  { id: 'app.reportIssue', label: 'Report an Issue…', group: 'view' },
  /**
   * `Mod+,` — the macOS convention for Preferences, and free everywhere else in the keymap
   * (Phase 123 Theme D). `app` scope: from inside a shell it should still open Settings, and
   * `Ctrl+,` off macOS is no readline binding. No native menu accelerator, per every chord here —
   * keystrokes route through the renderer's dispatcher. Studio's handler is
   * `setActiveView('settings')`; a suite app's is its shell's `onNavigate('settings')`.
   */
  { id: 'view.settings', label: 'Open Settings', group: 'view', chord: 'Mod+,', scope: 'app' },
  /**
   * Mod+Shift+g navigates to the Graph view from anywhere. `app` scope like
   * `repos.toggle`: you rarely need this while mid-command with the terminal
   * focused, and it must not conflict with the terminal's own Ctrl+G binding.
   */
  { id: 'view.graph', label: 'Go to Timeline', group: 'graph', chord: 'Mod+Shift+g' },
  { id: 'graph.focus', label: 'Focus Graph', group: 'graph', chord: 'Mod+1' },
  /**
   * Kept as `status.focus` (a persisted keymap override names the id) and
   * kept on `Mod+2`, beside `graph.focus`'s `Mod+1`: there is no Changes view
   * any more, so the chord now opens the graph with the working-copy row's
   * inline panel expanded — `openWorkingCopyInGraph` in `ui-store.ts`.
   */
  { id: 'status.focus', label: 'Show Working Copy Changes', group: 'status', chord: 'Mod+2' },
  { id: 'status.commit', label: 'Commit', group: 'status', chord: 'Mod+Enter' },
  // Chord-free since the reload pair took Mod+Shift+r — see `view.refresh`.
  { id: 'sync.fetch', label: 'Fetch', group: 'sync' },
  // Chord-free: a palette command, and the Guard tab's Sweep now button (Phase 122 Theme H).
  { id: 'guard.sweep', label: 'Guard: Sweep now', group: 'view' },
  { id: 'sync.pull', label: 'Pull', group: 'sync', chord: 'Mod+Shift+p' },
  { id: 'sync.push', label: 'Push', group: 'sync', chord: 'Mod+Shift+u' },
  { id: 'search.open', label: 'Search Everywhere', group: 'view', chord: 'Mod+Shift+f', scope: 'global' },
  // Declared, unbound, and left that way: Phase 22 rebuilds operation state
  // and owns wiring these up.
  { id: 'op.abort', label: 'Abort Operation', group: 'operation' },
  { id: 'op.continue', label: 'Continue Operation', group: 'operation' },
  /**
   * `Mod+k` escapes the terminal — same as `Ctrl+\``, and for the same
   * reason: a palette you cannot open while a shell has focus is half a
   * palette. `Mod+p` does not: it is the conventional file-finder chord and
   * doubles as `Mod+k` with the file sigil pre-filled, so it never needs to
   * reach through xterm on its own.
   */
  { id: 'palette.open', label: 'Command Palette', group: 'palette', chord: 'Mod+k', scope: 'global' },
  { id: 'palette.files', label: 'Go to File…', group: 'palette', chord: 'Mod+p' },
  { id: 'file.save', label: 'Save File', group: 'files', chord: 'Mod+s' },
  /**
   * Mod+Shift+e navigates to the Explorer view from anywhere — same pattern
   * as `view.graph`'s Mod+Shift+g, and for the same reason: plain `Mod+e`
   * would be `Ctrl+e` off macOS, which readline already owns (move to end of
   * line), and the terminal must keep it. Shift sidesteps the collision
   * entirely rather than adding a third name to `TERMINAL_YIELD_COMMANDS`.
   */
  { id: 'view.files', label: 'Go to Explorer', group: 'files', chord: 'Mod+Shift+e' },
  /**
   * Mod+Shift+i opens Tasks on its built-in "Repo issues" source — the old
   * Issues view folded into Tasks, and this id stays as the alias for it
   * (persisted keymaps and the palette's recents still name `view.issues`).
   * `view` rather than a dedicated group, like `view.graph`/`view.files`.
   */
  { id: 'view.issues', label: 'Go to Repo Issues', group: 'view', chord: 'Mod+Shift+i' },
  // Declared, unbound: Phase 23's palette is the surface that gives this a
  // chord-free way to fire. Enabled only while a description-level markdown
  // surface (Files preview, PR/review description) is in view — see
  // `activeMarkdown` in `slides-store.ts`.
  { id: 'markdown.presentAsSlides', label: 'Present as Slides', group: 'view' },
  // Declared, unbound: like `sync.fetch`, chord-free by choice rather than by
  // exhaustion — a run action does not need a global chord, and the canvas's
  // own Run button (Theme F) is already one click away once the view is open.
  { id: 'workflow.run', label: 'Run Graph', group: 'view' },
  /**
   * Phase 95 Theme H. Chord-free, like `op.abort`/`op.continue` above — a
   * kill switch is reached often enough to want a palette row and rarely
   * enough that spending a chord on it is not worth it, especially with the
   * `Mod+Shift+` space already tight. The board's own Auto-mate toggle opens
   * the identical modal one click away; this is the same action from
   * anywhere.
   */
  { id: 'automate.kill', label: 'Auto-mate Kill Switch', group: 'operation' },
  /**
   * Phase 99 Theme A. Chord-free, like the other late views. `view.video`
   * stays as an alias that opens Media on its Video tab, so a palette search
   * for "Video" and any muscle memory still lands there.
   */
  { id: 'view.media', label: 'Go to Media', group: 'view' },
  { id: 'view.video', label: 'Go to Video Studio', group: 'view' },
  { id: 'media.tab.doc', label: 'Media: Docs', group: 'view' },
  { id: 'media.tab.image', label: 'Media: Images', group: 'view' },
  { id: 'media.tab.video', label: 'Media: Video', group: 'view' },
  { id: 'media.tab.audio', label: 'Media: Audio', group: 'view' },
  { id: 'media.tab.model', label: 'Media: Models (3D)', group: 'view' },
  /** Phase 101 Theme A — chord-free; Audio's Editor | Generator sub-tabs. */
  { id: 'media.audio.editor', label: 'Audio: Editor', group: 'view' },
  { id: 'media.audio.generator', label: 'Audio: Generator', group: 'view' },
  /**
   * Phase 96 Theme C. Chord-free, same reasoning as `view.video` right
   * above — reachable from the rail and the palette.
   */
  { id: 'view.models', label: 'Go to Models', group: 'view' },
  /**
   * Chats page. Chord-free like `view.models`: `Mod+Shift+c` is DevTools' element
   * picker and `Mod+c` is copy, so the letter that names the feature is taken, and
   * a mnemonic that does not name it teaches nothing. Rail and palette reach it.
   */
  { id: 'view.chats', label: 'Go to Chats', group: 'view' },
  /**
   * Phase 66 Theme B. Chord-free like `view.video` above rather than a
   * `Mod+Shift+…` chord (Decision 5): only five of nineteen views wear one,
   * and `keybindings.ts`'s own `Mod+Shift+` space is nearly exhausted.
   * Reachable from the rail and the palette.
   */
  { id: 'view.apiClient', label: 'Go to API Client', group: 'view' },
  /**
   * Phase 64 Theme F. Chord-free, like `view.refresh`/`app.screensaver` above
   * — every single-letter `Mod` chord worth having is already taken, and a
   * palette entry for something this occasional does not need one. Both
   * navigate to Settings ▸ Appearance's new "Palette" accordion; `theme.import`
   * additionally opens the accordion's own file picker when it is already
   * mounted (see `theme-import-command-store.ts`), the same handle-if-present
   * shape `workflow.run` uses.
   */
  { id: 'theme.select', label: 'Select Theme Palette', group: 'view' },
  { id: 'theme.import', label: 'Import VS Code Theme', group: 'view' },
  /**
   * Multi-window (Phase 55). One chord for the common case — detach whichever
   * panel currently has the top-left morph focus/hover — plus four chord-free
   * palette rows for a specific panel. `Mod+Shift+d` is unused: the
   * `Mod+Shift+` space is nearly exhausted (a, e, f, g, i, l, p, r, t, u taken)
   * and `Mod+m`/`Mod+Alt+l` are forbidden by assertion (see `ipc.test.ts`).
   */
  { id: 'window.detachActive', label: 'Detach Active Panel', group: 'window', chord: 'Mod+Shift+d' },
  { id: 'window.detachTerminal', label: 'Detach Terminal', group: 'window' },
  { id: 'window.detachRepos', label: 'Detach Git Repos', group: 'window' },
  { id: 'window.detachFab', label: 'Detach Loops Panel', group: 'window' },
  { id: 'window.detachBrowser', label: 'Detach Browser', group: 'window' },
  /**
   * Phase 81 Theme B: the one panel role with no detach command of its own —
   * every other panel gets a chord-free palette row here, and only the
   * companion's own header button could reach this before. Chord-free, same
   * as its four siblings.
   */
  { id: 'window.detachCompanion', label: 'Detach Companion', group: 'window' },
] as const satisfies readonly CommandDescriptorInput[];

export type CommandDescriptor = (typeof COMMANDS)[number];
export type CommandId = CommandDescriptor['id'];

export const COMMAND_IDS: readonly CommandId[] = COMMANDS.map((c) => c.id);

/**
 * The legacy chord-only shape, derived by dropping every command with no
 * chord. `use-keybindings.ts` and `menu.ts` only ever need to resolve a real
 * keystroke or accelerator, so an unbound command is correctly invisible here
 * — it still exists in `COMMANDS` for the palette to find.
 */
export type KeyBinding = {
  command: CommandId;
  chord: string;
  scope: CommandScope;
  label: string;
};

export const DEFAULT_KEYMAP: readonly KeyBinding[] = (
  COMMANDS as readonly CommandDescriptorInput[]
)
  .filter((c): c is CommandDescriptorInput & { chord: string } => c.chord !== undefined)
  .map((c) => ({ command: c.id as CommandId, chord: c.chord, scope: c.scope ?? 'app', label: c.label }));

/** Chords that must reach the app even while the terminal owns the keyboard. */
export const GLOBAL_CHORDS: readonly string[] = DEFAULT_KEYMAP.filter(
  (b) => b.scope === 'global',
).map((b) => b.chord);

/**
 * A root element selector, and the commands whose chord must yield to
 * whatever is focused inside it rather than firing app-wide.
 *
 * Phase 64 Theme D generalised this from a single hard-coded `.xterm` check
 * (`insideTerminal` in `use-keybindings.ts`) into a small registry — Monaco
 * needed its OWN, different yield set, and `|| target.closest('.monaco-
 * editor')` bolted onto `insideTerminal` would have made Monaco swallow
 * `fab.toggle`/`window.detachActive` too, which it should not, while still not
 * letting it keep the chords it actually needs (`Mod+d`, `Mod+/`, …).
 * `landing-carousel.tsx:80-85`'s own multi-root selector list is the in-repo
 * precedent this shape generalises toward.
 */
export type YieldRoot = { selector: string; commands: readonly CommandId[] };

export const YIELD_ROOTS: readonly YieldRoot[] = [
  {
    selector: '.xterm',
    /**
     * The dispatcher grabs every bound chord app-wide, terminal focus
     * included — `scope` only governs xterm's own escape allow-list, so `app`
     * is not, on its own, "the terminal keeps this". For nearly every command
     * that is right: `Mod+1` should still jump to the Graph from inside a
     * shell.
     *
     * Previously the reload pair yielded to the shell to protect Ctrl+R
     * (readline reverse-i-search off macOS), but they now carry `global` scope
     * and escape the terminal to trigger reload uniformly from anywhere.
     *
     * `panel.back`/`panel.forward` (Phase 42 Theme D) join them for the
     * identical reason: `Mod+[` off macOS is `Ctrl+[`, which is `ESC` in
     * every terminal — the docked Terminal panel can be open regardless of
     * which view is active, so Councils being the active view is not enough
     * on its own to know the keystroke was meant for the panel rather than
     * the shell sitting behind it.
     *
     * `fab.toggle` joins them the day it took `Mod+l`: `Ctrl+L` is
     * clear-screen in every shell, and a loop panel is never what someone
     * reaching for it mid-command meant. On macOS, where `Mod` is Cmd, the
     * yield costs nothing — `Ctrl+L` was never the chord there in the first
     * place.
     */
    commands: [
      'panel.back',
      'panel.forward',
      'fab.toggle',
      'window.detachActive',
      /**
       * Phase 32 Theme G: `browser.find` claimed `Mod+f`, and off macOS
       * `Mod` is `Ctrl` — `Ctrl+F` is readline's forward-char, the shell's
       * own binding, so a shell with focus must keep it rather than opening
       * the (closed, invisible) browser find bar behind it.
       */
      'browser.find',
    ],
  },
  {
    selector: '.monaco-editor',
    /**
     * Phase 64 Theme D — Monaco's own yield set: `Mod+d` (add selection to
     * next match), `Mod+/` (toggle comment), `Mod+[`/`Mod+]` (outdent/
     * indent) and `Mod+Enter` (insert line below). `Mod+d` and `Mod+/` bind
     * to nothing in `DEFAULT_KEYMAP`, so the dispatcher already finds no
     * candidate for them and does nothing — Monaco gets those two
     * unopposed. `panel.back` (`Mod+[`), `panel.forward` (`Mod+]`) and
     * `status.commit` (`Mod+Enter`) DO bind to something and so need an
     * entry here; `browser.find` (`Mod+f`, Phase 32 Theme G) joins them for
     * the identical reason — `Mod+f` is Monaco's own find widget, and a
     * bound `browser.find` is exactly what would contest it now that the
     * doc's earlier claim ("`Mod+f` binds to nothing, so it needs no
     * entry") stopped being true.
     */
    commands: ['panel.back', 'panel.forward', 'status.commit', 'browser.find'],
  },
];

/**
 * The legacy flat alias, derived from `YIELD_ROOTS`'s `.xterm` entry — kept
 * because it is exported and named in `menu.ts`'s doc comment, and because
 * `use-keybindings.ts`'s allow-list check reads more plainly against a flat
 * list at its one remaining call site.
 */
export const TERMINAL_YIELD_COMMANDS: readonly CommandId[] =
  YIELD_ROOTS.find((root) => root.selector === '.xterm')!.commands;

export const isCommandId = (value: string): value is CommandId =>
  (COMMAND_IDS as readonly string[]).includes(value);

/**
 * The commands every suite app binds (Phase 123 Theme D): the shell's panels, the palette, the
 * window pair, zoom, lock and Settings — none of them repo-bound. A `Set` of ids rather than a
 * second table: labels, groups and chords stay `COMMANDS`' alone, and `SUITE_COMMANDS` below is
 * derived from it in `COMMANDS` order.
 */
const SUITE_COMMAND_IDS: ReadonlySet<string> = new Set([
  'terminal.toggle',
  'terminal.toggleHalfMaximized',
  'terminal.toggleDock',
  'terminal.focus',
  'terminal.new',
  'terminal.close',
  'fab.toggle',
  'companion.toggle',
  'notes.toggle',
  'panel.back',
  'panel.forward',
  'palette.open',
  'app.reload',
  'app.hardReload',
  'app.lock',
  'app.zoomIn',
  'app.zoomOut',
  'app.zoomReset',
  'view.settings',
]);

/** What a suite app's `CommandRuntime` may carry; Studio binds every `CommandId`. */
export const SUITE_COMMANDS: readonly CommandId[] = COMMANDS.filter((c) =>
  SUITE_COMMAND_IDS.has(c.id),
).map((c) => c.id);
