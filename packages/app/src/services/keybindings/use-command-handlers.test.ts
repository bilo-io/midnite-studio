import { createElement } from 'react';

import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_KEYMAP, type BranchStatus, type StatusResult } from '@midnite/studio-shared';

import { useAccountSwitcherStore } from '../../components/account-switcher-store';
import { useSetupStore } from '../../features/setup/setup-store';
import { DialogHost } from '../../components/dialog-host';
import { ToastHost } from '../../components/toast-host';
import { useSlidesStore } from '@midnite/studio-feature-slides/renderer';
import { useAgentProbeStore } from '../../features/agent/agent-probe-store';
import { useTerminalStore } from '../../features/terminal/terminal-store';
import { keys } from '../queries';
import { useFileEditorStore } from '../../store/file-editor-store';
import { useUiStore } from '../../store/ui-store';
import { useWorkflowRunCommandStore } from '@midnite/studio-feature-workflows/renderer';
import { useCommandHandlers } from './use-command-handlers';

const BRANCH_CLEAN: BranchStatus = {
  head: 'main',
  oid: 'abc123',
  upstream: 'origin/main',
  ahead: 0,
  behind: 0,
  detached: false,
  unborn: false,
};

const statusWith = (branch: Partial<BranchStatus>): StatusResult => ({
  branch: { ...BRANCH_CLEAN, ...branch },
  entries: [],
  inProgress: null,
});

const REPO_ID = 'repo-1';

const withProviders = (client: QueryClient) =>
  renderHook(() => useCommandHandlers(), {
    wrapper: ({ children }) =>
      createElement(
        QueryClientProvider,
        { client },
        // `ToastHost` joins `DialogHost` here because Phase 22 Theme H's
        // journal recording lives inside `useGitOp` — every command this
        // hook wires up that goes through it (`sync.fetch` among them) now
        // needs `useToasts()` in scope, same as it already needed
        // `useDialogs()`.
        createElement(DialogHost, null, createElement(ToastHost, null, children)),
      ),
  });

beforeEach(() => {
  useUiStore.setState({
    selectedRepoId: null,
    selectedWorktreePath: null,
    activeView: 'graph',
    terminalOpen: false,
    fabPanelOpen: false,
  });
  useFileEditorStore.setState({
    target: null,
    content: '',
    savedContent: '',
    version: null,
    pendingNav: null,
  });
  useSlidesStore.setState({ deck: null, activeMarkdown: null });
  useTerminalStore.setState({ sessions: [], activeId: null, states: {}, foregroundCommand: {} });
  useWorkflowRunCommandStore.setState({ handle: null });
});

describe('useCommandHandlers — no repo open', () => {
  it('disables repo.close, view.refresh, status.commit and the sync family, all for the same reason', () => {
    const { result } = withProviders(new QueryClient());
    const runtime = result.current;

    for (const id of ['repo.close', 'view.refresh', 'status.commit', 'sync.fetch', 'sync.pull', 'sync.push'] as const) {
      expect(runtime[id].enabled).toBe(false);
      expect(runtime[id].disabledReason).toBe('Open a repository first');
    }
  });

  it('disables terminal.new with no repo/worktree selected', () => {
    const { result } = withProviders(new QueryClient());
    expect(result.current['terminal.new'].enabled).toBe(false);
    expect(result.current['terminal.new'].disabledReason).toBe('Open a repository first');
  });

  it('disables terminal.close with no terminal session open', () => {
    const { result } = withProviders(new QueryClient());
    expect(result.current['terminal.close'].enabled).toBe(false);
    expect(result.current['terminal.close'].disabledReason).toBe('No terminal selected');
  });

  it('leaves navigation, terminal and repo.open enabled with nothing selected', () => {
    const { result } = withProviders(new QueryClient());
    const runtime = result.current;

    for (const id of [
      'terminal.toggle',
      'terminal.focus',
      'repos.toggle',
      'browser.toggle',
      'fab.toggle',
      'repo.open',
      'view.graph',
      'view.files',
      'graph.focus',
      'status.focus',
    ] as const) {
      expect(runtime[id].enabled).toBe(true);
    }
  });

  it('leaves op.abort and op.continue disabled, with a reason', () => {
    const { result } = withProviders(new QueryClient());
    const runtime = result.current;

    for (const id of ['op.abort', 'op.continue'] as const) {
      expect(runtime[id].enabled).toBe(false);
      expect(runtime[id].disabledReason?.length).toBeGreaterThan(0);
    }
  });

  it('enables the palette commands with nothing selected — Theme C built the surface', () => {
    const { result } = withProviders(new QueryClient());
    const runtime = result.current;

    for (const id of ['palette.open', 'palette.files'] as const) {
      expect(runtime[id].enabled).toBe(true);
    }
  });
});

describe('useCommandHandlers — file.save', () => {
  it('disables file.save with no file open for editing', () => {
    const { result } = withProviders(new QueryClient());
    expect(result.current['file.save'].enabled).toBe(false);
    expect(result.current['file.save'].disabledReason).toBe('No file open for editing');
  });

  it('disables file.save with a clean open file', () => {
    useFileEditorStore.getState().openFile(
      { repoId: REPO_ID, relPath: 'a.ts', key: 'a' },
      'content',
      { mtimeMs: 1, size: 7 },
    );
    const { result } = withProviders(new QueryClient());
    expect(result.current['file.save'].enabled).toBe(false);
    expect(result.current['file.save'].disabledReason).toBe('No unsaved changes');
  });

  it('enables file.save once the open file is dirty, and its run() saves it', () => {
    useFileEditorStore.getState().openFile(
      { repoId: REPO_ID, relPath: 'a.ts', key: 'a' },
      'content',
      { mtimeMs: 1, size: 7 },
    );
    useFileEditorStore.getState().edit('content, edited');
    const { result } = withProviders(new QueryClient());
    expect(result.current['file.save'].enabled).toBe(true);

    const save = vi.fn().mockResolvedValue({ ok: true });
    useFileEditorStore.setState({ save });
    result.current['file.save'].run();
    expect(save).toHaveBeenCalledOnce();
  });
});

describe('useCommandHandlers — a repo is selected', () => {
  const seededClient = (branch: Partial<BranchStatus>) => {
    const client = new QueryClient();
    client.setQueryData(keys.repos, [{ id: REPO_ID, name: 'demo', path: '/demo', worktrees: [] }]);
    client.setQueryData(keys.status(REPO_ID), statusWith(branch));
    return client;
  };

  it('enables repo.close and view.refresh', () => {
    useUiStore.setState({ selectedRepoId: REPO_ID });
    const { result } = withProviders(seededClient({}));
    expect(result.current['repo.close'].enabled).toBe(true);
    expect(result.current['view.refresh'].enabled).toBe(true);
  });

  it('disables status.commit off the working tree, with a reason that says where it is', () => {
    useUiStore.setState({ selectedRepoId: REPO_ID, activeView: 'graph', graphSelection: null });
    const { result: offTree } = withProviders(seededClient({}));
    expect(offTree.current['status.commit'].enabled).toBe(false);
    expect(offTree.current['status.commit'].disabledReason).toBe(
      'Open the working copy in the graph to commit',
    );
  });

  it('status.focus (Mod+2) opens the graph with the working-copy panel expanded', () => {
    useUiStore.setState({ selectedRepoId: REPO_ID, activeView: 'files', graphSelection: null });
    const before = useUiStore.getState().graphWorkingCopyReveal;
    const { result } = withProviders(seededClient({}));
    act(() => result.current['status.focus'].run());
    const state = useUiStore.getState();
    expect(state.activeView).toBe('graph');
    expect(state.graphSelection).toEqual({ kind: 'working-tree' });
    // The reveal request is what `openWorkingCopyInGraph` alone bumps.
    expect(state.graphWorkingCopyReveal).toBe(before + 1);
  });

  it("enables status.commit on the graph while its inline working-copy panel is open", () => {
    useUiStore.setState({
      selectedRepoId: REPO_ID,
      activeView: 'graph',
      graphSelection: { kind: 'working-tree' },
    });
    const { result: open } = withProviders(seededClient({}));
    expect(open.current['status.commit'].enabled).toBe(true);

    // A commit's panel is not a commit box.
    useUiStore.setState({ graphSelection: { kind: 'commit', sha: 'abc' } });
    const { result: commit } = withProviders(seededClient({}));
    expect(commit.current['status.commit'].enabled).toBe(false);
    useUiStore.setState({ graphSelection: null });
  });

  it('enables panel.back/forward on Councils and Projects, disabled everywhere else', () => {
    useUiStore.setState({ activeView: 'graph' });
    const { result: elsewhere } = withProviders(seededClient({}));
    expect(elsewhere.current['panel.back'].enabled).toBe(false);
    expect(elsewhere.current['panel.forward'].enabled).toBe(false);

    useUiStore.setState({ activeView: 'councils' });
    const { result: councils } = withProviders(seededClient({}));
    expect(councils.current['panel.back'].enabled).toBe(true);
    expect(councils.current['panel.forward'].enabled).toBe(true);

    // Phase 50 Theme D: the board's own card panel-stack joins Councils as a
    // registrant of `active-panel.ts`.
    useUiStore.setState({ activeView: 'tasks' });
    const { result: projects } = withProviders(seededClient({}));
    expect(projects.current['panel.back'].enabled).toBe(true);
    expect(projects.current['panel.forward'].enabled).toBe(true);
  });

  it('wires sync.* through the same syncAffordances rules the sync cluster uses', () => {
    useUiStore.setState({ selectedRepoId: REPO_ID });
    const { result } = withProviders(seededClient({ behind: 2, ahead: 0 }));
    expect(result.current['sync.pull'].enabled).toBe(true);
    expect(result.current['sync.push'].enabled).toBe(false);
    expect(result.current['sync.push'].disabledReason).toBe('Nothing to push.');
  });
});

// The commit half (actually opening a plain shell, or an agent session) now
// lives in `TerminalSwitcherOverlay` — see `terminal-switcher-overlay.test.tsx`.
// `run()` here only opens or advances the HUD, mirroring `browser.toggle`'s
// own split between the command that puts the switcher up and the overlay
// that commits it.
describe('useCommandHandlers — terminal.new', () => {
  beforeEach(() => {
    useUiStore.setState({ terminalSwitcherOpen: false, terminalSwitcherIndex: 5 });
  });

  it('opens the Mod+T switcher HUD, highlighted on "Terminal", rather than acting immediately', () => {
    useUiStore.setState({
      selectedRepoId: REPO_ID,
      selectedWorktreePath: '/repos/demo',
      terminalOpen: false,
    });
    const client = new QueryClient();
    client.setQueryData(keys.repos, [{ id: REPO_ID, name: 'demo', path: '/demo', worktrees: [] }]);
    const { result } = withProviders(client);

    expect(result.current['terminal.new'].enabled).toBe(true);
    result.current['terminal.new'].run();

    expect(useUiStore.getState()).toMatchObject({
      terminalSwitcherOpen: true,
      terminalSwitcherIndex: 0,
    });
    // Nothing opens yet — that is the overlay's commit, on releasing Mod.
    expect(useTerminalStore.getState().sessions).toHaveLength(0);
    expect(useUiStore.getState().terminalOpen).toBe(false);
  });

  it('cycles the switcher highlight instead of reopening it, while it is already up', () => {
    useUiStore.setState({
      selectedRepoId: REPO_ID,
      selectedWorktreePath: '/repos/demo',
      terminalSwitcherOpen: true,
      terminalSwitcherIndex: 0,
    });
    const client = new QueryClient();
    client.setQueryData(keys.repos, [{ id: REPO_ID, name: 'demo', path: '/demo', worktrees: [] }]);
    const { result } = withProviders(client);

    result.current['terminal.new'].run();

    expect(useUiStore.getState()).toMatchObject({
      terminalSwitcherOpen: true,
      terminalSwitcherIndex: 1,
    });
  });

  it('cycles through local models too, then wraps back to "Terminal"', () => {
    useUiStore.setState({
      selectedRepoId: REPO_ID,
      selectedWorktreePath: '/repos/demo',
      terminalSwitcherOpen: true,
      terminalSwitcherIndex: 0,
    });
    useAgentProbeStore.setState({
      status: [{ id: 'claude', installed: true, resolvedPath: '/bin/claude' }],
      probe: 'ready',
      pushed: true,
    });
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(['agents'], [{ id: 'claude', label: 'Claude', command: 'claude', args: [], accent: '#D97757' }]);
    client.setQueryData(['ollama-models'], [{ name: 'qwen3:14b' }, { name: 'llama3.2' }]);
    const { result } = withProviders(client);

    const visited = [1, 2, 3, 4].map(() => {
      result.current['terminal.new'].run();
      return useUiStore.getState().terminalSwitcherIndex;
    });
    expect(visited).toEqual([1, 2, 3, 0]);
  });
});

describe('useCommandHandlers — terminal.close', () => {
  it('closes the selected session when nothing is running in its foreground', () => {
    useTerminalStore.getState().openSession({
      kind: 'shell',
      title: 'demo',
      cwd: '/repos/demo',
      repoId: REPO_ID,
    });
    const { result } = withProviders(new QueryClient());

    expect(result.current['terminal.close'].enabled).toBe(true);
    result.current['terminal.close'].run();

    expect(useTerminalStore.getState().sessions).toHaveLength(0);
  });
});

describe('useCommandHandlers — fab.toggle', () => {
  // Re-pointed (Phase 58 Theme F): `fab.toggle` used to toggle the Loops
  // panel directly; it now toggles the quick-access menu the panel sits
  // behind (Theme E), which is what its `L` row opens the Loops panel via.
  it('toggles the quick-access menu, not the FAB panel directly', () => {
    const { result } = withProviders(new QueryClient());
    expect(useUiStore.getState().quickAccessOpen).toBe(false);

    result.current['fab.toggle'].run();
    expect(useUiStore.getState().quickAccessOpen).toBe(true);
    expect(useUiStore.getState().fabPanelOpen).toBe(false);

    result.current['fab.toggle'].run();
    expect(useUiStore.getState().quickAccessOpen).toBe(false);
  });

  // Ad hoc (this task): the panel-docked branch — the chord takes you back
  // out the same way it took you in, rather than reopening the menu on top
  // of an already-open panel.
  it('closes the Loops panel instead, when it is already open and docked', () => {
    useUiStore.setState({ fabPanelOpen: true, fabDetached: false });
    const { result } = withProviders(new QueryClient());

    result.current['fab.toggle'].run();

    expect(useUiStore.getState().fabPanelOpen).toBe(false);
    // The menu is not what closed it, and never opened either.
    expect(useUiStore.getState().quickAccessOpen).toBe(false);
  });

  it('opens the quick-access menu, unchanged, when the Loops panel is open but detached', () => {
    useUiStore.setState({ fabPanelOpen: true, fabDetached: true });
    const { result } = withProviders(new QueryClient());

    result.current['fab.toggle'].run();

    // A detached panel lives in its own window and is not showing here, so
    // this chord still opens the menu for it — and leaves the detached
    // panel's own open flag untouched.
    expect(useUiStore.getState().quickAccessOpen).toBe(true);
    expect(useUiStore.getState().fabPanelOpen).toBe(true);
  });
});

describe('useCommandHandlers — browser.toggle', () => {
  beforeEach(() => {
    useUiStore.setState({
      browserOpen: false,
      browserLayout: 'full',
      browserSwitcherOpen: false,
      browserSwitcherSelected: 'full',
    });
  });

  it('closes an already-open browser immediately, same as the pre-switcher toggle', () => {
    useUiStore.setState({ browserOpen: true, browserLayout: 'right' });
    const { result } = withProviders(new QueryClient());

    result.current['browser.toggle'].run();

    expect(useUiStore.getState()).toMatchObject({
      browserOpen: false,
      browserSwitcherOpen: false,
    });
  });

  it('opens the switcher HUD, not the browser directly, when the browser is closed', () => {
    const { result } = withProviders(new QueryClient());

    result.current['browser.toggle'].run();

    expect(useUiStore.getState()).toMatchObject({
      browserOpen: false,
      browserSwitcherOpen: true,
    });
  });

  it('cycles the switcher selection instead of reopening it, while it is already up', () => {
    useUiStore.setState({ browserSwitcherOpen: true, browserSwitcherSelected: 'full' });
    const { result } = withProviders(new QueryClient());

    result.current['browser.toggle'].run();

    expect(useUiStore.getState()).toMatchObject({
      browserSwitcherOpen: true,
      browserSwitcherSelected: 'left',
    });
  });
});

describe('useCommandHandlers — companion.toggle', () => {
  // The same close-when-docked treatment as `fab.toggle` above.
  it('closes the Companion panel when it is already open and docked', () => {
    useUiStore.setState({
      companionEnabled: true,
      companionPanelOpen: true,
      companionDetached: false,
    });
    const { result } = withProviders(new QueryClient());

    result.current['companion.toggle'].run();

    expect(useUiStore.getState().companionPanelOpen).toBe(false);
  });

  it('opens the Companion panel when it is closed', () => {
    useUiStore.setState({
      companionEnabled: true,
      companionPanelOpen: false,
      companionDetached: false,
    });
    const { result } = withProviders(new QueryClient());

    result.current['companion.toggle'].run();

    expect(useUiStore.getState().companionPanelOpen).toBe(true);
  });

  it('is unaffected by the docked check while detached — unchanged behaviour', () => {
    useUiStore.setState({
      companionEnabled: true,
      companionPanelOpen: true,
      companionDetached: true,
    });
    const { result } = withProviders(new QueryClient());

    result.current['companion.toggle'].run();

    // Not docked (it's detached), so this falls to the existing
    // `toggleCompanionPanel()` fallback — same result a plain toggle from
    // "open" always produced here, before this task.
    expect(useUiStore.getState().companionPanelOpen).toBe(false);
  });

  it('stays disabled while the companion is switched off, regardless of panel state', () => {
    useUiStore.setState({ companionEnabled: false, companionPanelOpen: false });
    const { result } = withProviders(new QueryClient());

    expect(result.current['companion.toggle'].enabled).toBe(false);
  });
});

describe('useCommandHandlers — notes.toggle', () => {
  it('toggles the Notes modal', () => {
    const { result } = withProviders(new QueryClient());
    expect(useUiStore.getState().notesOpen).toBe(false);

    result.current['notes.toggle'].run();
    expect(useUiStore.getState().notesOpen).toBe(true);

    result.current['notes.toggle'].run();
    expect(useUiStore.getState().notesOpen).toBe(false);
  });
});

describe('useCommandHandlers — markdown.presentAsSlides', () => {
  it('disables it with no active markdown surface in view', () => {
    const { result } = withProviders(new QueryClient());
    expect(result.current['markdown.presentAsSlides'].enabled).toBe(false);
    expect(result.current['markdown.presentAsSlides'].disabledReason).toBe('No markdown in view');
  });

  it('enables it once a surface sets activeMarkdown, and run() delegates to presentActive()', () => {
    useSlidesStore.setState({ activeMarkdown: { content: '# Title', label: 'a.md' } });
    const { result } = withProviders(new QueryClient());
    expect(result.current['markdown.presentAsSlides'].enabled).toBe(true);

    const presentActive = vi.spyOn(useSlidesStore.getState(), 'presentActive');
    result.current['markdown.presentAsSlides'].run();
    expect(presentActive).toHaveBeenCalledOnce();
  });
});

describe('useCommandHandlers — workflow.run', () => {
  it('is always enabled, and navigates to Workflows with no workflow open', () => {
    const { result } = withProviders(new QueryClient());
    expect(result.current['workflow.run'].enabled).toBe(true);

    result.current['workflow.run'].run();
    expect(useUiStore.getState().activeView).toBe('workflows');
  });

  it('navigates AND calls the registered handle once a workflow is open', () => {
    const run = vi.fn();
    useWorkflowRunCommandStore.getState().register({ run });
    const { result } = withProviders(new QueryClient());

    result.current['workflow.run'].run();

    expect(useUiStore.getState().activeView).toBe('workflows');
    expect(run).toHaveBeenCalledOnce();
  });
});

describe('useCommandHandlers — the reload pair', () => {
  /**
   * Both stay enabled with nothing open, deliberately: a reload is the one
   * command that has to work when the app has wedged itself, and it needs no
   * repository to be meaningful.
   */
  it('reloads plainly, and bypasses the cache on the hard variant', () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'midniteStudio', {
      value: { window: { reload } },
      configurable: true,
    });
    try {
      const { result } = withProviders(new QueryClient());
      expect(result.current['app.reload'].enabled).toBe(true);
      expect(result.current['app.hardReload'].enabled).toBe(true);

      result.current['app.reload'].run();
      expect(reload).toHaveBeenLastCalledWith(false);

      result.current['app.hardReload'].run();
      expect(reload).toHaveBeenLastCalledWith(true);
    } finally {
      Reflect.deleteProperty(window, 'midniteStudio');
    }
  });

  it('is a no-op rather than a throw with no preload bridge', () => {
    const { result } = withProviders(new QueryClient());
    expect(() => result.current['app.reload'].run()).not.toThrow();
  });
});

describe('useCommandHandlers — setup.open (Phase 98 Theme A)', () => {
  it('asks the setup overlay to open at its intro', () => {
    useSetupStore.setState({ requested: false, startPageId: 'forges' });
    const { result } = withProviders(new QueryClient());
    const command = result.current['setup.open'];
    expect(command.enabled).toBe(true);
    command.run();
    expect(useSetupStore.getState()).toMatchObject({ requested: true, startPageId: null });
    useSetupStore.setState({ requested: false, startPageId: null });
  });
});

describe('useCommandHandlers — account.switcher.open (Phase 90 Theme L)', () => {
  it('asks the mounted switcher to open wherever it is placed', () => {
    useUiStore.setState({ forgeSwitcherPlacement: 'rail-bottom' });
    useAccountSwitcherStore.setState({ openRequest: 0 });
    const { result } = withProviders(new QueryClient());
    const command = result.current['account.switcher.open'];
    expect(command.enabled).toBe(true);
    command.run();
    expect(useAccountSwitcherStore.getState().openRequest).toBe(1);
    expect(useUiStore.getState().activeView).toBe('graph');
  });

  it("falls back to Settings ▸ Accounts when the placement is 'hidden'", () => {
    useUiStore.setState({ forgeSwitcherPlacement: 'hidden' });
    useAccountSwitcherStore.setState({ openRequest: 0 });
    const { result } = withProviders(new QueryClient());
    result.current['account.switcher.open'].run();
    expect(useAccountSwitcherStore.getState().openRequest).toBe(0);
    expect(useUiStore.getState().activeView).toBe('settings');
    expect(useUiStore.getState().settingsPage).toBe('accounts');
    useUiStore.setState({ forgeSwitcherPlacement: 'titlebar-right' });
  });
});

// Twin of the deleted e2e `tasks-repo-issues.spec.ts` (Phase 82 Theme C wave 7): the chord is bound,
// and its handler lands Tasks on the built-in Repo issues source for the selected repository.
describe('useCommandHandlers — view.issues alias', () => {
  it('binds Mod+Shift+i to view.issues', () => {
    expect(DEFAULT_KEYMAP.find((b) => b.chord === 'Mod+Shift+i')?.command).toBe('view.issues');
  });

  it('opens Tasks on Repo issues for the selected repository', () => {
    useUiStore.setState({ selectedRepoId: REPO_ID, activeView: 'graph' });
    const { result } = withProviders(new QueryClient());
    expect(result.current['view.issues'].enabled).toBe(true);
    act(() => result.current['view.issues'].run());
    expect(useUiStore.getState().activeView).toBe('tasks');
    expect(useUiStore.getState().projectBoardByRepo[REPO_ID]).toBe('midnite:repo-issues');
  });
});

// Twin of the deleted e2e `activity-timeline.spec.ts` chord test (Phase 82 Theme C wave 7).
describe('useCommandHandlers — activity.toggle', () => {
  it('binds Mod+Shift+a and toggles the activity timeline open and shut', () => {
    expect(DEFAULT_KEYMAP.find((b) => b.chord === 'Mod+Shift+a')?.command).toBe('activity.toggle');
    useUiStore.setState({ activityTimelineOpen: false });
    const { result } = withProviders(new QueryClient());
    act(() => result.current['activity.toggle'].run());
    expect(useUiStore.getState().activityTimelineOpen).toBe(true);
    act(() => result.current['activity.toggle'].run());
    expect(useUiStore.getState().activityTimelineOpen).toBe(false);
  });
});
