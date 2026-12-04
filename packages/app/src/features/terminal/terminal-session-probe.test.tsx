import { BUILTIN_AGENTS, type AgentStatus, type TerminalSession } from '@midnite/studio-shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import { installMockBridgeJsdom } from '../../../test-support/mock-bridge';
import { DialogHost } from '../../components/dialog-host';
import { LiveAgentCount } from '../agent/agent-count';
import { NewSessionPicker } from './new-session-picker';
import { TerminalHeader } from './terminal-header';
import { TerminalSessionList } from './terminal-session-list';
import { useTerminalStore } from './terminal-store';

/**
 * Migrated from `e2e/terminal.spec.ts` (Phase 116 Theme C, wave C5a). Everything here is store state
 * reaching the session list, the `+` menu or the header: roster, process probe (`liveAgentId`), activity
 * rungs and the sleep action. The e2e specs drove it through a fake pty in a real page; the store is
 * what that traffic lands in (`use-terminal-ipc` only calls `setLiveAgentId` / `setActivity`), so the
 * twins set it directly. What stays in Playwright is xterm-bound (panes, pty creates, OSC 7, key
 * handling) or needs real layout / computed stylesheet CSS.
 */

vi.mock('../../services/queries', () => ({
  useRepos: () => ({ data: [] }),
  useRepoLogo: () => ({ data: undefined }),
}));

vi.mock('@midnite/studio-frame', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@midnite/studio-frame')>()),
  bridge: () => ({
    ...(window as unknown as { midniteStudio?: object }).midniteStudio,
    windowRole: 'main',
    homeDir: '/tmp',
  }),
}));

const agentOf = (id: string) => BUILTIN_AGENTS.find((a) => a.id === id)!;

const shell = (id: string, over: Partial<TerminalSession> = {}): TerminalSession => ({
  id,
  kind: 'shell',
  title: 'midnite-studio',
  cwd: '/tmp/midnite-studio',
  repoId: 'repo-1',
  createdAt: 1,
  ...over,
});

const agentSession = (id: string, agentId: string): TerminalSession =>
  shell(id, { kind: 'agent', agentId, title: 'midnite-studio' });

const seed = (sessions: TerminalSession[]) =>
  useTerminalStore.setState({
    sessions,
    activeId: sessions[0]?.id ?? null,
    states: Object.fromEntries(sessions.map((s) => [s.id, 'open' as const])),
    ptyIds: Object.fromEntries(sessions.map((s, i) => [s.id, `pty-${i + 1}`])),
    activity: {},
    activityAt: {},
    liveAgentId: {},
  });

const renderList = () =>
  render(
    <DialogHost>
      <div data-terminal-panel>
        <TerminalSessionList agents={[...BUILTIN_AGENTS]} width={220} />
      </div>
    </DialogHost>,
  );

const rows = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-session-row]'));

/** The row's leading mark: an agent avatar's svg when there is one, else the glyph's. */
const markOf = (row: HTMLElement) => {
  const avatar = row.querySelector<HTMLElement>('[data-agent-avatar]');
  const svg = (avatar ?? row).querySelector('svg') as SVGElement;
  return { agent: (avatar?.getAttribute('data-agent-avatar') ?? 'shell') === 'shell' ? null : avatar!.getAttribute('data-agent-avatar'), color: svg.style.color, shape: svg.innerHTML };
};

/** What `style.color` normalises a CSS colour to (jsdom stores `rgb(...)`). */
const css = (color: string) => {
  const probe = document.createElement('span');
  probe.style.color = color;
  return probe.style.color;
};

beforeEach(() => {
  useTerminalStore.setState({
    sessions: [],
    activeId: null,
    states: {},
    ptyIds: {},
    legacy: {},
    activity: {},
    activityAt: {},
    liveAgentId: {},
    legacyBannerDismissed: false,
    reattachedCount: 0,
    reattachedSessionIds: [],
    reattachedDismissed: false,
  });
});
afterEach(cleanup);

describe('the + menu (was e2e terminal.spec)', () => {
  const status = (missing: string[]): AgentStatus[] =>
    BUILTIN_AGENTS.map((a) => ({ id: a.id, installed: !missing.includes(a.id), resolvedPath: `/bin/${a.command}` }));

  const open = (missing: string[]) => {
    render(
      <NewSessionPicker
        agents={[...BUILTIN_AGENTS]}
        status={status(missing)}
        hasWorktree
        onNewTerminal={vi.fn()}
        onNewAgent={vi.fn()}
        onConfigure={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText('New terminal or agent'));
  };

  it('the + menu names every agent in the roster', () => {
    open([]);
    for (const label of ['New Terminal', 'Claude', 'Antigravity', 'Codex', 'OpenClaude', 'OpenCode']) {
      expect(screen.getByRole('menuitem', { name: label })).toBeDefined();
    }
    expect(screen.queryByRole('menuitem', { name: /New Agent —/ })).toBeNull();
  });

  it('an uninstalled agent is disabled and says how to install it', () => {
    open(['openclaude']);
    const missing = screen.getByRole('menuitem', { name: 'OpenClaude' });
    expect(
      (missing as HTMLButtonElement).disabled || missing.getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    expect(missing.getAttribute('title')).toBe('npm i -g @gitlawb/openclaude');

    const codex = screen.getByRole('menuitem', { name: 'Codex' });
    expect((codex as HTMLButtonElement).disabled).toBe(false);
    expect(codex.getAttribute('aria-disabled')).not.toBe('true');
  });
});

describe('the session list follows the roster and the probe (was e2e terminal.spec)', () => {
  it('an agent row carries its own mark and its own accent', () => {
    seed([shell('s-1'), agentSession('s-2', 'claude')]);
    const { container } = renderList();

    expect(rows(container)).toHaveLength(2);
    const name = container.querySelector('[data-session-name]');
    expect(within(rows(container)[1]!).getByText('Claude')).toBeDefined();
    expect(name).not.toBeNull();
    expect(markOf(rows(container)[1]!).color).toBe(css(agentOf('claude').accent));
  });

  it('two agents from the same roster get different marks', () => {
    seed([shell('s-1'), agentSession('s-2', 'claude'), agentSession('s-3', 'codex')]);
    const { container } = renderList();

    const claude = markOf(rows(container)[1]!);
    const codex = markOf(rows(container)[2]!);
    expect(claude.color).toBe(css('#D97757'));
    expect(codex.color).toBe(css(agentOf('codex').accent));
    expect(claude.shape).not.toBe(codex.shape);
  });

  it('a shell running an agent takes on that agent’s mark', () => {
    seed([shell('s-1'), shell('s-2')]);
    const { container } = renderList();

    expect(markOf(rows(container)[0]!).agent).toBeNull();

    act(() => useTerminalStore.getState().setLiveAgentId('s-1', 'codex'));

    const after = markOf(rows(container)[0]!);
    expect(after.agent).toBe('codex');
    expect(after.color).toBe(css(agentOf('codex').accent));
    // Icons only: the row keeps the name it had.
    expect(rows(container)[0]!.querySelector('[data-session-name]')?.textContent).not.toBe('Codex');
  });

  it('a shell running an agent gets the activity indicator', () => {
    seed([shell('s-1'), shell('s-2')]);
    const { container } = render(
      <DialogHost>
        <LiveAgentCount />
        <div data-terminal-panel>
          <TerminalSessionList agents={[...BUILTIN_AGENTS]} width={220} />
        </div>
      </DialogHost>,
    );
    expect(rows(container)[0]!.querySelector('[data-activity]')).toBeNull();
    expect(screen.queryByTestId('titlebar-agent-count')).toBeNull();

    act(() => {
      useTerminalStore.getState().setLiveAgentId('s-1', 'claude');
      useTerminalStore.getState().setActivity('s-1', 'thinking');
    });

    expect(rows(container)[0]!.querySelector('[data-activity]')?.getAttribute('data-activity')).toBe('thinking');
    expect(screen.getByTestId('titlebar-agent-count').textContent).toContain('1 agent');
  });

  it('a rung change while the panel is collapsed still reaches the list', () => {
    seed([shell('s-1'), shell('s-2')]);
    const first = renderList();
    act(() => {
      useTerminalStore.getState().setLiveAgentId('s-1', 'claude');
      useTerminalStore.getState().setActivity('s-1', 'thinking');
    });
    expect(rows(first.container)[0]!.querySelector('[data-activity]')?.getAttribute('data-activity')).toBe('thinking');

    // Collapse: the list unmounts, the store keeps hearing the pty.
    first.unmount();
    act(() => useTerminalStore.getState().setActivity('s-1', 'waiting'));

    const reopened = renderList();
    expect(rows(reopened.container)[0]!.querySelector('[data-activity]')?.getAttribute('data-activity')).toBe(
      'waiting',
    );
  });

  it('a probe result lands on one session only', () => {
    seed([shell('s-1'), shell('s-2')]);
    const { container } = renderList();
    const untouched = markOf(rows(container)[0]!);

    act(() => useTerminalStore.getState().setLiveAgentId('s-2', 'codex'));

    expect(markOf(rows(container)[1]!).color).toBe(css(agentOf('codex').accent));
    expect(markOf(rows(container)[0]!)).toEqual(untouched);
  });

  it('sleeping a session keeps its row and marks it asleep', () => {
    installMockBridgeJsdom(fixtures);
    seed([shell('s-1'), agentSession('s-2', 'claude')]);
    const { container } = renderList();

    fireEvent.contextMenu(rows(container)[1]!);
    fireEvent.click(screen.getByText('Sleep session'));

    expect(rows(container)).toHaveLength(2);
    expect(rows(container)[1]!.getAttribute('data-phase')).toBe('asleep');
  });
});

describe('the terminal header names where the terminal is (was e2e terminal.spec)', () => {
  const props = {
    path: '/tmp/midnite-studio',
    state: 'exited' as const,
    agent: undefined,
    repos: [{ id: 'repo-1', name: 'midnite-studio', path: '/tmp/midnite-studio', worktrees: [{ path: '/tmp/midnite-studio/.worktrees/theme-f', branch: 'feature/theme-f' }] }] as never,
    listable: true,
    showList: true,
    maximized: false,
    agents: [],
    agentStatus: [],
    hasWorktree: true,
    onNewTerminal: vi.fn(),
    onNewAgent: vi.fn(),
  };

  it('the header names where the terminal is, not that it is a terminal', () => {
    const { container } = render(<TerminalHeader {...props} />);
    const header = container.querySelector('[data-terminal-header]') as HTMLElement;

    expect(header.textContent).not.toContain('Terminal');
    const path = header.querySelector('[title="/tmp/midnite-studio"]') as HTMLElement;
    expect(path.textContent).toBe('~/midnite-studio');
    expect(path.querySelector('span:last-child')?.textContent).toBe('midnite-studio');
    expect(header.querySelector('svg')).not.toBeNull();
    expect(header.querySelector('span.rounded-full')?.className).toMatch(/border-muted-foreground/);
  });

  it('the rebuilt terminal header shows the whole ~-collapsed path, worktree emphasised', () => {
    const deep = '/tmp/midnite-studio/.worktrees/theme-f/packages/app';
    const { container } = render(<TerminalHeader {...props} path={deep} />);
    const path = container.querySelector(`[data-terminal-header] [title="${deep}"]`) as HTMLElement;
    expect(path.textContent).toBe('~/midnite-studio/.worktrees/theme-f/packages/app');
  });
});
