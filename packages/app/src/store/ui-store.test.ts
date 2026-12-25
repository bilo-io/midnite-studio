import { beforeEach, describe, expect, it, vi } from 'vitest';

import { toggleRepoSection } from '../features/repos/view-sections';
import { useFileEditorStore } from './file-editor-store';
import {
  DEFAULT_AGENT_SKILLS,
  DEFAULT_COLLAPSED_REPO_SECTIONS,
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_LAYOUT,
  mediaLayoutKeys,
  pathForView,
  readSessionActiveView,
  SESSION_ACTIVE_VIEW_KEY,
  SETTINGS_GROUPS,
  SETTINGS_PAGES,
  useUiStore,
  viewForPath,
  VIEW_IDS,
  writeSessionActiveView,
} from './ui-store';
import { flushNow } from './debounced-storage';

/** The ui slice's write is debounced (Phase 77 Theme C): flush before reading what it persisted. */
const persistedUi = (): string | null => {
  flushNow();
  return localStorage.getItem('midnite-studio.ui');
};

const reset = () =>
  useUiStore.setState({
    activeView: 'graph',
    selectedRepoId: null,
    selectedWorktreePath: null,
    graphSelection: null,
    reposOpen: true,
    terminalOpen: false,
    terminalMaximized: false,
    terminalSidebarSide: 'right',
    terminalDock: 'bottom',
    browserOpen: false,
    browserLayout: 'full',
    browserLauncherOpen: false,
    layout: DEFAULT_LAYOUT,
    graphColumns: DEFAULT_GRAPH_COLUMNS,
    navMode: 'auto',
    collapsedNavSections: [],
    collapsedSettingsGroups: [],
    collapsedRepoSections: [...DEFAULT_COLLAPSED_REPO_SECTIONS],
    sectionFilters: {},
    graphRefFilter: [],
    graphAuthorFilter: [],
    graphTheme: 'git-graph',
    agentSkills: DEFAULT_AGENT_SKILLS,
    primaryAgent: 'claude',
    primaryModelByAgent: {},
    skillExecutionMode: 'interactive',
  });

describe('useUiStore', () => {
  beforeEach(reset);

  it('clears worktree and commit selection when the repo changes', () => {
    // Both are scoped to a repo; carrying them across would show the new repo's
    // graph with the old repo's commit selected — and every lookup by sha would
    // miss.
    const store = useUiStore.getState();
    store.selectRepo('repo-a');
    useUiStore.getState().selectWorktree('/a/wt');
    useUiStore.getState().selectCommit('abc');

    useUiStore.getState().selectRepo('repo-b');

    expect(useUiStore.getState()).toMatchObject({
      selectedRepoId: 'repo-b',
      selectedWorktreePath: null,
      graphSelection: null,
    });
  });

  it('selecting a stash clears a commit selection and vice versa', () => {
    useUiStore.getState().selectCommit('abc');
    expect(useUiStore.getState().graphSelection).toEqual({ kind: 'commit', sha: 'abc' });

    useUiStore.getState().selectStash('stash@{0}');
    expect(useUiStore.getState().graphSelection).toEqual({
      kind: 'stash',
      selector: 'stash@{0}',
    });

    useUiStore.getState().selectCommit(null);
    expect(useUiStore.getState().graphSelection).toBeNull();
  });

  it('selecting a conflicted path clears a commit selection and vice versa (Phase 47 Theme D)', () => {
    useUiStore.getState().selectCommit('abc');
    expect(useUiStore.getState().graphSelection).toEqual({ kind: 'commit', sha: 'abc' });

    useUiStore.getState().selectConflict('src/f.txt');
    expect(useUiStore.getState().graphSelection).toEqual({
      kind: 'conflict',
      path: 'src/f.txt',
    });

    useUiStore.getState().selectCommit('def');
    expect(useUiStore.getState().graphSelection).toEqual({ kind: 'commit', sha: 'def' });

    useUiStore.getState().selectConflict(null);
    expect(useUiStore.getState().graphSelection).toBeNull();
  });

  it('toggles the terminal', () => {
    useUiStore.getState().toggleTerminal();
    expect(useUiStore.getState().terminalOpen).toBe(true);
    useUiStore.getState().toggleTerminal();
    expect(useUiStore.getState().terminalOpen).toBe(false);
  });

  // Open by default, unlike the terminal: it is the app's primary object list,
  // so the toggle's first press must HIDE it rather than reveal it.
  it('toggles the repositories sidebar, starting from shown', () => {
    expect(useUiStore.getState().reposOpen).toBe(true);
    useUiStore.getState().toggleRepos();
    expect(useUiStore.getState().reposOpen).toBe(false);
    useUiStore.getState().toggleRepos();
    expect(useUiStore.getState().reposOpen).toBe(true);
  });
});

describe('navigation guarded by an open, dirty file editor (Phase 24 D)', () => {
  beforeEach(() => {
    useFileEditorStore.setState({
      target: null,
      content: '',
      savedContent: '',
      version: null,
      pendingNav: null,
    });
    useUiStore.setState({
      activeView: 'files',
      selectedRepoId: null,
      selectedWorktreePath: null,
    });
  });

  const openDirtyFile = () => {
    useFileEditorStore.getState().openFile({ repoId: 'r1', relPath: 'a.ts', key: 'a' }, 'x', {
      mtimeMs: 1,
      size: 1,
    });
    useFileEditorStore.getState().edit('x edited');
  };

  it('setActiveView applies immediately with no dirty editor open', () => {
    useUiStore.getState().setActiveView('graph');
    expect(useUiStore.getState().activeView).toBe('graph');
  });

  it('setActiveView defers until the guard resolves when a file is dirty', () => {
    openDirtyFile();
    useUiStore.getState().setActiveView('graph');
    expect(useUiStore.getState().activeView).toBe('files'); // unchanged — still waiting
    expect(useFileEditorStore.getState().pendingNav).not.toBeNull();

    useFileEditorStore.getState().resolvePendingDiscard();
    expect(useUiStore.getState().activeView).toBe('graph');
  });

  it('setActiveView de-maximises the terminal when switching views', () => {
    useUiStore.setState({ terminalMaximized: true, terminalOpen: true });
    useUiStore.getState().setActiveView('actions');
    expect(useUiStore.getState().activeView).toBe('actions');
    expect(useUiStore.getState().terminalMaximized).toBe(false);
    // Terminal remains open — only the maximised state is cleared.
    expect(useUiStore.getState().terminalOpen).toBe(true);
  });

  it('setActiveView leaves terminalMaximized alone when already on the target view', () => {
    useUiStore.setState({ terminalMaximized: true, terminalOpen: true, activeView: 'graph' });
    useUiStore.getState().setActiveView('graph'); // same view — no-op
    expect(useUiStore.getState().terminalMaximized).toBe(true);
  });

  it('selectRepo and selectWorktree defer the same way', () => {
    openDirtyFile();
    useUiStore.getState().selectRepo('other-repo');
    expect(useUiStore.getState().selectedRepoId).toBeNull();

    useFileEditorStore.getState().resolvePendingDiscard();
    expect(useUiStore.getState().selectedRepoId).toBe('other-repo');
  });
});

describe('view paths', () => {
  it('round-trips every view', () => {
    // Derived from VIEW_IDS rather than a literal list: the round-trip is only
    // worth asserting if it cannot be true for four views and untested for the
    // three that were added later.
    for (const view of VIEW_IDS) {
      expect(viewForPath(pathForView(view))).toBe(view);
    }
  });

  it('falls back to the graph for an unknown path', () => {
    expect(viewForPath('/nope')).toBe('graph');
  });

  it('gives the three Phase 19 views paths of their own', () => {
    // Their own, and distinct: the chain this replaced answered `graph` for
    // anything it had not been taught, which for three new views would have
    // meant three rail links that all looked like the graph.
    expect(viewForPath('/dashboard')).toBe('dashboard');
    expect(viewForPath('/actions')).toBe('actions');
    expect(viewForPath('/tests')).toBe('tests');
  });
});

describe('phase 19 store additions', () => {
  beforeEach(reset);

  it('starts every view on its own default — no entry means "whatever this view does"', () => {
    expect(useUiStore.getState().sectionFilters).toEqual({});
  });

  it('keeps each view\'s sidebar narrowing separate', () => {
    // Filtering Actions down to its two sections and wanting the whole tree in
    // Tests are unrelated decisions; one flag for both would make each undo
    // the other.
    useUiStore.getState().setSectionFilter('actions', false);
    useUiStore.getState().setSectionFilter('tests', true);

    expect(useUiStore.getState().sectionFilters).toEqual({
      actions: false,
      tests: true,
    });
  });

  it('persists the narrowing, like the sections a user folded away', () => {
    useUiStore.getState().setSectionFilter('actions', false);

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: { sectionFilters: Record<string, boolean> };
    };
    expect(saved.state.sectionFilters).toEqual({ actions: false });
  });

  it('resets every override at once, back to the sparse map', () => {
    // `{}`, not each view's default written out: an absent entry keeps meaning
    // "whatever this view does", so a default that changes later still applies.
    useUiStore.getState().setSectionFilter('actions', false);
    useUiStore.getState().setSectionFilter('tests', true);

    useUiStore.getState().resetSectionFilters();

    expect(useUiStore.getState().sectionFilters).toEqual({});
  });

  it('fills in views a stored payload predates', () => {
    // A payload written before a view existed must not replace the whole map
    // and leave the newer views without their defaults.
    const merged = useUiStore.persist.getOptions().merge?.(
      { sectionFilters: { changes: false } },
      useUiStore.getState(),
    ) as { sectionFilters: Record<string, boolean> };

    expect(merged.sectionFilters).toEqual({ changes: false });
  });
});

describe('navVisibility (sidenav feature flags)', () => {
  beforeEach(reset);

  it('starts with every destination visible — no entry means shown', () => {
    expect(useUiStore.getState().navVisibility).toEqual({});
  });

  it('stores only hidden views and drops an entry when shown again', () => {
    useUiStore.getState().setNavViewVisible('graph', false);
    expect(useUiStore.getState().navVisibility).toEqual({ graph: false });

    useUiStore.getState().setNavViewVisible('graph', true);
    expect(useUiStore.getState().navVisibility).toEqual({});
  });

  it('persists hidden destinations', () => {
    useUiStore.getState().setNavViewVisible('sessions', false);

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: { navVisibility: Record<string, boolean> };
    };
    expect(saved.state.navVisibility).toEqual({ sessions: false });
  });

  it('v20 → v21 migration seeds an empty map', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({}, 20) as { navVisibility: Record<string, boolean> };
    expect(migrated.navVisibility).toEqual({});
  });

  it('v23 → v24 migration points saved prompts at the renamed midnite skills', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.(
      {
        agentSkills: {
          execBacklog: '/midnite-exec',
          execAdhoc: '/midnite-exec-adhoc',
          execSwarm: '/midnite-exec-swarm',
          loopBrainstorm: '/loop /midnite-brainstorm',
          prReview: '/pr-review',
        },
      },
      23,
    ) as { agentSkills: Record<string, string> };
    expect(migrated.agentSkills).toEqual({
      execBacklog: '/midnite-build',
      execAdhoc: '/midnite-build-adhoc',
      execSwarm: '/midnite-fleet',
      loopBrainstorm: '/loop /midnite-plan',
      prReview: '/midnite-pr-review',
    });
  });

  it('v37 → v38 migration points saved PR prompts at the midnite skills', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.(
      { agentSkills: { prReview: '/pr-review', loopPrFeedback: '/loop /pr-feedback', prAudit: '/midnite-pr-audit' } },
      37,
    ) as { agentSkills: Record<string, string> };
    expect(migrated.agentSkills).toEqual({
      prReview: '/midnite-pr-review',
      loopPrFeedback: '/loop /midnite-pr-feedback',
      prAudit: '/midnite-pr-audit',
    });
  });

  it('merge sanitizes unknown keys through parseNavVisibility', () => {
    const merged = useUiStore.persist.getOptions().merge?.(
      { navVisibility: { graph: false, files: true, bogus: false } },
      useUiStore.getState(),
    ) as { navVisibility: Record<string, boolean> };

    expect(merged.navVisibility).toEqual({ graph: false });
  });
});

describe('phase 16 store additions', () => {
  beforeEach(reset);

  it('persists the settings page, so reopening Settings lands where you were', () => {
    useUiStore.getState().setSettingsPage('agent');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };
    expect(saved.state.settingsPage).toBe('agent');
  });

  it('gives the Files view a persisted, merge-filled tree pane', () => {
    // A pre-16 payload has no filesTreeWidth — the merge must refill it from
    // the defaults. Checked before the store is touched, while `current` still
    // carries the default width.
    const merged = useUiStore.persist.getOptions().merge?.(
      { layout: { reposWidth: 300 } },
      useUiStore.getState(),
    ) as { layout: Record<string, number> };
    expect(merged.layout.filesTreeWidth).toBe(DEFAULT_LAYOUT.filesTreeWidth);

    useUiStore.getState().setLayout('filesTreeWidth', 260);
    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: { layout: Record<string, number> };
    };
    expect(saved.state.layout.filesTreeWidth).toBe(260);
  });

  it('gives every Media tab persisted, merge-filled explorer and detail widths (Phase 99 A)', () => {
    const merged = useUiStore.persist.getOptions().merge?.(
      { layout: { reposWidth: 300 } },
      useUiStore.getState(),
    ) as { layout: Record<string, number> };
    for (const tab of ['doc', 'image', 'video', 'audio'] as const) {
      const keys = mediaLayoutKeys(tab);
      expect(merged.layout[keys.explorer]).toBe(DEFAULT_LAYOUT[keys.explorer]);
      expect(merged.layout[keys.detail]).toBe(DEFAULT_LAYOUT[keys.detail]);
    }

    useUiStore.getState().setLayout('mediaVideoExplorerWidth', 250);
    useUiStore.getState().setLayout('mediaDocDetailWidth', 350);
    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: { layout: Record<string, number> };
    };
    expect(saved.state.layout.mediaVideoExplorerWidth).toBe(250);
    expect(saved.state.layout.mediaDocDetailWidth).toBe(350);
    // Per tab: the Doc drag did not move Video's detail pane.
    expect(saved.state.layout.mediaVideoDetailWidth).toBe(DEFAULT_LAYOUT.mediaVideoDetailWidth);
  });

  it('migrates a v28 blob holding `video` onto Media ▸ Video (Phase 99 A)', () => {
    const migrated = useUiStore.persist.getOptions().migrate?.(
      {
        layout: { reposWidth: 300, videoProjectListWidth: 260, videoDetailWidth: 400 },
        navVisibility: { video: false, graph: true },
        sectionFilters: { video: true },
        settingsPage: 'video',
      },
      28,
    ) as Record<string, unknown> & { layout: Record<string, number> };
    expect(migrated.layout.mediaVideoExplorerWidth).toBe(260);
    expect(migrated.layout.mediaVideoDetailWidth).toBe(400);
    expect(migrated.layout).not.toHaveProperty('videoProjectListWidth');
    expect(migrated.navVisibility).toEqual({ media: false, graph: true });
    expect(migrated.sectionFilters).toEqual({ media: true });
    expect(migrated.settingsPage).toBe('media');
    expect(migrated.mediaTab).toBe('video');
  });

  it('routes a legacy `video` path and session view to Media', () => {
    expect(viewForPath('/video')).toBe('media');
    sessionStorage.setItem(SESSION_ACTIVE_VIEW_KEY, 'video');
    expect(readSessionActiveView()).toBe('media');
    sessionStorage.removeItem(SESSION_ACTIVE_VIEW_KEY);
  });

  it('migrates a v29 blob naming the removed Changes view onto the graph', () => {
    const migrated = useUiStore.persist.getOptions().migrate?.(
      {
        layout: { reposWidth: 300, changesListWidth: 420 },
        navVisibility: { changes: false, graph: true },
        sectionFilters: { changes: true, actions: false },
        activeView: 'changes',
      },
      29,
    ) as Record<string, unknown> & { layout: Record<string, number> };
    expect(migrated.layout).toEqual({ reposWidth: 300 });
    expect(migrated.navVisibility).toEqual({ graph: true });
    expect(migrated.sectionFilters).toEqual({ actions: false });
    expect(migrated.activeView).toBe('graph');
  });

  it('routes a legacy `changes` path and session view to the graph', () => {
    expect(viewForPath('/changes')).toBe('graph');
    sessionStorage.setItem(SESSION_ACTIVE_VIEW_KEY, 'changes');
    expect(readSessionActiveView()).toBe('graph');
    sessionStorage.removeItem(SESSION_ACTIVE_VIEW_KEY);
  });

  it('openWorkingCopyInGraph lands on the graph with the working-copy panel expanded', () => {
    useUiStore.setState({
      activeView: 'files',
      viewHistory: ['files'],
      viewHistoryIndex: 0,
      graphSelection: { kind: 'commit', sha: 'abc' },
    });
    const before = useUiStore.getState().graphWorkingCopyReveal;
    useUiStore.getState().openWorkingCopyInGraph();
    const state = useUiStore.getState();
    expect(state.activeView).toBe('graph');
    expect(state.graphSelection).toEqual({ kind: 'working-tree' });
    expect(state.graphWorkingCopyReveal).toBe(before + 1);
    // A navigation like any other: Back returns to where it came from.
    expect(state.viewHistory.at(-1)).toBe('graph');
    useUiStore.getState().goBack();
    expect(useUiStore.getState().activeView).toBe('files');
  });

  it('openWorkingCopyInGraph re-requests the reveal when already on the graph', () => {
    useUiStore.setState({ activeView: 'graph', graphSelection: { kind: 'working-tree' } });
    const before = useUiStore.getState().graphWorkingCopyReveal;
    useUiStore.getState().openWorkingCopyInGraph();
    expect(useUiStore.getState().graphWorkingCopyReveal).toBe(before + 1);
  });

  it('openWorkingCopyInGraph retargets the repo and checkout it is given', () => {
    useUiStore.setState({
      activeView: 'files',
      selectedRepoId: 'r1',
      selectedWorktreePath: null,
      graphRefFilter: ['refs/heads/x'],
    });
    useUiStore.getState().openWorkingCopyInGraph({ repoId: 'r2', worktreePath: '/w/feature' });
    let state = useUiStore.getState();
    expect(state.selectedRepoId).toBe('r2');
    expect(state.selectedWorktreePath).toBe('/w/feature');
    // A repo switch still clears the old repo's ref filter.
    expect(state.graphRefFilter).toEqual([]);
    expect(state.graphSelection).toEqual({ kind: 'working-tree' });

    // Same repo: keeps its filters, moves only the checkout.
    useUiStore.setState({ graphRefFilter: ['refs/heads/y'] });
    useUiStore.getState().openWorkingCopyInGraph({ repoId: 'r2', worktreePath: '/w/main' });
    state = useUiStore.getState();
    expect(state.selectedWorktreePath).toBe('/w/main');
    expect(state.graphRefFilter).toEqual(['refs/heads/y']);
  });

  it('openMedia switches tab and view; pane collapse is per tab', () => {
    useUiStore.getState().openMedia('audio');
    expect(useUiStore.getState().activeView).toBe('media');
    expect(useUiStore.getState().mediaTab).toBe('audio');
    useUiStore.getState().setMediaPaneCollapsed('audio', 'detail', true);
    expect(useUiStore.getState().mediaPaneCollapsed.audio?.detail).toBe(true);
    expect(useUiStore.getState().mediaPaneCollapsed.doc?.detail).toBeUndefined();
  });

  it('does not persist the active view — a launch starts on the graph', () => {
    useUiStore.getState().setActiveView('files');
    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };
    expect(saved.state).not.toHaveProperty('activeView');
  });
});

/**
 * A reload preserves the view (`app.reload`/`app.hardReload`) while a full
 * restart still opens on Graph — the split `sessionStorage` gives for free
 * over the `localStorage`-backed `PersistedUi` slice above. `readSessionActiveView`/
 * `writeSessionActiveView` are the read/write pair `INITIAL_ACTIVE_VIEW` and the
 * store's own `subscribe` call use; testing them directly proves the fallback
 * rules without reimporting the module to re-run that one-time boot read.
 */
describe('the reload-surviving active view (sessionStorage)', () => {
  beforeEach(() => sessionStorage.clear());

  it('reads back a view it was asked to write', () => {
    writeSessionActiveView('database');
    expect(readSessionActiveView()).toBe('database');
  });

  it('falls back to the default for an id VIEW_IDS no longer recognizes', () => {
    sessionStorage.setItem(SESSION_ACTIVE_VIEW_KEY, 'some-removed-view');
    expect(readSessionActiveView()).toBe('graph');
  });

  it('falls back to the default with nothing stored — a first launch', () => {
    expect(sessionStorage.getItem(SESSION_ACTIVE_VIEW_KEY)).toBeNull();
    expect(readSessionActiveView()).toBe('graph');
  });

  it('writes through on every setActiveView call, unlike the localStorage slice', () => {
    useUiStore.getState().setActiveView('sessions');
    expect(sessionStorage.getItem(SESSION_ACTIVE_VIEW_KEY)).toBe('sessions');
  });

  it('writes through goBack/goForward as well as setActiveView', () => {
    useUiStore.getState().setActiveView('database');
    useUiStore.getState().setActiveView('settings');
    expect(sessionStorage.getItem(SESSION_ACTIVE_VIEW_KEY)).toBe('settings');

    useUiStore.getState().goBack();
    expect(useUiStore.getState().activeView).toBe('database');
    expect(sessionStorage.getItem(SESSION_ACTIVE_VIEW_KEY)).toBe('database');

    useUiStore.getState().goForward();
    expect(useUiStore.getState().activeView).toBe('settings');
    expect(sessionStorage.getItem(SESSION_ACTIVE_VIEW_KEY)).toBe('settings');
  });

  it('survives storage that throws (private mode, blocked site data)', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('The operation is insecure.');
    });
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('The operation is insecure.');
    });

    expect(() => writeSessionActiveView('files')).not.toThrow();
    expect(readSessionActiveView()).toBe('graph');

    setItem.mockRestore();
    getItem.mockRestore();
  });
});

describe('persistence', () => {
  beforeEach(reset);

  /**
   * The exclusions are the contract, and `terminalOpen` is no longer one of
   * them.
   *
   * It used to be, on the grounds that restoring it would spawn a login shell
   * unasked. Sessions now restore dead — a saved transcript with no process
   * behind it — so there is nothing to spawn, and losing every terminal on each
   * launch was the worse half of the trade. A ref filter still cannot survive a
   * restart: it would present a truncated history as the whole truth.
   */
  it('persists geometry and chrome but nothing session-scoped', () => {
    useUiStore.getState().setLayout('reposWidth', 300);
    useUiStore.getState().setGraphRefFilter(['refs/heads/main']);
    useUiStore.getState().selectCommit('abc123');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };

    expect(saved.state.layout).toMatchObject({ reposWidth: 300 });
    expect(saved.state).not.toHaveProperty('graphRefFilter');
    expect(saved.state).not.toHaveProperty('graphSelection');
  });

  it('persists the terminal chrome, so a restart reopens what was open', () => {
    useUiStore.getState().setTerminalOpen(true);
    useUiStore.getState().toggleTerminalMaximized();
    useUiStore.getState().setTerminalSidebarSide('left');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };

    expect(saved.state.terminalOpen).toBe(true);
    expect(saved.state.terminalMaximized).toBe(true);
    expect(saved.state.terminalSidebarSide).toBe('left');
  });

  it('docks the terminal at the bottom by default and toggles to the right and back', () => {
    expect(useUiStore.getState().terminalDock).toBe('bottom');
    useUiStore.getState().toggleTerminalDock();
    expect(useUiStore.getState().terminalDock).toBe('right');
    useUiStore.getState().toggleTerminalDock();
    expect(useUiStore.getState().terminalDock).toBe('bottom');
  });

  it('persists the terminal dock and its right-docked width', () => {
    useUiStore.getState().setTerminalDock('right');
    useUiStore.getState().setLayout('terminalWidth', 600);
    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: { terminalDock: string; layout: { terminalWidth: number } };
    };
    expect(saved.state.terminalDock).toBe('right');
    expect(saved.state.layout.terminalWidth).toBe(600);
  });

  it('persists a hidden repositories sidebar, so it stays hidden across a restart', () => {
    useUiStore.getState().setReposOpen(false);

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };

    expect(saved.state.reposOpen).toBe(false);
  });

  it('clears the ref filter when the repo changes', () => {
    useUiStore.getState().setGraphRefFilter(['refs/heads/feat-x']);
    useUiStore.getState().selectRepo('repo-b');
    expect(useUiStore.getState().graphRefFilter).toEqual([]);
  });

  it('fills in panes a stored payload predates', () => {
    // A payload written before a pane existed must gain the new key from the
    // defaults, not leave it undefined — `width: undefined` reaches the DOM as
    // a collapsed panel.
    const merged = useUiStore.persist.getOptions().merge?.(
      { layout: { reposWidth: 300 } },
      useUiStore.getState(),
    ) as { layout: Record<string, number> };

    expect(merged.layout.reposWidth).toBe(300);
    expect(merged.layout.terminalHeight).toBe(DEFAULT_LAYOUT.terminalHeight);
    expect(merged.layout.knowledgeFiltersWidth).toBe(DEFAULT_LAYOUT.knowledgeFiltersWidth);
    expect(merged.layout.knowledgeDetailWidth).toBe(DEFAULT_LAYOUT.knowledgeDetailWidth);
    expect(merged.layout.workflowListWidth).toBe(DEFAULT_LAYOUT.workflowListWidth);
    expect(merged.layout.workflowDetailWidth).toBe(DEFAULT_LAYOUT.workflowDetailWidth);
  });

  it('updates knowledge graph layout sizes via setLayout', () => {
    useUiStore.getState().setLayout('knowledgeFiltersWidth', 350);
    expect(useUiStore.getState().layout.knowledgeFiltersWidth).toBe(350);

    useUiStore.getState().setLayout('knowledgeDetailWidth', 450);
    expect(useUiStore.getState().layout.knowledgeDetailWidth).toBe(450);
  });

  it('persists the browser pane state and the layout it was opened in', () => {
    useUiStore.getState().openBrowser('right');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };

    expect(saved.state.browserOpen).toBe(true);
    expect(saved.state.browserLayout).toBe('right');
  });

  it('does not persist the launcher — a modal restored on launch is one nobody asked for', () => {
    useUiStore.getState().toggleBrowser();

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };

    expect(useUiStore.getState().browserLauncherOpen).toBe(true);
    expect(saved.state).not.toHaveProperty('browserLauncherOpen');
  });

  it('opening the browser goes through the launcher, closing it does not', () => {
    // The asymmetry is the point: where the pane goes changes the shape of
    // the whole window, so `toggleBrowser` from closed asks first and
    // `openBrowser` is what actually shows it. Closing is unambiguous.
    useUiStore.getState().toggleBrowser();
    expect(useUiStore.getState().browserLauncherOpen).toBe(true);
    expect(useUiStore.getState().browserOpen).toBe(false);

    useUiStore.getState().openBrowser('left');
    expect(useUiStore.getState()).toMatchObject({
      browserOpen: true,
      browserLayout: 'left',
      browserLauncherOpen: false,
    });

    useUiStore.getState().toggleBrowser();
    expect(useUiStore.getState().browserOpen).toBe(false);
    expect(useUiStore.getState().browserLauncherOpen).toBe(false);
  });

  it('a second toggle while the launcher is up dismisses it', () => {
    useUiStore.getState().toggleBrowser();
    useUiStore.getState().toggleBrowser();

    expect(useUiStore.getState().browserLauncherOpen).toBe(false);
    expect(useUiStore.getState().browserOpen).toBe(false);
  });

  it('the layout of an open pane can be changed without closing it', () => {
    useUiStore.getState().openBrowser('full');
    useUiStore.getState().setBrowserLayout('right');

    expect(useUiStore.getState()).toMatchObject({ browserOpen: true, browserLayout: 'right' });
  });

  it('cycles through layouts and commits from the browser switcher', () => {
    useUiStore.setState({ browserOpen: false, browserLayout: 'full', browserSwitcherOpen: false });

    // Opening switcher advances from current 'full' to 'left'
    useUiStore.getState().openBrowserSwitcher();
    expect(useUiStore.getState().browserSwitcherOpen).toBe(true);
    expect(useUiStore.getState().browserSwitcherSelected).toBe('left');

    // Cycling steps forward to 'right', then wraps to 'full'
    useUiStore.getState().cycleBrowserSwitcher(1);
    expect(useUiStore.getState().browserSwitcherSelected).toBe('right');
    useUiStore.getState().cycleBrowserSwitcher(1);
    expect(useUiStore.getState().browserSwitcherSelected).toBe('full');

    // Committing sets the layout and opens the browser
    useUiStore.getState().commitBrowserSwitcher();
    expect(useUiStore.getState()).toMatchObject({
      browserOpen: true,
      browserLayout: 'full',
      browserSwitcherOpen: false,
    });
  });

  it('closing the browser switcher dismisses without changing layout or open state', () => {
    useUiStore.setState({ browserOpen: false, browserLayout: 'left', browserSwitcherOpen: false });

    useUiStore.getState().openBrowserSwitcher();
    useUiStore.getState().cycleBrowserSwitcher(1);
    useUiStore.getState().closeBrowserSwitcher();

    expect(useUiStore.getState()).toMatchObject({
      browserOpen: false,
      browserLayout: 'left',
      browserSwitcherOpen: false,
    });
  });

  it('does not persist the browser switcher — ephemeral HUD', () => {
    useUiStore.getState().openBrowserSwitcher();

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };

    expect(useUiStore.getState().browserSwitcherOpen).toBe(true);
    expect(saved.state).not.toHaveProperty('browserSwitcherOpen');
    expect(saved.state).not.toHaveProperty('browserSwitcherSelected');
  });

  it('cycles the highlight and resets it on open — the Mod+T terminal/agent switcher', () => {
    useUiStore.setState({ terminalSwitcherOpen: false, terminalSwitcherIndex: 0 });

    // Opening always starts on "Terminal" (index 0), regardless of any prior
    // highlight — unlike the browser switcher, there is no "current session
    // kind" to advance past.
    useUiStore.setState({ terminalSwitcherIndex: 2 });
    useUiStore.getState().openTerminalSwitcher();
    expect(useUiStore.getState()).toMatchObject({ terminalSwitcherOpen: true, terminalSwitcherIndex: 0 });

    // Cycling wraps within `count`.
    useUiStore.getState().cycleTerminalSwitcher(1, 3);
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(1);
    useUiStore.getState().cycleTerminalSwitcher(1, 3);
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(2);
    useUiStore.getState().cycleTerminalSwitcher(1, 3);
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(0);

    // Wraps backward too.
    useUiStore.getState().cycleTerminalSwitcher(-1, 3);
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(2);
  });

  it('jumps the highlight directly and closes without acting — the Mod+T switcher', () => {
    useUiStore.getState().openTerminalSwitcher();
    useUiStore.getState().setTerminalSwitcherIndex(2);
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(2);

    useUiStore.getState().closeTerminalSwitcher();
    expect(useUiStore.getState().terminalSwitcherOpen).toBe(false);
  });

  it('does not persist the Mod+T terminal/agent switcher — ephemeral HUD', () => {
    useUiStore.getState().openTerminalSwitcher();

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };

    expect(useUiStore.getState().terminalSwitcherOpen).toBe(true);
    expect(saved.state).not.toHaveProperty('terminalSwitcherOpen');
    expect(saved.state).not.toHaveProperty('terminalSwitcherIndex');
  });

  it('defaults browserOpen to false for a payload written before the key existed', () => {
    // No version bump for this key: `merge` already spreads a persisted
    // payload over the defaults, so an older blob with no `browserOpen` key
    // picks it up from the initial state rather than arriving `undefined`.
    const merged = useUiStore.persist.getOptions().merge?.(
      { reposOpen: false },
      useUiStore.getState(),
    ) as { browserOpen: boolean };

    expect(merged.browserOpen).toBe(false);
  });
});

describe('phase 14 store additions', () => {
  beforeEach(reset);

  it('persists the graph style but neither filter', () => {
    // The style is a preference; a filter that silently survived a restart
    // would present a dimmed or truncated view as the whole truth.
    useUiStore.getState().setGraphTheme('gitkraken');
    useUiStore.getState().setGraphAuthorFilter(['ada@example.com']);

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };

    expect(saved.state.graphTheme).toBe('gitkraken');
    expect(saved.state).not.toHaveProperty('graphAuthorFilter');
    expect(saved.state).not.toHaveProperty('graphRefFilter');
  });

  it('clears the author filter when the repo changes', () => {
    useUiStore.getState().setGraphAuthorFilter(['ada@example.com']);
    useUiStore.getState().selectRepo('repo-b');
    expect(useUiStore.getState().graphAuthorFilter).toEqual([]);
  });

  it('drops the retired author column width on the v1 to v2 migration', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.(
      { graphColumns: { author: 160, date: 112, sha: 64 } },
      1,
    ) as { graphColumns: Record<string, number> };

    expect(migrated.graphColumns).not.toHaveProperty('author');
    expect(migrated.graphColumns.date).toBe(112);
  });

  it('leaves an already-migrated payload alone', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const payload = { graphColumns: { branchTag: 200, date: 112, sha: 64 } };
    expect(migrate?.(payload, 2)).toBe(payload);
  });

  it('renames the retired sparkline timeline style to area on v5 to v6', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const style = (persisted: Record<string, unknown>, version: number) =>
      (migrate?.(persisted, version) as { activityTimelineStyle?: string }).activityTimelineStyle;

    expect(style({ activityTimelineStyle: 'sparkline' }, 5)).toBe('area');
    // The other two styles kept their ids, and a payload already on v6 is
    // never rewritten.
    expect(style({ activityTimelineStyle: 'heatmap' }, 5)).toBe('heatmap');
    expect(style({ activityTimelineStyle: 'sparkline' }, 6)).toBe('sparkline');
  });

  // Phase 71 Theme A. `linkTarget` decides whether every hand-off link in the
  // app opens in the embedded browser or leaves for the system one, so a
  // payload that migrates without it would silently fall back to whatever
  // `??` happened to be nearest a read site.
  it('seeds linkTarget to in-app on the v9 to v10 migration', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const linkTarget = (persisted: Record<string, unknown>, version: number) =>
      (migrate?.(persisted, version) as { linkTarget?: string }).linkTarget;

    expect(linkTarget({ browserLayout: 'full' }, 9)).toBe('in-app');
    // Sibling keys survive, and an explicit choice already on v10 is never
    // rewritten back to the default.
    expect(migrate?.({ browserLayout: 'left' }, 9)).toMatchObject({ browserLayout: 'left' });
    expect(linkTarget({ linkTarget: 'system' }, 10)).toBe('system');
  });

  // Phase 70 Theme A. `activeEnvironmentByRepo` remembers which environment
  // was selected per repo — a payload from before this phase has none.
  it('seeds an empty activeEnvironmentByRepo map on the v10 to v11 migration', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const activeEnvironmentByRepo = (persisted: Record<string, unknown>, version: number) =>
      (migrate?.(persisted, version) as { activeEnvironmentByRepo?: Record<string, string | null> })
        .activeEnvironmentByRepo;

    expect(activeEnvironmentByRepo({ linkTarget: 'in-app' }, 10)).toEqual({});
    // Sibling keys survive, and a payload already on v11 is never rewritten.
    expect(migrate?.({ linkTarget: 'in-app' }, 10)).toMatchObject({ linkTarget: 'in-app' });
    expect(activeEnvironmentByRepo({ activeEnvironmentByRepo: { 'repo-1': 'prod' } }, 11)).toEqual({
      'repo-1': 'prod',
    });
  });
});


describe('grouped settings navigation', () => {
  beforeEach(reset);

  it('files every page into a group that exists', () => {
    // The sidebar renders group-first — `SETTINGS_PAGES.filter(by group)` — so a
    // page carrying a group id no header declares renders nowhere at all, and
    // does so silently. There is no runtime check for it; this is the check.
    const groups = new Set(SETTINGS_GROUPS.map((group) => group.id));
    for (const page of SETTINGS_PAGES) {
      expect(groups, `page "${page.id}"`).toContain(page.group);
    }
  });

  it('gives every group at least one page', () => {
    // The other direction: the view skips an empty group rather than drawing a
    // header over nothing, so an empty one is dead weight, not a broken screen.
    for (const group of SETTINGS_GROUPS) {
      expect(
        SETTINGS_PAGES.filter((page) => page.group === group.id),
        `group "${group.id}"`,
      ).not.toHaveLength(0);
    }
  });

  it('registers the MCP server page (Phase 57 Theme F)', () => {
    // Three registration points, per the phase doc: `SettingsPageId` itself,
    // `SETTINGS_PAGES`, and `settings-view.tsx`'s `PAGE_CONTENT` record. The
    // first is asserted here at compile time (this file wouldn't typecheck
    // with `page: 'mcp'` below if the union lacked it); `PAGE_CONTENT` and
    // `nav-icons.ts`'s `SETTINGS_PAGE_ICON` are both `Record<SettingsPageId, …>`,
    // so tsc already refuses to build with 'mcp' missing from either — the one
    // gap nothing else catches is `SETTINGS_PAGES` itself, a plain array a
    // missing row leaves silently short. That's what this actually checks.
    expect(SETTINGS_PAGES.find((page) => page.id === 'mcp')).toBeTruthy();
  });

  it('registers the Trash Safety page, in the git group (Phase 74 Theme D)', () => {
    // Same reasoning as the MCP registration test above: `SETTINGS_PAGES` is
    // the one registration point a missing entry leaves silently short.
    const page = SETTINGS_PAGES.find((p) => p.id === 'trashSafety');
    expect(page).toBeTruthy();
    expect(page?.group).toBe('git');
  });

  it('toggles a settings group shut and open again', () => {
    useUiStore.getState().toggleSettingsGroup('tools');
    expect(useUiStore.getState().collapsedSettingsGroups).toEqual(['tools']);

    useUiStore.getState().toggleSettingsGroup('tools');
    expect(useUiStore.getState().collapsedSettingsGroups).toEqual([]);
  });

  it('collapses groups independently', () => {
    useUiStore.getState().toggleSettingsGroup('tools');
    useUiStore.getState().toggleSettingsGroup('system');
    useUiStore.getState().toggleSettingsGroup('tools');

    expect(useUiStore.getState().collapsedSettingsGroups).toEqual(['system']);
  });

  it('persists which groups are folded shut', () => {
    // Arranged chrome, like `collapsedNavSections`: a user who folded Tools away
    // should not have to fold it away again on every launch.
    useUiStore.getState().toggleSettingsGroup('system');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };
    expect(saved.state.collapsedSettingsGroups).toEqual(['system']);
  });

  it('starts a group added after the stored payload was written open', () => {
    // Storing only the collapsed ones is what buys this: a payload predating a
    // group says nothing about it, and saying nothing means open.
    const merged = useUiStore.persist.getOptions().merge?.(
      { collapsedSettingsGroups: ['tools'] },
      useUiStore.getState(),
    ) as { collapsedSettingsGroups: string[] };

    expect(merged.collapsedSettingsGroups).toEqual(['tools']);
    expect(merged.collapsedSettingsGroups).not.toContain('general');
  });
});

describe('repo section folds', () => {
  beforeEach(reset);

  it('defaults to everything collapsed except tags and forge', () => {
    expect(useUiStore.getState().collapsedRepoSections).toEqual([
      'worktrees',
      'branches',
      'local',
      'remotes',
      'stashes',
    ]);
  });

  it('toggles a section shut and open again in the shared config', () => {
    toggleRepoSection('tags');
    expect(useUiStore.getState().collapsedRepoSections).toContain('tags');

    toggleRepoSection('tags');
    expect(useUiStore.getState().collapsedRepoSections).not.toContain('tags');
  });

  it('closing a parent section does not write anything to its children', () => {
    useUiStore.setState({ collapsedRepoSections: [] });
    toggleRepoSection('branches');

    expect(useUiStore.getState().collapsedRepoSections).toEqual(['branches']);
  });

  it("joins RemoteGroup's composite keys in the same shared config", () => {
    useUiStore.setState({ collapsedRepoSections: [] });
    // Not a `SectionKey` — the untyped primitive is the only way in.
    useUiStore.getState().toggleRepoSectionKey('remotes:origin');
    expect(useUiStore.getState().collapsedRepoSections).toEqual(['remotes:origin']);
  });

  it('persists the shared fold config to localStorage', () => {
    toggleRepoSection('tags');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };
    expect(saved.state.collapsedRepoSections).toEqual([
      ...DEFAULT_COLLAPSED_REPO_SECTIONS,
      'tags',
    ]);
  });

  it('migrates a pre-v41 object fold map to the default shared fold config without losing sibling keys', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.(
      { collapsedNavSections: ['workspace'], collapsedRepoSections: { 'repo-a': ['tags'] }, graphColumns: { branchTag: 200 } },
      40,
    ) as { collapsedNavSections: string[]; collapsedRepoSections: string[] };

    expect(migrated.collapsedRepoSections).toEqual([...DEFAULT_COLLAPSED_REPO_SECTIONS]);
    expect(migrated.collapsedNavSections).toEqual(['workspace']);
  });
});

describe('the nav-mode lock', () => {
  beforeEach(reset);

  it('moves between all three modes', () => {
    // Three, not two: the rail's own chevron is a deliberate two-state pin
    // (`auto` ⇄ `expanded`), and the Appearance control is the only route to
    // `collapsed`. The store has to carry all three regardless of which
    // control is driving.
    expect(useUiStore.getState().navMode).toBe('auto');

    useUiStore.getState().setNavMode('expanded');
    expect(useUiStore.getState().navMode).toBe('expanded');

    useUiStore.getState().setNavMode('collapsed');
    expect(useUiStore.getState().navMode).toBe('collapsed');

    useUiStore.getState().setNavMode('auto');
    expect(useUiStore.getState().navMode).toBe('auto');
  });

  it('persists the mode, so a locked rail is still locked next launch', () => {
    // The whole point of a lock is that it outlives the session that set it —
    // a pin the app forgets is a hover preference with extra steps. `navMode`
    // is in `partialize` for exactly this, and nothing else asserted it.
    useUiStore.getState().setNavMode('expanded');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };
    expect(saved.state.navMode).toBe('expanded');
  });

  it('leaves a payload that predates the setting on auto', () => {
    // The failure this guards is not a crash but a launch: booting into a rail
    // locked open — or worse, locked shut — that the user never asked for,
    // because the merge left the field undefined and `AppFrame` fell back to
    // something other than the store's own default.
    const merged = useUiStore.persist.getOptions().merge?.(
      { collapsedNavSections: ['workspace'] },
      useUiStore.getState(),
    ) as { navMode: string };

    expect(merged.navMode).toBe('auto');
  });
});

describe('the midnite menu\'s skills', () => {
  beforeEach(reset);

  it('points each entry at a default that Settings can move', () => {
    expect(useUiStore.getState().agentSkills.execBacklog).toBe('/midnite-build');

    useUiStore.getState().setAgentSkill('execBacklog', '/midnite-address-issue');

    // One entry moves; all others are untouched.
    expect(useUiStore.getState().agentSkills).toEqual({
      ...DEFAULT_AGENT_SKILLS,
      execBacklog: '/midnite-address-issue',
    });
  });

  it('persists the whole record, so a launch reads back what was configured', () => {
    useUiStore.getState().setAgentSkill('brainstorm', '/midnite-ideate --wide');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };
    expect(saved.state.agentSkills).toEqual({
      ...DEFAULT_AGENT_SKILLS,
      brainstorm: '/midnite-ideate --wide',
    });
  });

  it('fills an entry the stored payload predates, rather than leaving it undefined', () => {
    /*
      The reason `merge` re-spreads this record. zustand's default shallow merge
      would replace the whole object with the stored one, and a payload written
      before a later entry existed carries no key for it — which reaches the
      shell as `claude 'undefined'`, a prompt rather than a crash.
    */
    const merged = useUiStore.persist.getOptions().merge?.(
      { agentSkills: { execBacklog: '/midnite-address-issue' } },
      useUiStore.getState(),
    ) as { agentSkills: Record<string, string> };

    expect(merged.agentSkills.execBacklog).toBe('/midnite-address-issue');
    expect(merged.agentSkills.loopPrFeedback).toBe(DEFAULT_AGENT_SKILLS.loopPrFeedback);
  });
});

describe('the primary agent', () => {
  beforeEach(reset);

  it('defaults to claude, and Settings can move it', () => {
    expect(useUiStore.getState().primaryAgent).toBe('claude');

    useUiStore.getState().setPrimaryAgent('codex');

    expect(useUiStore.getState().primaryAgent).toBe('codex');
  });

  it('persists across a reload', () => {
    useUiStore.getState().setPrimaryAgent('agy');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };
    expect(saved.state.primaryAgent).toBe('agy');
  });

  it('falls back to the default when the stored payload predates the field', () => {
    const merged = useUiStore.persist.getOptions().merge?.({}, useUiStore.getState()) as {
      primaryAgent: string;
    };

    expect(merged.primaryAgent).toBe('claude');
  });

  it('manages primaryModelByAgent and setPrimaryModel', () => {
    expect(useUiStore.getState().primaryModelByAgent).toEqual({});

    useUiStore.getState().setPrimaryModel('claude', 'sonnet-5-5');
    expect(useUiStore.getState().primaryModelByAgent).toEqual({ claude: 'sonnet-5-5' });

    useUiStore.getState().setPrimaryModel('claude', null);
    expect(useUiStore.getState().primaryModelByAgent).toEqual({ claude: null });
  });

  it('sets both primary agent and model together with setPrimaryAgentAndModel', () => {
    useUiStore.getState().setPrimaryAgentAndModel('codex', 'gpt-5-mini');
    expect(useUiStore.getState().primaryAgent).toBe('codex');
    expect(useUiStore.getState().primaryModelByAgent['codex']).toBe('gpt-5-mini');

    useUiStore.getState().setPrimaryAgentAndModel('agy');
    expect(useUiStore.getState().primaryAgent).toBe('agy');
    // Model for agy should remain undefined or untouched
    expect(useUiStore.getState().primaryModelByAgent['agy']).toBeUndefined();
  });
});

describe('the skill execution mode', () => {
  beforeEach(reset);

  it('defaults to interactive, and Settings can toggle to headless', () => {
    expect(useUiStore.getState().skillExecutionMode).toBe('interactive');

    useUiStore.getState().setSkillExecutionMode('headless');

    expect(useUiStore.getState().skillExecutionMode).toBe('headless');
  });

  it('persists across a reload', () => {
    useUiStore.getState().setSkillExecutionMode('headless');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: Record<string, unknown>;
    };
    expect(saved.state.skillExecutionMode).toBe('headless');
  });

  it('falls back to interactive when the stored payload predates the field', () => {
    const merged = useUiStore.persist.getOptions().merge?.({}, useUiStore.getState()) as {
      skillExecutionMode: string;
    };

    expect(merged.skillExecutionMode).toBe('interactive');
  });
});

describe('project view state, keyed by project (Phase 52 Theme D)', () => {
  beforeEach(() => {
    reset();
    useUiStore.setState({ projectViewByProject: {}, projectBoardByRepo: {} });
  });

  it('has no entry until a project has ever been touched', () => {
    expect(useUiStore.getState().projectViewByProject['proj-1']).toBeUndefined();
  });

  it('merges a patch over the previous view rather than replacing it', () => {
    useUiStore.getState().setProjectView('proj-1', { groupFieldId: 'f1' });
    useUiStore.getState().setProjectView('proj-1', { sort: { fieldId: 'f2', direction: 'asc' } });

    expect(useUiStore.getState().projectViewByProject['proj-1']).toMatchObject({
      groupFieldId: 'f1',
      sort: { fieldId: 'f2', direction: 'asc' },
    });
  });

  it('holds independent state per project', () => {
    useUiStore.getState().setProjectView('proj-1', { groupFieldId: 'f1' });
    useUiStore.getState().setProjectView('proj-2', { groupFieldId: 'f2' });

    expect(useUiStore.getState().projectViewByProject['proj-1']?.groupFieldId).toBe('f1');
    expect(useUiStore.getState().projectViewByProject['proj-2']?.groupFieldId).toBe('f2');
  });

  it('survives switching the active repo — it is keyed by project, not repo', () => {
    useUiStore.getState().setProjectView('proj-1', { groupFieldId: 'f1' });
    useUiStore.getState().selectRepo('repo-b');

    expect(useUiStore.getState().projectViewByProject['proj-1']?.groupFieldId).toBe('f1');
  });

  it('the same project opened from a second repo shows the same view state', () => {
    useUiStore.getState().setProjectBoard('repo-a', 'proj-1');
    useUiStore.getState().setProjectView('proj-1', { groupFieldId: 'f1' });

    useUiStore.getState().setProjectBoard('repo-b', 'proj-1');

    expect(useUiStore.getState().projectViewByProject['proj-1']?.groupFieldId).toBe('f1');
  });

  it('persists the map', () => {
    useUiStore.getState().setProjectView('proj-1', { groupFieldId: 'f1' });

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: { projectViewByProject: Record<string, { groupFieldId: string | null }> };
    };
    expect(saved.state.projectViewByProject['proj-1']).toMatchObject({ groupFieldId: 'f1' });
  });

  it('a payload predating the key merges in as an empty map, not undefined', () => {
    const merged = useUiStore.persist.getOptions().merge?.({}, useUiStore.getState()) as {
      projectViewByProject: Record<string, unknown>;
    };
    expect(merged.projectViewByProject).toEqual({});
  });

  it('migrates a pre-v7 payload by seeding an empty map', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({}, 6) as { projectViewByProject: Record<string, unknown> };
    expect(migrated.projectViewByProject).toEqual({});
  });

  it('the LRU evicts oldest-first once past the cap', () => {
    for (let i = 0; i < 21; i += 1) {
      useUiStore.getState().setProjectView(`p${i}`, { groupFieldId: 'f' });
    }

    const keys = Object.keys(useUiStore.getState().projectViewByProject);
    expect(keys).toHaveLength(20);
    expect(keys).not.toContain('p0');
    expect(keys).toContain('p20');
  });
});

describe('v7 -> v8 migration (Phase 55)', () => {
  it('seeds all four *Detached flags false, disturbing no sibling key', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({ selectedRepoId: 'repo-1' }, 7) as {
      selectedRepoId: string;
      terminalDetached: boolean;
      reposDetached: boolean;
      fabDetached: boolean;
      browserDetached: boolean;
    };
    expect(migrated.terminalDetached).toBe(false);
    expect(migrated.reposDetached).toBe(false);
    expect(migrated.fabDetached).toBe(false);
    expect(migrated.browserDetached).toBe(false);
    expect(migrated.selectedRepoId).toBe('repo-1');
  });

  it('a pre-v8 payload with no popout to be detached from loads all four false', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({}, 6) as { terminalDetached: boolean; browserDetached: boolean };
    expect(migrated.terminalDetached).toBe(false);
    expect(migrated.browserDetached).toBe(false);
  });

  it('leaves an already-v8 payload alone', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const payload = { terminalDetached: true, reposDetached: false, fabDetached: false, browserDetached: false };
    expect(migrate?.(payload, 8)).toBe(payload);
  });

  it('a persisted version-7 blob round-trips through the real store with the flags seeded', () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({ state: { selectedRepoId: 'repo-legacy' }, version: 7 }),
    );
    void useUiStore.persist.rehydrate();
    expect(useUiStore.getState().terminalDetached).toBe(false);
    expect(useUiStore.getState().reposDetached).toBe(false);
    expect(useUiStore.getState().fabDetached).toBe(false);
    expect(useUiStore.getState().browserDetached).toBe(false);
    expect(useUiStore.getState().selectedRepoId).toBe('repo-legacy');
  });
});

describe('v8 -> v9 migration (Phase 64 Theme C)', () => {
  it('seeds the five editor preferences, disturbing no sibling key', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({ selectedRepoId: 'repo-1' }, 8) as {
      selectedRepoId: string;
      editorFontFamily: string;
      editorFontSize: number;
      editorMinimap: boolean;
      editorTabSize: number;
      editorWordWrap: boolean;
    };
    expect(migrated.editorFontFamily).toBe('');
    expect(migrated.editorFontSize).toBe(13);
    expect(migrated.editorMinimap).toBe(false);
    expect(migrated.editorTabSize).toBe(2);
    expect(migrated.editorWordWrap).toBe(false);
    expect(migrated.selectedRepoId).toBe('repo-1');
  });

  it('leaves an already-v9 payload alone', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const payload = {
      editorFontFamily: 'monospace',
      editorFontSize: 16,
      editorMinimap: true,
      editorTabSize: 4,
      editorWordWrap: true,
    };
    expect(migrate?.(payload, 9)).toBe(payload);
  });

  it('a persisted version-8 blob round-trips through the real store with defaults seeded', () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({ state: { selectedRepoId: 'repo-legacy-2' }, version: 8 }),
    );
    void useUiStore.persist.rehydrate();
    expect(useUiStore.getState().editorFontFamily).toBe('');
    expect(useUiStore.getState().editorFontSize).toBe(13);
    expect(useUiStore.getState().editorMinimap).toBe(false);
    expect(useUiStore.getState().editorTabSize).toBe(2);
    expect(useUiStore.getState().editorWordWrap).toBe(false);
    expect(useUiStore.getState().selectedRepoId).toBe('repo-legacy-2');
  });
});

describe('v15 -> v16 migration (Ad Hoc: per-engine voices, multi-value honorifics)', () => {
  it('carries the old companionHonorific string forward as a one-element list', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({ companionHonorific: 'sir' }, 15) as {
      companionHonorifics: string[];
    };
    expect(migrated.companionHonorifics).toEqual(['sir']);
  });

  it('migrates an empty companionHonorific to an empty list, not a one-element list of nothing', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({ companionHonorific: '' }, 15) as { companionHonorifics: string[] };
    expect(migrated.companionHonorifics).toEqual([]);
  });

  it('seeds an empty list when there was no companionHonorific at all (a blob older than that key)', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({}, 11) as { companionHonorifics: string[] };
    expect(migrated.companionHonorifics).toEqual([]);
  });

  it('carries the old companionVoice string into companionVoices.system, leaving local unset', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({ companionVoice: 'urn:voice:3' }, 15) as {
      companionVoices: { system: string | null; local: string | null };
    };
    expect(migrated.companionVoices).toEqual({ system: 'urn:voice:3', local: null });
  });

  it('carries a null companionVoice (system default) forward as null, not dropped', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({ companionVoice: null }, 15) as {
      companionVoices: { system: string | null; local: string | null };
    };
    expect(migrated.companionVoices).toEqual({ system: null, local: null });
  });

  it('leaves an already-v16 payload alone', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const payload = {
      companionHonorifics: ['Ada'],
      companionVoices: { system: 'urn:voice:1', local: 'af_bella' },
    };
    expect(migrate?.(payload, 16)).toBe(payload);
  });

  it('a persisted v15 blob round-trips through the real store with both fields migrated', () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({
        state: { companionHonorific: 'boss', companionVoice: 'urn:voice:9' },
        version: 15,
      }),
    );
    void useUiStore.persist.rehydrate();
    expect(useUiStore.getState().companionHonorifics).toEqual(['boss']);
    expect(useUiStore.getState().companionVoices).toEqual({ system: 'urn:voice:9', local: null });
  });
});

describe('v16 -> v17 migration (Ad Hoc: companion personality free-text fields)', () => {
  it('seeds companionPersonality and companionAboutUser as empty strings — a plain seed, no prior shape to carry forward', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({}, 16) as {
      companionPersonality: string;
      companionAboutUser: string;
    };
    expect(migrated.companionPersonality).toBe('');
    expect(migrated.companionAboutUser).toBe('');
  });

  it('a persisted v16 blob round-trips through the real store with both fields seeded empty', () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({
        state: { companionHonorifics: ['boss'] },
        version: 16,
      }),
    );
    void useUiStore.persist.rehydrate();
    expect(useUiStore.getState().companionPersonality).toBe('');
    expect(useUiStore.getState().companionAboutUser).toBe('');
    // Untouched by this migration.
    expect(useUiStore.getState().companionHonorifics).toEqual(['boss']);
  });
});

describe('v17 -> v18 migration (Phase 83 Theme A: enabledWebApps)', () => {
  it('seeds enabledWebApps as an empty array — no prior shape to carry forward', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({}, 17) as { enabledWebApps: string[] };
    expect(migrated.enabledWebApps).toEqual([]);
  });

  it('a persisted v17 blob round-trips through the real store with enabledWebApps seeded empty', () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({
        state: { companionPersonality: 'droll' },
        version: 17,
      }),
    );
    void useUiStore.persist.rehydrate();
    expect(useUiStore.getState().enabledWebApps).toEqual([]);
    // Untouched by this migration.
    expect(useUiStore.getState().companionPersonality).toBe('droll');
  });
});

describe('setWebAppEnabled (Phase 83 Theme A)', () => {
  it('adds an app id once, is a no-op if already enabled, and removes it on disable', () => {
    useUiStore.setState({ enabledWebApps: [] });

    useUiStore.getState().setWebAppEnabled('spotify', true);
    expect(useUiStore.getState().enabledWebApps).toEqual(['spotify']);

    useUiStore.getState().setWebAppEnabled('spotify', true);
    expect(useUiStore.getState().enabledWebApps).toEqual(['spotify']);

    useUiStore.getState().setWebAppEnabled('youtube', true);
    expect(useUiStore.getState().enabledWebApps).toEqual(['spotify', 'youtube']);

    useUiStore.getState().setWebAppEnabled('spotify', false);
    expect(useUiStore.getState().enabledWebApps).toEqual(['youtube']);
  });
});

describe('cardSkillByTask (Phase 92 Theme C)', () => {
  beforeEach(() => {
    reset();
    useUiStore.setState({ cardSkillByTask: {} });
  });

  it('has no entry until a card has ever had a skill set', () => {
    expect(useUiStore.getState().cardSkillByTask['proj-1:item-1']).toBeUndefined();
  });

  it('setCardSkill records the choice under the composite key', () => {
    useUiStore.getState().setCardSkill('proj-1:item-1', 'execAdhoc');
    expect(useUiStore.getState().cardSkillByTask['proj-1:item-1']).toBe('execAdhoc');
  });

  it('setCardSkill with undefined clears the entry — the real "Not set"', () => {
    useUiStore.getState().setCardSkill('proj-1:item-1', 'execAdhoc');
    useUiStore.getState().setCardSkill('proj-1:item-1', undefined);
    expect('proj-1:item-1' in useUiStore.getState().cardSkillByTask).toBe(false);
  });

  it('holds independent state per card', () => {
    useUiStore.getState().setCardSkill('proj-1:item-1', 'brainstorm');
    useUiStore.getState().setCardSkill('proj-1:item-2', 'refine');

    expect(useUiStore.getState().cardSkillByTask['proj-1:item-1']).toBe('brainstorm');
    expect(useUiStore.getState().cardSkillByTask['proj-1:item-2']).toBe('refine');
  });

  it('persists the map', () => {
    useUiStore.getState().setCardSkill('proj-1:item-1', 'execAdhoc');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: { cardSkillByTask: Record<string, string> };
    };
    expect(saved.state.cardSkillByTask['proj-1:item-1']).toBe('execAdhoc');
  });

  it('a payload predating the key merges in as an empty map, not undefined', () => {
    const merged = useUiStore.persist.getOptions().merge?.({}, useUiStore.getState()) as {
      cardSkillByTask: Record<string, unknown>;
    };
    expect(merged.cardSkillByTask).toEqual({});
  });

  it('the LRU evicts oldest-first once past the cap', () => {
    for (let i = 0; i < 201; i += 1) {
      useUiStore.getState().setCardSkill(`p1:item-${i}`, 'execAdhoc');
    }

    const keys = Object.keys(useUiStore.getState().cardSkillByTask);
    expect(keys).toHaveLength(200);
    expect(keys).not.toContain('p1:item-0');
    expect(keys).toContain('p1:item-200');
  });
});

describe('v19 -> v20 migration (Phase 92 Theme C: cardSkillByTask)', () => {
  // `merge` re-spreads `current.cardSkillByTask` under `saved.cardSkillByTask`
  // (the same pattern `projectViewByProject` uses), so a live store left with
  // entries by a sibling test (the LRU-cap test above, in particular) would
  // otherwise survive a rehydrate whose payload has none — reset first, the
  // same way the "project view state" describe's own `beforeEach` does.
  beforeEach(() => {
    reset();
    useUiStore.setState({ cardSkillByTask: {} });
  });

  it('seeds cardSkillByTask as an empty map — no prior shape to carry forward', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({}, 19) as { cardSkillByTask: Record<string, unknown> };
    expect(migrated.cardSkillByTask).toEqual({});
  });

  it('a persisted v19 blob round-trips through the real store with cardSkillByTask seeded empty', () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({
        state: { primaryAgent: 'claude' },
        version: 19,
      }),
    );
    void useUiStore.persist.rehydrate();
    expect(useUiStore.getState().cardSkillByTask).toEqual({});
    // Untouched by this migration.
    expect(useUiStore.getState().primaryAgent).toBe('claude');
  });
});

describe('columnSkillByProject (Phase 95 Theme G)', () => {
  beforeEach(() => {
    reset();
    useUiStore.setState({ columnSkillByProject: {} });
  });

  it('has no override until one has ever been set for that project', () => {
    expect(useUiStore.getState().columnSkillByProject['proj-1']).toBeUndefined();
  });

  it('setColumnSkill records an override under the project, keyed by the normalised column name', () => {
    useUiStore.getState().setColumnSkill('proj-1', 'In Progress', '/midnite-create-adhoc');
    expect(useUiStore.getState().columnSkillByProject['proj-1']?.['in progress']).toBe('/midnite-create-adhoc');
  });

  it('setColumnSkill with undefined removes the override, falling back to the default', () => {
    useUiStore.getState().setColumnSkill('proj-1', 'In progress', '/midnite-create-adhoc');
    useUiStore.getState().setColumnSkill('proj-1', 'In progress', undefined);
    expect('in progress' in (useUiStore.getState().columnSkillByProject['proj-1'] ?? {})).toBe(false);
  });

  it('setColumnSkill with an empty string keeps the key — explicitly un-mapped, not removed', () => {
    useUiStore.getState().setColumnSkill('proj-1', 'In progress', '');
    expect(useUiStore.getState().columnSkillByProject['proj-1']?.['in progress']).toBe('');
  });

  it('holds independent overrides per project', () => {
    useUiStore.getState().setColumnSkill('proj-1', 'In progress', '/midnite-create-adhoc');
    useUiStore.getState().setColumnSkill('proj-2', 'In progress', '/midnite-fleet');

    expect(useUiStore.getState().columnSkillByProject['proj-1']?.['in progress']).toBe('/midnite-create-adhoc');
    expect(useUiStore.getState().columnSkillByProject['proj-2']?.['in progress']).toBe('/midnite-fleet');
  });

  it('persists the map', () => {
    useUiStore.getState().setColumnSkill('proj-1', 'In progress', '/midnite-create-adhoc');

    const saved = JSON.parse(persistedUi() ?? '{}') as {
      state: { columnSkillByProject: Record<string, Record<string, string>> };
    };
    expect(saved.state.columnSkillByProject['proj-1']?.['in progress']).toBe('/midnite-create-adhoc');
  });

  it('a payload predating the key merges in as an empty map, not undefined', () => {
    const merged = useUiStore.persist.getOptions().merge?.({}, useUiStore.getState()) as {
      columnSkillByProject: Record<string, unknown>;
    };
    expect(merged.columnSkillByProject).toEqual({});
  });

  it('the LRU (touchProjectView, cap 20) evicts the oldest project first', () => {
    for (let i = 0; i < 21; i += 1) {
      useUiStore.getState().setColumnSkill(`proj-${i}`, 'In progress', '/midnite-create-adhoc');
    }

    const keys = Object.keys(useUiStore.getState().columnSkillByProject);
    expect(keys).toHaveLength(20);
    expect(keys).not.toContain('proj-0');
    expect(keys).toContain('proj-20');
  });
});

describe('v24 -> v25 migration (Phase 95 Theme G: columnSkillByProject)', () => {
  beforeEach(() => {
    reset();
    useUiStore.setState({ columnSkillByProject: {} });
  });

  it('seeds columnSkillByProject as an empty map — no prior shape to carry forward', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({}, 24) as { columnSkillByProject: Record<string, unknown> };
    expect(migrated.columnSkillByProject).toEqual({});
  });

  it('a persisted v24 blob round-trips through the real store with columnSkillByProject seeded empty', () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({
        state: { primaryAgent: 'claude' },
        version: 24,
      }),
    );
    void useUiStore.persist.rehydrate();
    expect(useUiStore.getState().columnSkillByProject).toEqual({});
    // Untouched by this migration.
    expect(useUiStore.getState().primaryAgent).toBe('claude');
  });

  it('migrates a v30 blob: projects -> tasks, issues dropped, routes redirected', () => {
    const migrated = useUiStore.persist.getOptions().migrate?.(
      {
        layout: { reposWidth: 300, issuesListWidth: 360 },
        navVisibility: { projects: false, issues: true, graph: true },
        sectionFilters: { issues: true },
        activeView: 'issues',
      },
      30,
    ) as Record<string, unknown> & { layout: Record<string, number> };
    expect(migrated.layout).not.toHaveProperty('issuesListWidth');
    expect(migrated.navVisibility).toEqual({ tasks: false, graph: true });
    expect(migrated.sectionFilters).toEqual({});
    expect(migrated.activeView).toBe('tasks');
    expect(viewForPath('/issues')).toBe('tasks');
    expect(viewForPath('/projects')).toBe('tasks');
  });
});

describe('v31 -> v32 migration (Phase 109 Theme B)', () => {
  /*
    A v31 blob as v31 wrote it: every companion key the store persisted at that
    version, set away from its default so a migration that clobbered one would
    show, and none of v32's three.
  */
  const V31_COMPANION = {
    companionEnabled: true,
    companionHandsFree: false,
    companionHonorifics: ['boss'],
    companionNames: ['Nova', 'Companion'],
    companionPersonality: 'Dry.',
    companionAboutUser: 'Works on the graph.',
    companionVoices: { system: 'urn:voice:1', local: 'bf_emma' },
    companionSpeakAloud: false,
    companionMusicOffer: false,
    companionVolume: 0.4,
    companionMicMode: 'toggle',
    companionSttEngine: 'server',
    voiceConversation: true,
    voiceConversationTrigger: 'wake',
  };

  it('seeds the provider, profiles and active profile, disturbing no companion key', () => {
    const migrated = useUiStore.persist.getOptions().migrate?.({ ...V31_COMPANION }, 31) as Record<string, unknown>;
    expect(migrated.companionSttProvider).toBeNull();
    expect(migrated.companionProfiles).toEqual([]);
    expect(migrated.companionActiveProfile).toBeNull();
    for (const [key, value] of Object.entries(V31_COMPANION)) expect(migrated[key]).toEqual(value);
  });

  it('a persisted v31 blob round-trips through the real store with the three keys seeded', () => {
    localStorage.setItem('midnite-studio.ui', JSON.stringify({ state: V31_COMPANION, version: 31 }));
    void useUiStore.persist.rehydrate();
    const state = useUiStore.getState();
    expect(state.companionSttProvider).toBeNull();
    expect(state.companionProfiles).toEqual([]);
    expect(state.companionActiveProfile).toBeNull();
    expect(state.companionNames).toEqual(['Nova', 'Companion']);
    expect(state.companionVoices).toEqual({ system: 'urn:voice:1', local: 'bf_emma' });
    expect(state.voiceConversationTrigger).toBe('wake');
    expect(useUiStore.persist.getOptions().version).toBe(45);
  });

  it('migrates a v32 payload to v33', () => {
    const payload = { companionSttProvider: 'openai-whisper', companionProfiles: [], companionActiveProfile: null };
    const migrated = useUiStore.persist.getOptions().migrate?.(payload, 32) as Record<string, unknown>;
    expect(migrated.primaryModelByAgent).toEqual({});
  });
});

describe('v32 -> v33 migration (Phase 111 Theme A)', () => {
  it('seeds primaryModelByAgent as empty object and preserves primaryAgent', () => {
    const v32State = {
      primaryAgent: 'agy',
      agentSkills: { loopGuard: 'do something' },
    };
    const migrated = useUiStore.persist.getOptions().migrate?.(v32State, 32) as Record<string, unknown>;
    expect(migrated.primaryModelByAgent).toEqual({});
    expect(migrated.primaryAgent).toBe('agy');
  });

  it('a persisted v32 blob round-trips through the real store with primaryModelByAgent seeded', () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({
        state: { primaryAgent: 'codex' },
        version: 32,
      }),
    );
    void useUiStore.persist.rehydrate();
    const state = useUiStore.getState();
    expect(state.primaryAgent).toBe('codex');
    expect(state.primaryModelByAgent).toEqual({});
    expect(useUiStore.persist.getOptions().version).toBe(45);
  });

  it('leaves a v34 payload alone', () => {
    const payload = { primaryAgent: 'claude', primaryModelByAgent: { claude: 'sonnet-5-5' } };
    expect(useUiStore.persist.getOptions().migrate?.(payload, 34)).toBe(payload);
  });
});

describe('v33 -> v34 migration (Phase 113 Theme A: apps -> web-apps)', () => {
  it('moves the renamed fields and the Settings page id', () => {
    const migrated = useUiStore.persist.getOptions().migrate?.(
      { enabledApps: ['spotify'], appDiscardIdle: { spotify: true }, lastOpenedAppId: 'spotify', settingsPage: 'apps' },
      33,
    ) as Record<string, unknown>;
    expect(migrated.enabledWebApps).toEqual(['spotify']);
    expect(migrated.webAppDiscardIdle).toEqual({ spotify: true });
    expect(migrated.lastOpenedWebAppId).toBe('spotify');
    expect(migrated.settingsPage).toBe('web-apps');
    expect('enabledApps' in migrated).toBe(false);
  });

  it('a persisted v33 blob keeps its enabled web apps through the real store', () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({ state: { enabledApps: ['spotify', 'youtube'], settingsPage: 'apps' }, version: 33 }),
    );
    void useUiStore.persist.rehydrate();
    const state = useUiStore.getState();
    expect(state.enabledWebApps).toEqual(['spotify', 'youtube']);
    expect(state.settingsPage).toBe('web-apps');
  });
});


describe('v42 -> v43 migration (#1699 loops run as a custom agent)', () => {
  it('seeds loopAgentProfiles empty and keeps only well-formed ids', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    expect((migrate?.({}, 42) as Record<string, unknown>).loopAgentProfiles).toEqual({});
    expect(
      (migrate?.({ loopAgentProfiles: { guard: 'profile-rev', pr: '../x', ci: 7 } }, 43) as Record<string, unknown>).loopAgentProfiles,
    ).toEqual({ guard: 'profile-rev' });
  });

  it('sets and clears one loop', () => {
    useUiStore.getState().setLoopAgentProfile('guard', 'profile-rev');
    expect(useUiStore.getState().loopAgentProfiles.guard).toBe('profile-rev');
    useUiStore.getState().setLoopAgentProfile('guard', null);
    expect(useUiStore.getState().loopAgentProfiles.guard).toBeUndefined();
  });
});

describe('v41 -> v42 migration (Phase 154 Theme H)', () => {
  it('seeds primaryAgentProfileId as null and keeps primaryAgent', () => {
    const migrated = useUiStore.persist.getOptions().migrate?.({ primaryAgent: 'codex' }, 41) as Record<string, unknown>;
    expect(migrated.primaryAgentProfileId).toBeNull();
    expect(migrated.primaryAgent).toBe('codex');
  });

  it('keeps a saved custom agent and drops a malformed one', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    expect((migrate?.({ primaryAgentProfileId: 'profile-rev' }, 42) as Record<string, unknown>).primaryAgentProfileId).toBe('profile-rev');
    expect((migrate?.({ primaryAgentProfileId: 7 }, 42) as Record<string, unknown>).primaryAgentProfileId).toBeNull();
    expect((migrate?.({ primaryAgentProfileId: '../x' }, 42) as Record<string, unknown>).primaryAgentProfileId).toBeNull();
  });

  it('a custom agent leaves primaryAgent alone, and choosing a built-in clears it', () => {
    useUiStore.getState().setPrimaryAgent('codex');
    useUiStore.getState().setPrimaryAgentProfile('profile-rev');
    expect(useUiStore.getState().primaryAgent).toBe('codex');
    expect(useUiStore.getState().primaryAgentProfileId).toBe('profile-rev');
    useUiStore.getState().setPrimaryAgentAndModel('claude', null);
    expect(useUiStore.getState().primaryAgentProfileId).toBeNull();
    useUiStore.getState().setPrimaryAgentProfile('profile-rev');
    useUiStore.getState().setPrimaryAgent('agy');
    expect(useUiStore.getState().primaryAgentProfileId).toBeNull();
  });
});

describe('the Media tabs that moved to GameDev', () => {
  beforeEach(reset);

  it('openMedia sends a moved tab to its Assets or Game Engine view', () => {
    useUiStore.getState().openMedia('sprite');
    expect(useUiStore.getState().activeView).toBe('assets');
    expect(useUiStore.getState().mediaTab).toBe('sprite');

    useUiStore.getState().openMedia('game');
    expect(useUiStore.getState().activeView).toBe('game-engine');
    expect(useUiStore.getState().gameEngineTab).toBe('editor');

    useUiStore.getState().openMedia('doc');
    expect(useUiStore.getState().activeView).toBe('media');
    expect(useUiStore.getState().mediaTab).toBe('doc');
  });

  it('openAssets and openGameEngine pick their tab', () => {
    useUiStore.getState().openAssets('map');
    expect(useUiStore.getState().activeView).toBe('assets');
    expect(useUiStore.getState().mediaTab).toBe('map');
    useUiStore.getState().openGameEngine('levels');
    expect(useUiStore.getState().activeView).toBe('game-engine');
    expect(useUiStore.getState().gameEngineTab).toBe('levels');
  });

  it('reopens a session that was on Media showing a moved tab on its new view', () => {
    const merge = useUiStore.persist.getOptions().merge!;
    const onMedia = { ...useUiStore.getState(), activeView: 'media' as const };
    const assets = merge({ mediaTab: 'terrain' }, onMedia) as { activeView: string; mediaTab: string };
    expect(assets.activeView).toBe('assets');
    expect(assets.mediaTab).toBe('terrain');
    const engine = merge({ mediaTab: 'game' }, onMedia) as { activeView: string; gameEngineTab: string };
    expect(engine.activeView).toBe('game-engine');
    expect(engine.gameEngineTab).toBe('editor');
    // A tab Media kept, or a session on another view, is left alone.
    expect((merge({ mediaTab: 'video' }, onMedia) as { activeView: string }).activeView).toBe('media');
    expect((merge({ mediaTab: 'sprite' }, { ...onMedia, activeView: 'graph' }) as { activeView: string }).activeView).toBe('graph');
  });
});

describe('v43 -> v44 migration (rail regrouped by app category, draggable group order)', () => {
  it('starts an earlier blob on the default order, keeps its folded sections, and is version 44', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.({ collapsedNavSections: ['git', 'gamedev'] }, 43) as Record<string, unknown>;
    expect(migrated.navGroupOrder).toEqual([]);
    expect(migrated.collapsedNavSections).toEqual(['git', 'gamedev']);
    expect(useUiStore.persist.getOptions().version).toBe(45);
  });

  it('keeps a stored order as distinct strings and drops garbage', () => {
    const migrate = useUiStore.persist.getOptions().migrate;
    const keep = migrate?.({ navGroupOrder: ['git', 'mind', 'git', 7, null, 'future'] }, 44) as Record<string, unknown>;
    expect(keep.navGroupOrder).toEqual(['git', 'mind', 'future']);
    expect((migrate?.({ navGroupOrder: 'git' }, 44) as Record<string, unknown>).navGroupOrder).toEqual([]);
  });

  it('round-trips a dragged order through the real store', async () => {
    localStorage.setItem(
      'midnite-studio.ui',
      JSON.stringify({ state: { navGroupOrder: ['media', 'workspace'] }, version: 43 }),
    );
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState().navGroupOrder).toEqual(['media', 'workspace']);
    useUiStore.getState().setNavGroupOrder(['coder', 'coder', 'git']);
    expect(useUiStore.getState().navGroupOrder).toEqual(['coder', 'git']);
    expect(useUiStore.persist.getOptions().partialize?.(useUiStore.getState())).toMatchObject({
      navGroupOrder: ['coder', 'git'],
    });
  });
});

describe('v44 -> v45 migration (Phase 155 Theme E — remove repoGroups)', () => {
  it('removes repoGroups, repoGroupMembership, and collapsedRepoGroups while keeping other keys and capturing non-empty groups', async () => {
    const { useLegacyRepoGroupsStore } = await import('./migrate-repo-groups');
    useLegacyRepoGroupsStore.getState().clear();

    const migrate = useUiStore.persist.getOptions().migrate;
    const migrated = migrate?.(
      {
        repoGroups: [{ id: 'g1', name: 'Work', color: 'green' }],
        repoGroupMembership: { 'repo-1': 'g1' },
        collapsedRepoGroups: ['g1'],
        favouriteRepoIds: ['repo-1'],
        collapsedWorkspaces: ['favourites'],
      },
      44,
    ) as Record<string, unknown>;

    expect(migrated).not.toHaveProperty('repoGroups');
    expect(migrated).not.toHaveProperty('repoGroupMembership');
    expect(migrated).not.toHaveProperty('collapsedRepoGroups');
    expect(migrated.favouriteRepoIds).toEqual(['repo-1']);
    expect(migrated.collapsedWorkspaces).toEqual(['favourites']);
    expect(useLegacyRepoGroupsStore.getState().pending).toEqual({
      groups: [{ id: 'g1', name: 'Work', color: 'green' }],
      membership: { 'repo-1': 'g1' },
      collapsed: ['g1'],
    });
    useLegacyRepoGroupsStore.getState().clear();
  });
});

describe('workspaces pinned in the terminal session list', () => {
  const pins = () => useUiStore.getState().terminalPinnedWorkspaces;

  it('pins at the end, unpins, and survives a restart', () => {
    useUiStore.setState({ terminalPinnedWorkspaces: [] });
    useUiStore.getState().toggleTerminalWorkspacePin('a');
    useUiStore.getState().toggleTerminalWorkspacePin('b');
    expect(pins()).toEqual(['a', 'b']);
    expect(useUiStore.persist.getOptions().partialize?.(useUiStore.getState())).toMatchObject({
      terminalPinnedWorkspaces: ['a', 'b'],
    });
    useUiStore.getState().toggleTerminalWorkspacePin('a');
    expect(pins()).toEqual(['b']);
  });

  it('reorders the pins on screen and keeps the ones it was not told about', () => {
    useUiStore.setState({ terminalPinnedWorkspaces: ['a', 'unlisted', 'b'] });
    useUiStore.getState().reorderTerminalWorkspacePins(['b', 'a', 'never-pinned']);
    expect(pins()).toEqual(['b', 'a', 'unlisted']);
  });
});
