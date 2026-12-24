import { FEATURE_OFF_REASON, isSettingsPageOff } from '@midnite/studio-shared';
import type {
  AgentDefinition,
  CommandId,
  ForgeAccount,
  ForgeIssue,
  ForgeProject,
  Ref,
  RepoDescriptor,
  TerminalSession,
  Worktree,
} from '@midnite/studio-shared';
import {
  createCommandSource as createFrameCommandSource,
  useFeatureTogglesStore,
  type CommandSourceOptions,
} from '@midnite/studio-frame';
import { GoIssueOpened } from 'react-icons/go';
import {
  LuArrowRightLeft,
  LuFile,
  LuFolder,
  LuGitBranch,
  LuGitCommitVertical,
  LuSquareTerminal,
  LuTag,
} from 'react-icons/lu';

import { resolveAgentIcon } from '../../components/icons';
import { SETTINGS_PAGE_ICON, VIEW_ICON } from '../../components/nav-icons';
import { COMMAND_ICONS } from '../../features/palette/command-icons';
import { isPaletteSafe } from '../../features/palette/safety';
import { startAgent } from '../../features/terminal/start-agent';
import {
  agentLabelFor,
  sessionLabel,
  useTerminalStore,
} from '../../features/terminal/terminal-store';
import type { CommandRuntime } from '../../services/keybindings/use-command-handlers';
import { effectiveNavVisibility, isNavViewVisible } from '../../components/nav-visibility';
import { useUiStore, VIEW_IDS, SETTINGS_PAGES, type ViewId } from '../../store/ui-store';
import { openIssueModal } from '../../store/issue-modal-store';
import { REPO_ISSUES_SOURCE_ID } from '@midnite/studio-feature-tasks/renderer/state';
import { useFilesStore } from '../../features/files/files-store';
import { settingRows } from './setting-rows';
import type { PaletteItem, PaletteSource } from './source';
import type { IconComponent } from '../../components/icon-button';

export const VIEW_LABELS: Record<ViewId, string> = {
  landing: 'Home',
  dashboard: 'Dashboard',
  books: 'Books',
  startup: 'Startup',
  notes: 'Notes',
  chats: 'Agent Chats',
  knowledge: 'Knowledge',
  files: 'Explorer',
  search: 'Search Everywhere',
  database: 'Database',
  graph: 'Commit Timeline',
  actions: 'Actions & CI',
  tests: 'Tests',
  reviews: 'Reviews',
  tasks: 'Tasks',
  history: 'History',
  'git-host': 'Self-Hosted',
  councils: 'Agent Councils',
  workflows: 'Agent Graphs',
  prompts: 'Prompts',
  media: 'Media',
  assets: 'GameDev Assets',
  environments: 'GameDev Environments',
  'game-engine': 'GameDev Game Engine',
  science: 'Science',
  health: 'Health',
  browser: 'Browser',
  models: 'Models',
  agents: 'Agents',
  sessions: 'Agent Sessions',
  optimizer: 'Workspace Optimizer',
  monitor: 'System Monitor',
  vault: 'Vault',
  capture: 'Capture',
  vanguard: 'Guardian',
  apiClient: 'API Client',
  settings: 'Settings',
};

export const VIEW_KEYWORDS: Record<ViewId, string> = {
  landing: 'home landing start welcome shortcuts keys cheatsheet',
  // `home` is the landing page's word now, so the dashboard drops it.
  dashboard: 'overview summary metrics',
  books: 'books accounting accountant ledger journal double-entry accounts bookkeeping tax invoice',
  startup: 'startup company roadmap milestones runway burn cash projections fleet investor updates invoices vendors erp',
  notes: 'notes todo jot brainstorm quick note scratchpad',
  chats: 'chats chat conversation talk ask assistant prompt thread claude codex gemini ollama',
  // Deliberately NOT the bare word `graph`: the companion's `longestViewMatch`
  // scores candidates by word count and breaks a tie on first-match, and
  // `knowledge` sits at VIEW_IDS[3], ahead of `graph`. A bare `graph` token here
  // therefore stole "show me the graph" from the Commit Graph view. `graphify`
  // still prefix-matches `graph` in the palette's fuzzy search.
  knowledge: 'knowledge graphify nodes communities symbols codebase map',
  files: 'tree folder file explorer code',
  search: 'search grep find commits messages files',
  database: 'database sql connection postgres mysql mariadb mssql query schema table',
  graph: 'git history commits branches log timeline',
  actions: 'ci workflow runs jobs pipelines github',
  tests: 'suites runner unit e2e pass fail',
  reviews: 'prs pull requests review comments',
  // Tasks absorbed Issues and Projects, so it answers to both old names.
  tasks: 'tasks issues projects board kanban',
  history: 'reflog journal undo ops history',
  'git-host': 'self-hosted self hosted midnyte git mirror mirrors backup forgejo runners',
  councils: 'council teams debate',
  workflows: 'agent graph workflow pipeline automation',
  prompts: 'prompt prompts template templates context tokens variables lab',
  media: 'media docs images video audio studio remotion hyperframes render export ffmpeg',
  assets: 'gamedev assets sprites sprite modeling model 3d animation animations',
  environments: 'gamedev environments terrain terrains maps map tileset',
  'game-engine': 'gamedev game engine levels level scenes editor preview play playtest games',
  science: 'science notebooks templates maths physics chemistry biology',
  health: 'health today biometrics nutrition workouts progress',
  browser: 'browser web tabs preview',
  models: 'ollama models local cloud pull install download llm',
  agents: 'custom agents roster',
  sessions: 'agent session past closed transcripts',
  optimizer: 'clean scan storage memory gpu disk space node_modules trash',
  monitor: 'cpu ram memory gpu disk battery vitals toolchain crash log diagnostics metrics',
  vault: 'secrets credentials key token password forge account login keychain',
  capture: 'screenshot screen recording record region window clipboard pasteboard snip grab',
  vanguard: 'security antivirus malware defense sensors findings threat persistence launchagent integrity',
  apiClient: 'api client http request postman collection rest graphql send response',
  settings: 'preferences configuration options theme',
};

/**
 * Commands the palette OMITS while disabled, rather than greying out.
 *
 * The palette's rule is otherwise "show every safe command, disabled rows
 * included" — a disabled row with a reason teaches what the command needs.
 * `browser.openDevServer` is the exception because its precondition is not
 * something the user can act on from here: it is present only when a dev
 * server was actually detected, and a permanently greyed row for a repo that
 * has no dev server is noise in every search (Phase 71 Theme C).
 */
const HIDDEN_WHEN_DISABLED = new Set<CommandId>(['browser.openDevServer']);

/**
 * Studio's command rows: the frame's command source (Phase 123 Theme D — every command with a
 * handler), narrowed to the palette-safe list and with Studio's glyphs.
 */
export const STUDIO_COMMAND_OPTIONS: CommandSourceOptions = {
  include: (id, runtime) =>
    isPaletteSafe(id) &&
    !(HIDDEN_WHEN_DISABLED.has(id) && !runtime[id]?.enabled) &&
    // Phase 135 Theme C: a switched-off feature's commands leave the palette rather than grey out.
    runtime[id]?.disabledReason !== FEATURE_OFF_REASON,
  icon: (id) => COMMAND_ICONS[id],
};

export function createCommandSource(runtime: CommandRuntime, onSelect: () => void): PaletteSource {
  return createFrameCommandSource(runtime, onSelect, STUDIO_COMMAND_OPTIONS);
}

export function createViewsSource(onSelect: () => void): PaletteSource {
  return {
    key: 'views',
    items: () => {
      const disabled = useFeatureTogglesStore.getState().disabled;
      const navVisibility = effectiveNavVisibility(useUiStore.getState().navVisibility, disabled);
      const viewItems: PaletteItem[] = VIEW_IDS.filter((viewId) =>
        isNavViewVisible(navVisibility, viewId),
      ).map((viewId): PaletteItem => ({
        id: `view:${viewId}`,
        label: VIEW_LABELS[viewId],
        group: 'Views',
        icon: VIEW_ICON[viewId],
        keywords: VIEW_KEYWORDS[viewId],
        run: () => {
          onSelect();
          useUiStore.getState().setActiveView(viewId);
        },
      }));

      const settingsItems: PaletteItem[] = SETTINGS_PAGES.filter((page) => !isSettingsPageOff(disabled, page.id)).map((page): PaletteItem => ({
        id: `settings:${page.id}`,
        label: `Settings: ${page.label}`,
        group: 'Settings',
        icon: SETTINGS_PAGE_ICON[page.id],
        keywords: `preferences config ${page.label}`,
        run: () => {
          onSelect();
          useUiStore.getState().setActiveView('settings');
          useUiStore.getState().setSettingsPage(page.id);
        },
      }));

      return [...viewItems, ...settingsItems];
    },
  };
}

/**
 * Generated "Set …" / "Toggle …" rows from the settings registry (Phase 114 Theme F). Query-aware:
 * a row appears once the typed query names a setting; see `setting-rows.ts`.
 */
export function createSettingsSource(onSelect: () => void): PaletteSource {
  return {
    key: 'setting-values',
    items: (needle) => settingRows(needle ?? '', onSelect),
  };
}

/**
 * One entry per already-loaded ProjectV2 board (Phase 40 Theme F), plus the
 * built-in Repo issues source every repo has.
 *
 * `boards` is whatever `useForgeProjects` currently has cached — the caller
 * passes it with `enabled: false`, so opening the palette never itself
 * triggers a fetch. Picking an item opens Tasks on that specific board;
 * a board never fetched (Tasks has not been opened this session) simply has
 * no entry here.
 */
export function createProjectBoardsSource(
  boards: ForgeProject[],
  repoId: string | null,
  onSelect: () => void,
): PaletteSource {
  return {
    key: 'project-boards',
    items: () => {
      if (repoId === null || useFeatureTogglesStore.getState().disabled.includes('tasks')) return [];
      const repoIssues: PaletteItem = {
        id: `project-board:${REPO_ISSUES_SOURCE_ID}`,
        label: 'Repo issues',
        group: 'Task boards',
        icon: VIEW_ICON.tasks,
        keywords: 'issues repo tasks list',
        run: () => {
          onSelect();
          useUiStore.getState().openRepoIssues();
        },
      };
      return [
        repoIssues,
        ...boards.map((board): PaletteItem => ({
          id: `project-board:${board.id}`,
          label: board.title,
          group: 'Task boards',
          icon: VIEW_ICON.tasks,
          keywords: 'task board project kanban',
          run: () => {
            onSelect();
            useUiStore.getState().setActiveView('tasks');
            useUiStore.getState().setProjectBoard(repoId, board.id);
          },
        })),
      ];
    },
  };
}

/**
 * One entry per already-loaded repo issue — the list Tasks' Repo issues
 * source fetched, read with `enabled: false` like the boards above, so the
 * palette never fetches on open. Picking one opens the app-wide issue modal
 * over whatever is on screen, the same surface a Tasks row or the sidebar's
 * Issues section opens.
 */
export function createRepoIssuesSource(
  issues: readonly ForgeIssue[],
  repoId: string | null,
  onSelect: () => void,
): PaletteSource {
  return {
    key: 'repo-issues',
    items: () => {
      if (repoId === null || useFeatureTogglesStore.getState().disabled.includes('tasks')) return [];
      return issues.map((issue): PaletteItem => ({
        id: `repo-issue:${issue.number}`,
        label: `#${issue.number} ${issue.title}`,
        group: 'Issues',
        icon: GoIssueOpened,
        keywords: `issue ${issue.state} ${issue.labels.map((label) => label.name).join(' ')}`,
        run: () => {
          onSelect();
          openIssueModal({ repoId, number: issue.number, seed: issue });
        },
      }));
    },
  };
}

/**
 * One "Switch to <login> (<kind>)" row per NON-active forge account (Phase 90
 * Theme L) — the palette half of the account switcher, beside the chord-free
 * `account.switcher.open` command that opens its menu. Dynamic rather than a
 * command per account because an account id is runtime data `COMMANDS`
 * cannot name. The active account has no row: switching to where you already
 * are is not an action.
 *
 * `onSwitch` is the caller's `useSwitchForgeAccount().mutate`, so a palette
 * switch takes exactly the path a menu click does — cancel-then-invalidate,
 * repo scoping, gated `gh auth switch` and the hidden-repos toast included.
 */
export function createForgeAccountsSource(
  accounts: readonly ForgeAccount[],
  activeId: string | null,
  onSwitch: (id: string) => void,
  onSelect: () => void,
): PaletteSource {
  return {
    key: 'forge-accounts',
    items: () =>
      accounts
        .filter((account) => account.id !== activeId)
        .map((account): PaletteItem => ({
          id: `forge-account:${account.id}`,
          label: `Switch to ${account.login} (${account.kind})`,
          group: 'Accounts',
          icon: LuArrowRightLeft,
          detail: account.host,
          keywords: `account identity forge ${account.displayName ?? ''} ${account.host}`,
          run: () => {
            onSelect();
            onSwitch(account.id);
          },
        })),
  };
}

export function createReposSource(
  repos: RepoDescriptor[],
  worktrees: Worktree[],
  activeRepoId: string | null,
  onSelect: () => void,
): PaletteSource {
  return {
    key: 'repos',
    items: () => {
      const repoItems: PaletteItem[] = repos.map((repo): PaletteItem => ({
        id: `repo:${repo.id}`,
        label: repo.name,
        group: 'Repositories',
        icon: LuFolder,
        detail: repo.path,
        run: () => {
          onSelect();
          useUiStore.getState().selectRepo(repo.id);
        },
      }));

      const worktreeItems: PaletteItem[] = worktrees.map((wt): PaletteItem => ({
        id: `worktree:${wt.path}`,
        label: wt.branch ?? wt.path,
        group: 'Worktrees',
        icon: LuGitBranch,
        detail: wt.path,
        run: () => {
          onSelect();
          useUiStore.getState().selectWorktree(wt.path);
        },
      }));

      return [...repoItems, ...worktreeItems];
    },
  };
}

export function createTerminalSource(
  sessions: TerminalSession[],
  agents: AgentDefinition[],
  activeRepo: RepoDescriptor | null,
  onSelect: () => void,
): PaletteSource {
  return {
    key: 'sessions',
    items: () => {
      // 1. Switch to existing terminal sessions — every surface, loop
      // sessions included: the panel lists them all (`inMainPanel`), so
      // selecting any of them lands on a pane that renders it.
      const sessionItems: PaletteItem[] = sessions
        .map((sess): PaletteItem => {
          let icon: IconComponent = LuSquareTerminal;
          if (sess.kind === 'agent' && sess.agentId) {
            icon = resolveAgentIcon({ id: sess.agentId });
          }

          return {
            id: `session:${sess.id}`,
            // Fact 4: `sess.title` is the REPO name, not this session's own
            // label — `sessionLabel`'s own precedence, minus its `autoName`
            // arm (live renderer state this call site has no reason to read).
            label: sessionLabel(sess, undefined, agentLabelFor(sess.agentId, agents)),
            group: 'Terminal Sessions',
            icon,
            detail: sess.cwd,
            run: () => {
              onSelect();
              useUiStore.getState().setTerminalOpen(true);
              useTerminalStore.getState().setActive(sess.id);
            },
          };
        });

      // 2. Start new agent sessions
      const agentItems: PaletteItem[] = agents.map((agent): PaletteItem => {
        const Icon = resolveAgentIcon(agent);
        return {
          id: `agent:${agent.id}`,
          label: `Start ${agent.label}`,
          group: 'Agents',
          icon: Icon,
          run: () => {
            onSelect();
            const cwd = activeRepo?.path ?? '';
            const repoId = activeRepo?.id ?? '';
            startAgent({
              repoId,
              cwd,
              title: agent.label,
              prompt: '',
              agentId: agent.id,
              command: agent.command,
            });
          },
        };
      });

      return [...sessionItems, ...agentItems];
    },
  };
}

export function createRefsSource(
  refs: Ref[],
  onSelect: () => void,
  onCheckout: (ref: Ref) => void,
  onReveal: (ref: Ref) => void,
): PaletteSource {
  return {
    key: 'refs',
    items: () => {
      const items: PaletteItem[] = [];

      for (const ref of refs) {
        if (ref.kind === 'head') continue;

        let group = 'Local Branches';
        let icon: IconComponent = LuGitBranch;
        if (ref.kind === 'remoteBranch') {
          group = 'Remote Branches';
        } else if (ref.kind === 'tag') {
          group = 'Tags';
          icon = LuTag;
        }

        let detail: string | undefined;
        if (ref.upstream) {
          const parts: string[] = [ref.upstream.name];
          if (ref.upstream.ahead > 0) parts.push(`↑${ref.upstream.ahead}`);
          if (ref.upstream.behind > 0) parts.push(`↓${ref.upstream.behind}`);
          if (ref.upstream.gone) parts.push('[gone]');
          detail = parts.join(' ');
        } else if (ref.worktreePath) {
          detail = `checked out in ${ref.worktreePath}`;
        }

        // Action 1: Check out
        items.push({
          id: `ref:checkout:${ref.fullName}`,
          label: `Checkout: ${ref.name}`,
          group,
          icon,
          detail,
          keywords: `checkout switch branch ${ref.name}`,
          run: () => {
            onSelect();
            onCheckout(ref);
          },
        });

        // Action 2: Reveal in graph
        items.push({
          id: `ref:reveal:${ref.fullName}`,
          label: `Reveal in Graph: ${ref.name}`,
          group,
          icon: LuGitCommitVertical,
          detail: `Commit ${ref.sha.slice(0, 7)}`,
          keywords: `reveal find graph commit ${ref.name}`,
          run: () => {
            onSelect();
            onReveal(ref);
          },
        });
      }

      return items;
    },
  };
}

export function createFilesSource(files: string[], onSelect: () => void): PaletteSource {
  return {
    key: 'files',
    items: () => {
      return files.map((relPath): PaletteItem => {
        const lastSlash = relPath.lastIndexOf('/');
        const name = lastSlash >= 0 ? relPath.slice(lastSlash + 1) : relPath;
        const dir = lastSlash >= 0 ? relPath.slice(0, lastSlash) : '';

        return {
          id: `file:${relPath}`,
          label: relPath,
          group: 'Files',
          icon: LuFile,
          detail: dir.length > 0 ? dir : undefined,
          keywords: name,
          run: () => {
            onSelect();
            // Switch to files view
            useUiStore.getState().setActiveView('files');

            // Expand all ancestor directories in files tree
            if (dir.length > 0) {
              const segments = dir.split('/');
              const ancestors: string[] = [];
              let current = '';
              for (const seg of segments) {
                current = current.length > 0 ? `${current}/${seg}` : seg;
                ancestors.push(current);
              }
              useFilesStore.getState().expandDirs(ancestors);
            }

            // Select file in preview pane
            useFilesStore.getState().selectFile(relPath);
          },
        };
      });
    },
  };
}
