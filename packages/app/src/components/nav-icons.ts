import type { IconType } from 'react-icons';
import { GoBeaker, GoGitPullRequest, GoGlobe, GoPlay } from 'react-icons/go';
import { IoIosGitNetwork } from 'react-icons/io';
import { PiBuildingsFill, PiFlaskFill, PiTerminalDuotone } from 'react-icons/pi';
import { DiHtml5Multimedia } from 'react-icons/di';
import { SiGrapheneos, SiOllama } from 'react-icons/si';
import {
  LuActivity,
  LuAudioLines,
  LuBookOpen,
  LuBoxes,
  LuGamepad2,
  LuBot,
  LuBraces,
  LuCircleUserRound,
  LuDatabase,
  LuDiff,
  LuDownload,
  LuFolderTree,
  LuGauge,
  LuGitCommitVertical,
  LuGlobe,
  LuHeartPulse,
  LuHistory,
  LuHouse,
  LuKeyRound,
  LuCamera,
  LuLayoutDashboard,
  LuLayoutGrid,
  LuLock,
  LuMessageSquare,
  LuMountain,
  LuPalette,
  LuToggleRight,
  LuPanelLeft,
  LuSearch,
  LuSend,
  LuShield,
  LuServer,
  LuSettings,
  LuShieldAlert,
  LuLockKeyhole,
  LuShieldCheck,
  LuSparkles,
  LuListTodo,
  LuSquareTerminal,
  LuStethoscope,
  LuTerminal,
  LuTrash2,
  LuUserRound,
} from 'react-icons/lu';
import { MdOutlineEditNote } from 'react-icons/md';

import type { SettingsPageId, ViewId } from '../store/ui-store';
import { CirclePileIcon } from './icons/circle-pile-icon';

/**
 * One glyph per view, shared by the nav rail (`app.tsx`) and the title bar's
 * breadcrumbs.
 *
 * A separate module rather than a field on `NAV_ITEMS` or on `SETTINGS_PAGES`:
 * the rail's item list also carries ordering and the forge gating, the store is
 * a plain data module that should not pull an icon package in behind it, and
 * the breadcrumb needs only the glyph. Duplicating the map instead would let
 * the two surfaces drift — the same view wearing two different icons is worse
 * than either icon.
 */
export const VIEW_ICON: Record<ViewId, IconType> = {
  /**
   * `LuHouse` — the landing page has no rail row, but the breadcrumb and the
   * palette both read this map for every `ViewId`, so it needs a glyph like
   * any other view.
   */
  landing: LuHouse,
  dashboard: LuLayoutDashboard,
  // Phase 129 — the books (double-entry ledger), pinned under Dashboard.
  books: LuBookOpen,
  // The Startup module's own glyph, as its nav group in Midnite Startup wears it.
  startup: PiBuildingsFill,
  // Phase 86 Theme E — pinned directly under Dashboard, so it wears a glyph
  // that reads as "notes" rather than the file/document mark `files` already
  // owns.
  notes: MdOutlineEditNote,
  // Chats page — conversations with the roster's agent CLIs. `LuBot` already
  // belongs to Settings ▸ Agent and the companion, so the thread reads as a
  // speech bubble instead.
  chats: LuMessageSquare,
  // Phase 87 Theme C — Simple Icons' GrapheneOS mark, not a Lucide graph/node
  // glyph: `workflows` (Graphs) owns `IoIosGitNetwork`, and one icon per view
  // is the whole point of this map.
  knowledge: SiGrapheneos,
  files: LuFolderTree,
  search: LuSearch,
  tests: GoBeaker,
  database: LuDatabase,
  // Git ▸ Timeline wears the vertical commit glyph; the old commit-graph mark
  // (IoIosGitNetwork) moved to `workflows`, now labelled Graphs.
  graph: LuGitCommitVertical,
  // Actions and Reviews wear GitHub's own Octicons — `play` and
  // `git-pull-request` — rather than the nearest
  // Lucide/Font-Awesome match, so the rail reads identically to github.com's
  // own top nav.
  actions: GoPlay,
  reviews: GoGitPullRequest,
  /**
   * A to-do list rather than the kanban glyph Projects wore: Tasks hosts
   * Project boards *and* the built-in Repo issues source, and a list of
   * checkable items names both, where a board names only one of them.
   */
  tasks: LuListTodo,
  history: LuHistory,
  // Phase 119 Theme C — Midnite Git's host dashboard and mirrors.
  'git-host': LuServer,
  // Lucide's `circle-pile`, not in the installed react-icons `lu` set — see
  // `icons/circle-pile-icon.tsx` for why it's a local mark instead.
  councils: CirclePileIcon,
  // Phase 154 — Custom agents (the Agents rail row).
  agents: LuBot,
  workflows: IoIosGitNetwork,
  // Phase 110 Theme D — the Prompt Lab: a template's {{braces}}.
  prompts: LuBraces,
  // Phase 99 Theme A — Media (Docs/Images/Video/Audio); Video's clapperboard is its tab glyph now.
  media: DiHtml5Multimedia,
  // The GameDev rail group: a box of assets, environments, and the controller for the engine.
  assets: LuBoxes,
  environments: LuMountain,
  'game-engine': LuGamepad2,
  science: PiFlaskFill,
  health: LuHeartPulse,
  browser: LuGlobe,
  // Phase 96 Theme C — Ollama's own mark, not a Lucide model/box glyph: this
  // view is specifically Ollama's models, and the phase doc's own research
  // already settled on `SiOllama` for it.
  models: SiOllama,
  // A duotone terminal, not a Lucide glyph — Sessions is the live/closed
  // terminal roster, and the duotone fill reads more distinctly from
  // `SETTINGS_PAGE_ICON.terminal`'s plain `LuTerminal` at rail size.
  sessions: PiTerminalDuotone,
  optimizer: LuGauge,
  monitor: LuActivity,
  vault: LuKeyRound,
  capture: LuCamera,
  vanguard: LuShield,
  apiClient: LuSend,
  settings: LuSettings,
};


/**
 * A glyph per settings page, mirroring midnite's settings sidebar — which is
 * what turns a list of seven words into something scannable at a glance. Shared
 * with the breadcrumb for the same reason as `VIEW_ICON`.
 */
export const SETTINGS_PAGE_ICON: Record<SettingsPageId, IconType> = {
  appearance: LuPalette,
  // Sparkles, not `LuActivity` (`monitor` already owns that pulse glyph) —
  // this page is the glow/shimmer preset and per-status colour editor
  // (Phase 95 Theme B), so a "shine" mark reads truer than a heartbeat.
  activity: LuSparkles,
  privacy: LuShield,
  permissions: LuLockKeyhole,
  // Phase 135: switch whole features on and off.
  features: LuToggleRight,
  graph: LuGitCommitVertical,
  diff: LuDiff,
  sidebar: LuPanelLeft,
  search: LuSearch,
  screenLock: LuLock,
  terminal: LuSquareTerminal,
  agent: LuBot,
  // A shield rather than a git or comment glyph: this page is the permission in
  // front of the review actions, not the actions themselves.
  reviews: LuShieldCheck,
  projects: LuListTodo,
  workflows: IoIosGitNetwork,
  media: DiHtml5Multimedia,
  ollama: SiOllama,
  gitSafety: LuShieldAlert,
  // A literal trash can, not a third shield glyph: `reviews` already owns
  // `LuShieldCheck` and `gitSafety` owns `LuShieldAlert`, and a third shield
  // is indistinguishable at 16px.
  trashSafety: LuTrash2,
  apiClient: LuSend,
  mcp: LuServer,
  /*
    `LuAudioLines`, not the `LuBot` the companion itself wears — the Agent page
    above already owns that glyph, and a settings sidebar with two identical
    marks in the same group is a sidebar you have to read twice. The waveform
    is also the more honest label for what this page actually configures: a
    voice, a microphone, and whether the app may talk.
  */
  companion: LuAudioLines,
  // A grid of tiles, not one of the three brand marks the rail itself uses
  // (`apps-icons.ts`) — this page is "third-party apps" as a category, not
  // any one of them.
  'web-apps': LuLayoutGrid,
  // The "who am I" page (Phase 90 Theme B) — a circled person, not a plain
  // `LuUser`, so it reads as an identity/account glyph rather than the
  // generic person mark a "your profile" link elsewhere might reuse.
  accounts: LuCircleUserRound,
  account: LuUserRound,
  monitor: LuActivity,
  optimizer: LuGauge,
  browser: GoGlobe,
  cli: LuTerminal,
  updates: LuDownload,
  health: LuStethoscope,
  vanguard: LuShield,
  midniteGit: LuServer,
  startup: PiBuildingsFill,
};
