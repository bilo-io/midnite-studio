// vitest/jsdom: the list's per-app filter and its "Show all apps" toggle (Phase 123 Theme E), under the default host.
import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import { BUILTIN_AGENTS, type TerminalSession } from '@midnite/studio-shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { __resetAppFilter } from './app-filter';
import { createDefaultTerminalHost } from './default-host';
import { TerminalHostProvider, type TerminalGraphRuns, type TerminalWorkspace } from './host';
import { reorderSessionsByGroupOrder, TerminalSessionList } from './terminal-session-list';
import { useTerminalStore } from './terminal-store';

const row = (id: string, appId?: TerminalSession['appId']): TerminalSession => ({
  id,
  kind: 'shell',
  title: id,
  cwd: `/repos/${id}`,
  repoId: `repo:${id}`,
  createdAt: 1,
  ...(appId ? { appId } : {}),
});

function renderList(appId: 'browser' | 'studio') {
  const host = createDefaultTerminalHost(appId);
  return render(
    <FrameChromeProvider chrome={createFrameChrome().chrome}>
      <TerminalHostProvider host={host}>
        <TerminalSessionList agents={[]} width={200} />
      </TerminalHostProvider>
    </FrameChromeProvider>,
  );
}

const set = vi.fn(() => Promise.resolve({ ok: true }));

beforeEach(() => {
  __resetAppFilter();
  set.mockClear();
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    suitePrefs: {
      get: () => new Promise(() => undefined),
      set,
      onChanged: () => () => undefined,
    },
    terminal: {
      save: vi.fn(),
    },
  };
  useTerminalStore.setState({
    sessions: [row('own', 'browser'), row('studio-one'), row('mind-one', 'mind')],
    liveCwd: {},
    activeId: null,
  });
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

const labels = () => screen.queryAllByTestId('terminal-session-app').map((img) => img.getAttribute('alt'));

describe('TerminalSessionList — sessions carry the app', () => {
  it('lists only this app’s own sessions by default', () => {
    renderList('browser');
    expect(screen.getByText('own')).toBeTruthy();
    expect(screen.queryByText('studio-one')).toBeNull();
    expect(screen.queryByText('mind-one')).toBeNull();
    expect(labels()).toEqual([]);
  });

  it('lists every app’s sessions, each tagged with its app, once toggled — and persists the choice', () => {
    renderList('browser');
    const toggle = screen.getByTestId('terminal-show-all-apps');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('studio-one')).toBeTruthy();
    expect(screen.getByText('mind-one')).toBeTruthy();
    expect(labels()).toEqual(['browser', 'studio', 'mind']);
    expect(set).toHaveBeenCalledWith({ key: 'terminal', value: { showAllApps: true } });
  });

  it('shows every app’s sessions in Studio by default', () => {
    renderList('studio');
    expect(screen.getByText('own')).toBeTruthy();
    expect(screen.getByText('mind-one')).toBeTruthy();
    expect(screen.getByTestId('terminal-show-all-apps').getAttribute('aria-pressed')).toBe('true');
  });

  it('offers no toggle when every session is this app’s own', () => {
    useTerminalStore.setState({ sessions: [row('own', 'browser')] });
    renderList('browser');
    expect(screen.queryByTestId('terminal-show-all-apps')).toBeNull();
  });
});

describe('openSession stamps the window’s app', () => {
  it('stamps a non-Studio app and leaves a Studio record unchanged', () => {
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
    useTerminalStore.setState({ sessions: [], appId: 'browser' });
    const a = useTerminalStore.getState().openSession({ kind: 'shell', title: 'x', cwd: '/x', repoId: 'r' });
    expect(a.appId).toBe('browser');
    useTerminalStore.getState().setAppId('studio');
    const b = useTerminalStore.getState().openSession({ kind: 'shell', title: 'y', cwd: '/y', repoId: 'r' });
    expect('appId' in b).toBe(false);
  });
});

describe('TerminalSessionList — per-repo accordions', () => {
  const claude = BUILTIN_AGENTS.find((a) => a.id === 'claude')!;

  const agentRow = (
    id: string,
    repoId: string,
    title: string,
    name: string,
    opts?: { asleep?: boolean },
  ): TerminalSession => ({
    id,
    kind: 'agent',
    agentId: 'claude',
    title,
    name,
    cwd: `/repos/${title}`,
    repoId,
    createdAt: 1,
    ...(opts?.asleep ? { asleep: true } : {}),
  });

  it('groups active and sleeping sessions per repo and excludes dismissed sessions', () => {
    useTerminalStore.setState({
      sessions: [
        agentRow('s1', 'repo:a', 'alpha', 'Fix bug'),
        agentRow('s2', 'repo:b', 'beta', 'Add tests'),
        agentRow('s3', 'repo:a', 'alpha', 'Sleeping work', { asleep: true }),
      ],
      states: { s1: 'open', s2: 'open', s3: 'exited' },
      activity: { s1: 'thinking' },
      activeId: 's1',
    });

    const { container } = render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={createDefaultTerminalHost('studio')}>
          <TerminalSessionList agents={[claude]} width={220} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );

    const alphaHeader = screen.getByRole('button', { name: 'Collapse alpha' });
    const betaHeader = screen.getByRole('button', { name: 'Collapse beta' });
    expect(alphaHeader.getAttribute('aria-expanded')).toBe('true');
    expect(betaHeader.getAttribute('aria-expanded')).toBe('true');

    const alphaBody = container.querySelector('[id="terminal-repo-/repos/alpha"]') as HTMLElement;
    const betaBody = container.querySelector('[id="terminal-repo-/repos/beta"]') as HTMLElement;
    expect(alphaBody.textContent).toContain('Fix bug');
    expect(alphaBody.textContent).toContain('Sleeping work');
    expect(betaBody.textContent).toContain('Add tests');

    // Existing lifecycle states and activity indicator are preserved
    expect(alphaBody.querySelectorAll('[data-phase="live"]')).toHaveLength(1);
    expect(alphaBody.querySelectorAll('[data-phase="asleep"]')).toHaveLength(1);
    expect(alphaBody.querySelector('[data-activity="thinking"]')).not.toBeNull();

    // Dismissing a session removes it from its repo group
    act(() => {
      useTerminalStore.setState((state) => ({
        sessions: state.sessions.filter((s) => s.id !== 's3'),
      }));
    });
    expect(alphaBody.textContent).not.toContain('Sleeping work');
  });

  it('toggles collapse/expand when clicking a repo header and skips collapsed groups in keyboard nav', () => {
    useTerminalStore.setState({
      sessions: [
        agentRow('s1', 'repo:a', 'alpha', 'First'),
        agentRow('s2', 'repo:b', 'beta', 'Second'),
        agentRow('s3', 'repo:c', 'gamma', 'Third'),
      ],
      states: { s1: 'open', s2: 'open', s3: 'open' },
      activeId: 's1',
    });

    const { container } = render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={createDefaultTerminalHost('studio')}>
          <TerminalSessionList agents={[claude]} width={220} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );

    const betaHeader = screen.getByRole('button', { name: 'Collapse beta' });
    fireEvent.click(betaHeader);
    expect(screen.getByRole('button', { name: 'Expand beta' }).getAttribute('aria-expanded')).toBe('false');

    const listEl = container.querySelector('[data-session-list]') as HTMLElement;
    fireEvent.keyDown(listEl, { key: 'ArrowDown' });
    expect(useTerminalStore.getState().activeId).toBe('s3');

    fireEvent.click(screen.getByRole('button', { name: 'Expand beta' }));
    expect(screen.getByRole('button', { name: 'Collapse beta' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('moves and merges sessions across folder accordions when liveCwd or cwd changes', () => {
    useTerminalStore.setState({
      sessions: [
        { ...agentRow('s1', 'repo:a', 'alpha', 'First'), cwd: '/Users/dev/alpha/' },
        { ...agentRow('s2', 'repo:b', 'beta', 'Second'), cwd: '/Users/dev/beta' },
      ],
      states: { s1: 'open', s2: 'open' },
      activeId: 's1',
    });

    const { container } = render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={createDefaultTerminalHost('studio')}>
          <TerminalSessionList agents={[claude]} width={220} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );

    expect(screen.getByRole('button', { name: 'Collapse alpha' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Collapse beta' })).toBeTruthy();

    // `cd /Users/dev/beta/` via OSC 7 merges s1 into beta's accordion
    act(() => {
      useTerminalStore.getState().setLiveCwd('s1', '/Users/dev/beta/');
    });

    expect(screen.queryByRole('button', { name: 'Collapse alpha' })).toBeNull();
    const betaBody = container.querySelector('[id="terminal-repo-/Users/dev/beta"]') as HTMLElement;
    expect(betaBody.textContent).toContain('First');
    expect(betaBody.textContent).toContain('Second');

    // `cd /Users/dev/gamma` creates a new open accordion with folder basename 'gamma'
    act(() => {
      useTerminalStore.getState().setLiveCwd('s1', '/Users/dev/gamma');
    });

    const gammaHeader = screen.getByRole('button', { name: 'Collapse gamma' });
    expect(gammaHeader.getAttribute('aria-expanded')).toBe('true');
    const gammaBody = container.querySelector('[id="terminal-repo-/Users/dev/gamma"]') as HTMLElement;
    expect(gammaBody.textContent).toContain('First');
    expect(betaBody.textContent).not.toContain('First');
  });

  it('opens a searchable flyout from a folder accordion + button without toggling it and creates a session in that folder', () => {
    useTerminalStore.setState({
      sessions: [
        { ...agentRow('s1', 'repo:a', 'old-title', 'First'), cwd: '/Users/dev/alpha' },
        { ...agentRow('s2', 'repo:b', 'beta', 'Second'), cwd: '/Users/dev/beta' },
      ],
      states: { s1: 'open', s2: 'open' },
      activeId: 's2',
    });

    render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={createDefaultTerminalHost('studio')}>
          <TerminalSessionList
            agents={[claude]}
            agentStatus={[{ id: 'claude', installed: true, resolvedPath: '/usr/local/bin/claude' }]}
            width={220}
          />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );

    const alphaHeader = screen.getByRole('button', { name: 'Collapse alpha' });
    const addBtn = screen.getByRole('button', { name: 'New session in alpha' });
    fireEvent.click(addBtn);

    // Accordion stays expanded
    expect(alphaHeader.getAttribute('aria-expanded')).toBe('true');

    // Searchable flyout opens
    const search = screen.getByPlaceholderText('Find a CLI…');
    expect(search).toBeTruthy();

    fireEvent.change(search, { target: { value: 'claude' } });
    fireEvent.click(screen.getByRole('menuitem', { name: /Claude/ }));

    const created = useTerminalStore.getState().sessions.find((s) => s.id !== 's1' && s.id !== 's2');
    expect(created).toBeDefined();
    expect(created?.cwd).toBe('/Users/dev/alpha');
    expect(created?.title).toBe('alpha');
    expect(created?.agentId).toBe('claude');
  });

  it('invokes host.onSelectRepo with liveCwd (falling back to session.cwd) when clicking a session row', () => {
    const onSelectRepo = vi.fn();
    const host = { ...createDefaultTerminalHost('studio'), onSelectRepo };

    useTerminalStore.setState({
      sessions: [
        { ...row('s1', 'studio'), cwd: '/Users/dev/alpha', repoId: 'repo:a', title: 'alpha' },
        { ...row('s2', 'studio'), cwd: '/Users/dev/beta', repoId: 'repo:b', title: 'beta' },
      ],
      liveCwd: { s2: '/Users/dev/gamma' },
      states: { s1: 'open', s2: 'open' },
      activeId: 's1',
    });

    render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={host}>
          <TerminalSessionList agents={[]} width={220} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );

    const rows = document.querySelectorAll('[data-session-row]');
    fireEvent.click(rows[0]!);
    expect(onSelectRepo).toHaveBeenCalledWith({ repoId: 'repo:a', cwd: '/Users/dev/alpha' });

    fireEvent.click(rows[1]!);
    expect(onSelectRepo).toHaveBeenCalledWith({ repoId: 'repo:b', cwd: '/Users/dev/gamma' });
    expect(useTerminalStore.getState().activeId).toBe('s2');
  });

  it('renders detected repo favicon in the header when useRepoLogo returns a URL and falls back to LuFolderGit2 when null', () => {
    const svgUrl = 'data:image/svg+xml;base64,PHN2Zy8+';
    const host = {
      ...createDefaultTerminalHost('studio'),
      useRepos: () => [
        {
          id: 'repo-alpha',
          name: 'alpha',
          path: '/Users/dev/alpha',
          worktrees: [],
        } as never,
      ],
      useRepoLogo: (repoId: string | undefined) => (repoId === 'repo-alpha' ? svgUrl : null),
    };

    useTerminalStore.setState({
      sessions: [
        { ...row('s1', 'studio'), cwd: '/Users/dev/alpha', repoId: 'repo-alpha', title: 'alpha' },
        { ...row('s2', 'studio'), cwd: '/Users/dev/beta', repoId: 'repo-beta', title: 'beta' },
      ],
      states: { s1: 'open', s2: 'open' },
      activeId: 's1',
    });

    render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={host}>
          <TerminalSessionList agents={[]} width={220} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );

    const alphaHeader = screen.getByRole('button', { name: 'Collapse alpha' });
    const alphaImg = alphaHeader.querySelector('[data-testid="terminal-repo-logo"]') as HTMLImageElement | null;
    expect(alphaImg).not.toBeNull();
    expect(alphaImg?.getAttribute('src')).toBe(svgUrl);
    // Logo appears before the repo title span
    const alphaTitle = alphaHeader.querySelector('span.truncate');
    expect(alphaImg!.compareDocumentPosition(alphaTitle!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const betaHeader = screen.getByRole('button', { name: 'Collapse beta' });
    expect(betaHeader.querySelector('[data-testid="terminal-repo-logo"]')).toBeNull();
    // Fallback icon SVG (chevron + LuFolderGit2 = 2 SVGs)
    expect(betaHeader.querySelectorAll('svg')).toHaveLength(2);
  });

  it('reorderSessionsByGroupOrder reorders repo groups while preserving each group’s internal session order', () => {
    const groups = [
      {
        repoId: '/repos/alpha',
        items: [row('a1', 'studio'), row('a2', 'studio')],
      },
      {
        repoId: '/repos/beta',
        items: [row('b1', 'studio')],
      },
      {
        repoId: '/repos/gamma',
        items: [row('g1', 'studio'), row('g2', 'studio')],
      },
    ];

    expect(reorderSessionsByGroupOrder(groups, ['/repos/gamma', '/repos/alpha', '/repos/beta'])).toEqual([
      'g1',
      'g2',
      'a1',
      'a2',
      'b1',
    ]);
  });
});

describe('TerminalSessionList — the Loops group', () => {
  const loopRow = (id: string, loopId: string): TerminalSession => ({
    ...row(id),
    kind: 'agent',
    agentId: 'claude',
    name: id,
    loopId,
  });

  function renderWithLoopMark() {
    const host = {
      ...createDefaultTerminalHost('studio'),
      LoopMark: ({ session }: { session: TerminalSession }) => (
        <span data-testid="loop-mark">{session.loopId}</span>
      ),
    };
    return render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={host}>
          <TerminalSessionList agents={[...BUILTIN_AGENTS]} width={200} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );
  }

  beforeEach(() => {
    useTerminalStore.setState({
      sessions: [row('plain'), loopRow('guard-a', 'guard'), loopRow('guard-b', 'guard')],
      states: {},
      liveCwd: {},
      activeId: null,
    });
  });

  it('lists every loop session under one "Loops" header, two runs of the same loop side by side', () => {
    renderWithLoopMark();
    const group = screen.getByTestId('terminal-loops-group');
    expect(group.textContent).toContain('Loops');
    expect(group.textContent).toContain('guard-a');
    expect(group.textContent).toContain('guard-b');
    expect(group.textContent).not.toContain('plain');
  });

  it('draws agent mark, then loop mark, then the name', () => {
    renderWithLoopMark();
    const name = screen.getByText('guard-a');
    const rowEl = name.closest('[data-session-row]') as HTMLElement;
    const mark = rowEl.querySelector('[data-testid="loop-mark"]')!;
    // The loop mark comes after the avatar and before the name.
    expect(mark.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rowEl.firstElementChild!.firstElementChild).not.toBe(mark);
  });

  it('labels an unrenamed loop row "Provider (model · effort) > folder"', () => {
    const { name: _renamed, ...unnamed } = loopRow('guard-c', 'guard');
    useTerminalStore.setState({
      sessions: [{ ...unnamed, cwd: '/Users/me/Dev/midnite-studio', loopModel: 'opus-5-5', loopEffort: 'low' }],
    });
    renderWithLoopMark();
    const label = screen.getByTestId('terminal-session-loop-label');
    expect(label.textContent).toBe('Claude(Opus 5.5·low)midnite-studio');
    expect(within(label).getByText('Claude').className).toContain('font-semibold');
    expect(within(label).getByTestId('terminal-session-loop-model').parentElement!.className).toContain(
      'text-muted-foreground',
    );
    const pill = within(label).getByTestId('terminal-session-loop-effort');
    expect(pill.getAttribute('data-effort')).toBe('low');
    expect(pill.className).toContain('emerald');
  });

  it("appends the agent's own title, cut to its gist, after another chevron", () => {
    const { name: _renamed, ...unnamed } = loopRow('guard-f', 'guard');
    useTerminalStore.setState({
      sessions: [{ ...unnamed, cwd: '/Users/me/Dev/midnite-studio' }],
      autoNames: { 'guard-f': 'Midnite build iteration across FEATURES, SECURITY, ISSUES' },
    });
    renderWithLoopMark();
    const gist = screen.getByTestId('terminal-session-loop-description');
    expect(gist.textContent).toBe('build iteration');
    expect(gist.getAttribute('title')).toBe('Midnite build iteration across FEATURES, SECURITY, ISSUES');
    expect(screen.getByTestId('terminal-session-loop-label').querySelectorAll('svg').length).toBe(3);
  });

  it('drops the brackets when the launch pinned neither model nor effort, and colours max red', () => {
    const { name: _a, ...plain } = loopRow('guard-d', 'guard');
    const { name: _b, ...maxed } = loopRow('guard-e', 'guard');
    useTerminalStore.setState({
      sessions: [
        { ...plain, cwd: '/repos/bilo' },
        { ...maxed, cwd: '/repos/bilo', loopEffort: 'max' },
      ],
    });
    renderWithLoopMark();
    const [first, second] = screen.getAllByTestId('terminal-session-loop-label');
    expect(first!.textContent).toBe('Claudebilo');
    expect(within(second!).getByTestId('terminal-session-loop-effort').className).toContain('red');
  });

  it('wears no arc while no loop session is live', () => {
    renderWithLoopMark();
    expect(screen.queryByTestId('terminal-loops-arc')).toBeNull();
  });

  it('orbits the group while a loop is live, expanded and collapsed alike', () => {
    useTerminalStore.setState({ states: { 'guard-a': 'open' } });
    renderWithLoopMark();
    const orbit = screen.getByTestId('terminal-loops-arc');
    expect(orbit.className).toContain('loops-group-orbit');
    expect(orbit.className).not.toContain('tab-loop-active-arc');
    expect(orbit.getAttribute('data-expanded')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Loops' }));
    const collapsed = screen.getByTestId('terminal-loops-arc');
    expect(collapsed.className).toContain('loops-group-orbit');
    expect(collapsed.getAttribute('data-expanded')).toBe('false');
  });
});

describe('TerminalSessionList — workspace accordions', () => {
  const wsRow = (id: string, cwd: string, title: string, extra?: Partial<TerminalSession>): TerminalSession => ({
    ...row(id, 'studio'),
    cwd,
    title,
    ...extra,
  });

  it('renders Loops → workspaces (with icon/glyph + count) → ungrouped folders, and keeps child fold state across parent toggle', () => {
    const workspaces: TerminalWorkspace[] = [
      {
        id: 'ws-1',
        name: 'Core Suite',
        folderPath: '/work/core',
        memberPaths: ['/work/core/api', '/work/core/web'],
        iconUrl: null,
        color: '#3b82f6',
      },
      {
        id: 'ws-2',
        name: 'With Icon',
        folderPath: '/work/icon',
        memberPaths: [],
        iconUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
        color: null,
      },
      {
        id: 'ws-empty',
        name: 'Empty Workspace',
        folderPath: '/work/empty',
        memberPaths: [],
        iconUrl: null,
        color: null,
      },
    ];

    useTerminalStore.setState({
      sessions: [
        wsRow('loop-1', '/work/core/api', 'api', { kind: 'agent', agentId: 'claude', loopId: 'guard', name: 'Loop run' }),
        wsRow('s1', '/work/core/api', 'api', { name: 'API Shell' }),
        wsRow('s2', '/work/core/web', 'web', { name: 'Web Shell' }),
        wsRow('s3', '/work/icon/docs', 'docs', { name: 'Docs Shell' }),
        wsRow('s4', '/other/standalone', 'standalone', { name: 'Standalone Shell' }),
      ],
      states: { 'loop-1': 'open', s1: 'open', s2: 'open', s3: 'open', s4: 'open' },
      activeId: 'loop-1',
    });

    const host = {
      ...createDefaultTerminalHost('studio'),
      useWorkspaces: () => workspaces,
    };

    const { container } = render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={host}>
          <TerminalSessionList agents={[...BUILTIN_AGENTS]} width={240} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );

    // Empty workspace is omitted
    expect(screen.queryByRole('button', { name: 'Collapse Empty Workspace' })).toBeNull();

    // Workspace headers render with glyph/icon and total session count
    const coreHeader = screen.getByRole('button', { name: 'Collapse Core Suite' });
    expect(coreHeader.textContent).toContain('2');
    const glyph = coreHeader.querySelector('[data-testid="terminal-workspace-glyph"]') as HTMLElement | null;
    expect(glyph).not.toBeNull();
    expect(glyph?.style.color).toBe('rgb(59, 130, 246)');

    const iconHeader = screen.getByRole('button', { name: 'Collapse With Icon' });
    expect(iconHeader.querySelector('[data-testid="terminal-workspace-icon"]')).not.toBeNull();

    // Render order: Loops → Core Suite → With Icon → standalone (ungrouped)
    const loopsGroup = screen.getByTestId('terminal-loops-group');
    const standaloneHeader = screen.getByRole('button', { name: 'Collapse standalone' });
    expect(loopsGroup.compareDocumentPosition(coreHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(coreHeader.compareDocumentPosition(iconHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(iconHeader.compareDocumentPosition(standaloneHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Collapse child folder `api` inside Core Suite
    fireEvent.click(screen.getByRole('button', { name: 'Collapse api' }));
    expect(screen.getByRole('button', { name: 'Expand api' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'Collapse web' }).getAttribute('aria-expanded')).toBe('true');

    // Collapse parent workspace `Core Suite`
    fireEvent.click(coreHeader);
    expect(screen.getByRole('button', { name: 'Expand Core Suite' }).getAttribute('aria-expanded')).toBe('false');

    // Keyboard navigation skips collapsed workspace sessions (goes from loop-1 directly to s3 in With Icon)
    const listEl = container.querySelector('[data-session-list]') as HTMLElement;
    fireEvent.keyDown(listEl, { key: 'ArrowDown' });
    expect(useTerminalStore.getState().activeId).toBe('s3');

    // Re-expanding `Core Suite` restores child fold state (`api` stays collapsed, `web` stays expanded)
    fireEvent.click(screen.getByRole('button', { name: 'Expand Core Suite' }));
    expect(screen.getByRole('button', { name: 'Expand api' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'Collapse web' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('guard: renders flat folder accordions with no workspace wrappers when useWorkspaces returns []', () => {
    useTerminalStore.setState({
      sessions: [
        wsRow('s1', '/repos/alpha', 'alpha', { name: 'Alpha' }),
        wsRow('s2', '/repos/beta', 'beta', { name: 'Beta' }),
      ],
      states: { s1: 'open', s2: 'open' },
      activeId: 's1',
    });

    const { container } = render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={createDefaultTerminalHost('studio')}>
          <TerminalSessionList agents={[]} width={220} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );

    expect(container.querySelector('[id^="terminal-workspace-"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Collapse alpha' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Collapse beta' })).toBeTruthy();
  });
});

describe('TerminalSessionList — the workspace header', () => {
  const workspace = (id: string, name: string): TerminalWorkspace => ({
    id,
    name,
    folderPath: `/work/${id}`,
    memberPaths: [`/repos/${id}-api`],
    iconUrl: null,
    color: null,
  });
  const inFolder = (id: string, cwd: string): TerminalSession => ({ ...row(id, 'studio'), cwd, name: id });

  function renderWorkspaces(initialPins: string[], over: Partial<ReturnType<typeof createDefaultTerminalHost>> = {}) {
    const host = {
      ...createDefaultTerminalHost('studio'),
      useWorkspaces: () => [workspace('core', 'Core'), workspace('side', 'Side')],
      useWorkspacePins: () => {
        const [ids, setIds] = useState<readonly string[]>(initialPins);
        return {
          ids,
          toggle: (id: string) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]),
          reorder: setIds,
        };
      },
      ...over,
    };
    return render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={host}>
          <TerminalSessionList agents={[...BUILTIN_AGENTS]} width={240} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );
  }

  it('keeps a pinned workspace once its last session closes, and drops it when unpinned', () => {
    useTerminalStore.setState({ sessions: [inFolder('s1', '/work/core')], activeId: 's1' });
    renderWorkspaces([]);

    fireEvent.click(screen.getByLabelText('Pin Core'));
    act(() => useTerminalStore.setState({ sessions: [], activeId: null }));
    const header = screen.getByLabelText('Collapse Core');
    expect(header.textContent).toContain('0');
    expect(screen.getByText('No open sessions')).toBeTruthy();
    // Never pinned, never had a session.
    expect(screen.queryByLabelText('Collapse Side')).toBeNull();

    fireEvent.click(screen.getByLabelText('Unpin Core'));
    expect(screen.queryByLabelText('Collapse Core')).toBeNull();
  });

  it('opens a session in the workspace folder from "+", unfolding a collapsed group', () => {
    useTerminalStore.setState({ sessions: [], activeId: null });
    renderWorkspaces(['core']);
    fireEvent.click(screen.getByLabelText('Collapse Core'));

    fireEvent.click(screen.getByLabelText('New session in Core'));
    // Opening the menu neither toggles the group nor starts anything.
    expect(screen.getByLabelText('Expand Core')).toBeTruthy();
    expect(useTerminalStore.getState().sessions).toHaveLength(0);

    fireEvent.click(screen.getByRole('menuitem', { name: 'New Terminal' }));
    expect(useTerminalStore.getState().sessions).toMatchObject([
      { kind: 'shell', cwd: '/work/core', title: 'Core', repoId: '/work/core' },
    ]);
    expect(screen.getByLabelText('Collapse Core')).toBeTruthy();
    expect(screen.queryByText('No open sessions')).toBeNull();
  });

  it('attributes the session to the repository the workspace folder or its first member stands in', () => {
    useTerminalStore.setState({ sessions: [], activeId: null });
    renderWorkspaces(['core'], {
      useRepos: () => [{ id: 'repo:api', name: 'api', path: '/repos/core-api', worktrees: [] }] as never,
    });
    fireEvent.click(screen.getByLabelText('New session in Core'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New Terminal' }));
    expect(useTerminalStore.getState().sessions[0]?.repoId).toBe('repo:api');
  });

  it('keeps arrow keys typed in the "+" menu from moving the active session', () => {
    useTerminalStore.setState({
      sessions: [inFolder('s1', '/work/core'), inFolder('s2', '/work/core')],
      activeId: 's1',
    });
    renderWorkspaces([]);
    fireEvent.click(screen.getByLabelText('New session in Core'));
    fireEvent.keyDown(screen.getByLabelText('Search agent CLIs'), { key: 'ArrowDown' });
    expect(useTerminalStore.getState().activeId).toBe('s1');
  });

  it('offers no pin where the app keeps no pins', () => {
    useTerminalStore.setState({ sessions: [inFolder('s1', '/work/core')], activeId: 's1' });
    renderWorkspaces([], { useWorkspacePins: undefined as never });
    expect(screen.queryByLabelText('Pin Core')).toBeNull();
    expect(screen.getByLabelText('New session in Core')).toBeTruthy();
  });

  it('reveals a subtle, thin pin icon only on header hover/focus for both unpinned and pinned workspaces', () => {
    useTerminalStore.setState({
      sessions: [inFolder('s1', '/work/core'), inFolder('s2', '/work/side')],
      activeId: 's1',
    });
    renderWorkspaces(['core']);

    const pinnedBtn = screen.getByRole('button', { name: 'Unpin Core' });
    const unpinnedBtn = screen.getByRole('button', { name: 'Pin Side' });

    for (const btn of [pinnedBtn, unpinnedBtn]) {
      expect(btn.className).toContain('opacity-0');
      expect(btn.className).toContain('group-hover/explorer-header:opacity-100');
      expect(btn.className).toContain('group-focus-visible/explorer-header:opacity-100');
      expect(btn.className).toContain('group-has-[:focus-visible]/explorer-header:opacity-100');
      expect(btn.className).toContain('[&_svg]:stroke-[1.5]');
      expect(btn.className).toContain('[&_svg]:h-3');
      expect(btn.className).toContain('[&_svg]:w-3');
      expect(btn.className).not.toContain('[&_svg]:fill-current');
    }

    expect(pinnedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(pinnedBtn.className).toContain('text-primary/80');
    expect(pinnedBtn.className).toContain('[&_svg]:fill-primary/20');

    expect(unpinnedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(unpinnedBtn.className).toContain('text-muted-foreground/75');

    // Toggling updates label, aria-pressed, and subtle pinned styling while staying hidden at rest.
    fireEvent.click(unpinnedBtn);
    const newlyPinned = screen.getByRole('button', { name: 'Unpin Side' });
    expect(newlyPinned.getAttribute('aria-pressed')).toBe('true');
    expect(newlyPinned.className).toContain('opacity-0');
    expect(newlyPinned.className).toContain('[&_svg]:stroke-[1.5]');
    expect(newlyPinned.className).toContain('[&_svg]:fill-primary/20');
  });
});

describe('TerminalSessionList — the Graphs group', () => {
  const nodeRow = (id: string, runId: string, createdAt: number): TerminalSession => ({
    ...row(id),
    cwd: '/repos/shared',
    repoId: 'workflow',
    title: 'Workflow',
    name: id,
    createdAt,
    workflowRunRef: { workflowId: 'wf-1', runId, nodeId: `n-${id}` },
  });

  function renderGraphs(graphRuns?: TerminalGraphRuns, running: string[] = []) {
    const host = {
      ...createDefaultTerminalHost('studio'),
      ...(graphRuns ? { useGraphRuns: () => graphRuns } : {}),
      useRunningGraphRuns: () => new Set(running),
    };
    return render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={host}>
          <TerminalSessionList agents={[...BUILTIN_AGENTS]} width={200} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );
  }

  beforeEach(() => {
    useTerminalStore.setState({
      sessions: [
        { ...row('plain'), cwd: '/repos/shared' },
        nodeRow('build', 'run-1', 1),
        nodeRow('review', 'run-1', 2),
        nodeRow('rebuild', 'run-2', 9),
      ],
      states: {},
      liveCwd: {},
      activeId: 'plain',
    });
  });

  const names = new Map([['wf-1', 'Nightly release']]);

  it('lists node sessions once, per run under "Graphs", and leaves the folder to ordinary terminals', () => {
    const { container } = renderGraphs({ names });
    const group = screen.getByTestId('terminal-graphs-group');
    expect(within(group).getByRole('button', { name: 'Collapse Graphs' })).toBeTruthy();
    expect(within(group).getAllByRole('button', { name: 'Collapse Nightly release' })).toHaveLength(2);
    expect([...group.querySelectorAll('[data-session-name]')].map((n) => n.textContent)).toEqual(['rebuild', 'build', 'review']);
    expect(container.querySelectorAll('[data-session-row]')).toHaveLength(4);
    expect(within(group).queryByText('plain')).toBeNull();
  });

  it('shows and stops a run through the host, without folding its group', () => {
    const revealRun = vi.fn();
    const openKillSwitch = vi.fn();
    renderGraphs({ names, revealRun, openKillSwitch });
    fireEvent.click(screen.getAllByRole('button', { name: 'Show this run of Nightly release in Graphs' })[1]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Kill switch for Nightly release' })[0]!);
    expect(revealRun).toHaveBeenCalledWith({ workflowId: 'wf-1', runId: 'run-1' });
    expect(openKillSwitch).toHaveBeenCalledWith({ workflowId: 'wf-1', runId: 'run-2' });
    expect(screen.getByText('build')).toBeTruthy();
    expect(screen.getByText('rebuild')).toBeTruthy();
  });

  it('falls back to a generic name with no actions when the app supplies none', () => {
    renderGraphs();
    expect(screen.getAllByRole('button', { name: 'Collapse Graph' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Kill switch|Show this run/ })).toBeNull();
  });

  it('arrow keys walk the rows in the order shown, skipping a folded run', () => {
    renderGraphs({ names });
    const list = document.querySelector('[data-session-list]')!;
    act(() => useTerminalStore.setState({ activeId: 'rebuild' }));
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(useTerminalStore.getState().activeId).toBe('build');
    fireEvent.click(screen.getAllByRole('button', { name: 'Collapse Nightly release' })[1]!);
    act(() => useTerminalStore.setState({ activeId: 'rebuild' }));
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(useTerminalStore.getState().activeId).toBe('plain');
  });

  it('orbits a dashed arc while a listed run is going, and not for a shell left open by a finished one', () => {
    useTerminalStore.setState({ states: { build: 'open' } });
    const { unmount } = renderGraphs({ names }, ['some-other-run']);
    expect(screen.queryByTestId('terminal-graphs-arc')).toBeNull();
    unmount();

    renderGraphs({ names }, ['run-2']);
    expect(screen.getByTestId('terminal-graphs-arc').className).toContain('loops-group-orbit graphs-group-orbit');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Graphs' }));
    expect(screen.getByTestId('terminal-graphs-arc').getAttribute('data-expanded')).toBe('false');
  });

  it('is absent when no graph has started a session', () => {
    useTerminalStore.setState({ sessions: [row('plain')] });
    renderGraphs({ names });
    expect(screen.queryByTestId('terminal-graphs-group')).toBeNull();
  });
});
