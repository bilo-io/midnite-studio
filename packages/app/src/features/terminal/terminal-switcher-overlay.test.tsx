import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { AgentDefinition, AgentStatus } from '@midnite/studio-shared';

import { createTestQueryClient, renderView } from '../../../test-support/render';
import { keys } from '../../services/queries';
import { useAgentProbeStore } from '../agent/agent-probe-store';
import { useUiStore } from '../../store/ui-store';
import { useTerminalStore } from './terminal-store';
import { TerminalSwitcherOverlay } from './terminal-switcher-overlay';

const REPO_ID = 'repo-1';
const CWD = '/repos/demo';

/**
 * A small roster — an installed one (`claude`) and an installed-but-second
 * one (`cursor`) so cycling has somewhere to land, plus a not-installed one
 * (`goose`) whose whole job in this file is to prove it never shows up here
 * at all — the not-installed-agent picker is a sibling surface's concern
 * (`title-bar-primary-agent.tsx`), not this HUD's.
 */
const agents: AgentDefinition[] = [
  { id: 'claude', label: 'Claude', command: 'claude', args: [], accent: '#D97757' },
  { id: 'cursor', label: 'Cursor', command: 'cursor-agent', args: [], accent: '#0066FF' },
  { id: 'goose', label: 'Goose', command: 'goose', args: ['session'], accent: '#2E7D32' },
];

const status: AgentStatus[] = [
  { id: 'claude', installed: true, resolvedPath: '/usr/local/bin/claude' },
  { id: 'cursor', installed: true, resolvedPath: '/usr/local/bin/cursor-agent' },
  { id: 'goose', installed: false, resolvedPath: null },
];

function open({ roster = agents, models = [] as string[] } = {}) {
  useUiStore.setState({
    selectedRepoId: REPO_ID,
    selectedWorktreePath: CWD,
    terminalOpen: false,
    terminalSwitcherOpen: true,
    terminalSwitcherIndex: 0,
  });
  const queryClient = createTestQueryClient();
  // Seeded directly rather than through a mock bridge (`renderView`'s
  // `fixtures` option): `useAgents`/`useRepos` both key off a plain
  // `['agents']`/`keys.repos` query, and pre-populating the cache is what
  // makes every assertion below synchronous — no `waitFor` for a fetch that
  // would otherwise race the fallback roster it starts from.
  // The roster is the query; install status lives in the one shared probe store.
  queryClient.setQueryData(['agents'], roster);
  queryClient.setQueryData(['ollama-models'], models.map((name) => ({ name })));
  useAgentProbeStore.setState({ status, probe: 'ready', pushed: true });
  queryClient.setQueryData(keys.repos, [{ id: REPO_ID, name: 'demo', path: CWD, worktrees: [] }]);
  return renderView(<TerminalSwitcherOverlay />, { queryClient });
}

describe('TerminalSwitcherOverlay', () => {
  beforeEach(() => {
    useUiStore.setState({
      selectedRepoId: null,
      selectedWorktreePath: null,
      terminalOpen: false,
      terminalSwitcherOpen: false,
      terminalSwitcherIndex: 0,
    });
    useTerminalStore.setState({ sessions: [], activeId: null, states: {}, foregroundCommand: {} });
  });

  afterEach(cleanup);

  it('renders nothing when terminalSwitcherOpen is false', () => {
    useUiStore.setState({ terminalSwitcherOpen: false });
    // Not `container.firstChild` (Phase 95 Theme G): `renderView`'s shared
    // provider stack now includes `ToastHost`, which always renders its own
    // (empty) fixed wrapper regardless of whether any toast is up — so the
    // overlay's OWN root is what "renders nothing" has to mean here.
    renderView(<TerminalSwitcherOverlay />, { queryClient: createTestQueryClient() });
    expect(screen.queryByTestId('terminal-switcher-overlay')).toBeNull();
  });

  it('renders "Terminal" first, then every INSTALLED agent — never a not-installed one', () => {
    open();

    expect(screen.getByTestId('terminal-switcher-option-terminal')).toBeDefined();
    expect(screen.getByTestId('terminal-switcher-option-claude')).toBeDefined();
    expect(screen.getByTestId('terminal-switcher-option-cursor')).toBeDefined();
    expect(screen.queryByTestId('terminal-switcher-option-goose')).toBeNull();
    expect(
      screen.getByTestId('terminal-switcher-option-terminal').getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('cycles selection on ArrowRight and ArrowLeft, wrapping across all 3 options', () => {
    open();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(1);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(2);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(0);

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(2);
  });

  it('selects an option directly using digit keys 1-3', () => {
    open();

    fireEvent.keyDown(window, { key: '2' });
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(1);
    fireEvent.keyDown(window, { key: '3' });
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(2);
    fireEvent.keyDown(window, { key: '1' });
    expect(useUiStore.getState().terminalSwitcherIndex).toBe(0);
  });

  it('commits "Terminal" on Enter — a plain shell, exactly like terminal.new used to', () => {
    open();

    fireEvent.keyDown(window, { key: 'Enter' });

    expect(useUiStore.getState()).toMatchObject({
      terminalSwitcherOpen: false,
      terminalOpen: true,
    });
    const { sessions } = useTerminalStore.getState();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.kind).toBe('shell');
    expect(sessions[0]?.agentId).toBeUndefined();
    expect(sessions[0]?.cwd).toBe(CWD);
    expect(sessions[0]?.title).toBe('demo');
  });

  it('commits the highlighted agent on Enter — an agent session, not a shell', () => {
    open();

    fireEvent.keyDown(window, { key: 'ArrowRight' }); // index 0 is Terminal, 1 is Claude
    fireEvent.keyDown(window, { key: 'Enter' });

    const { sessions } = useTerminalStore.getState();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.kind).toBe('agent');
    expect(sessions[0]?.agentId).toBe('claude');
  });

  it('cancels without starting anything on Escape', () => {
    open();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(useUiStore.getState()).toMatchObject({
      terminalSwitcherOpen: false,
      terminalOpen: false,
    });
    expect(useTerminalStore.getState().sessions).toHaveLength(0);
  });

  it('commits on keyup of Meta (Mod on macOS)', () => {
    open();

    fireEvent.keyUp(window, { key: 'Meta' });

    expect(useUiStore.getState().terminalSwitcherOpen).toBe(false);
    expect(useTerminalStore.getState().sessions).toHaveLength(1);
  });

  it('commits on keyup of Control (Mod on Linux/Windows)', () => {
    open();

    fireEvent.keyUp(window, { key: 'Control' });

    expect(useUiStore.getState().terminalSwitcherOpen).toBe(false);
    expect(useTerminalStore.getState().sessions).toHaveLength(1);
  });

  it('clicking an option selects it and commits immediately', () => {
    open();

    fireEvent.click(screen.getByTestId('terminal-switcher-option-cursor'));

    expect(useUiStore.getState().terminalSwitcherOpen).toBe(false);
    const { sessions } = useTerminalStore.getState();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.agentId).toBe('cursor');
  });

  it('registers and unregisters as an occluder during its lifecycle', () => {
    expect(useUiStore.getState().occluders).toBe(0);
    open();
    expect(useUiStore.getState().occluders).toBe(1);

    cleanup();
    expect(useUiStore.getState().occluders).toBe(0);
  });

  it('lists installed Ollama models and queues ollama run when selected', () => {
    useUiStore.setState({
      selectedRepoId: REPO_ID,
      selectedWorktreePath: CWD,
      terminalOpen: false,
      terminalSwitcherOpen: true,
      terminalSwitcherIndex: 0,
    });
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(['agents'], agents);
    useAgentProbeStore.setState({ status, probe: 'ready', pushed: true });
    queryClient.setQueryData(keys.repos, [{ id: REPO_ID, name: 'demo', path: CWD, worktrees: [] }]);
    queryClient.setQueryData(['ollama-models'], [{ name: 'qwen3:14b' }]);
    renderView(<TerminalSwitcherOverlay />, { queryClient });

    expect(screen.queryByTestId('terminal-switcher-option-ollama')).toBeNull();
    const qwen = screen.getByTestId('terminal-switcher-option-ollama:qwen3:14b');
    fireEvent.click(qwen);

    const { sessions, pendingInput } = useTerminalStore.getState();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.title).toBe('qwen3:14b');
    expect(pendingInput[sessions[0]!.id]).toBe('ollama run qwen3:14b\r');
  });

  it('opens a local model in the preferred coding CLI, on the configured host', () => {
    useUiStore.setState({
      selectedRepoId: REPO_ID,
      selectedWorktreePath: CWD,
      terminalOpen: false,
      terminalSwitcherOpen: true,
      terminalSwitcherIndex: 0,
    });
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(['agents'], agents);
    useAgentProbeStore.setState({ status, probe: 'ready', pushed: true });
    queryClient.setQueryData(keys.repos, [{ id: REPO_ID, name: 'demo', path: CWD, worktrees: [] }]);
    queryClient.setQueryData(['ollama-models'], [{ name: 'qwen3:14b' }]);
    queryClient.setQueryData(['ollama-settings'], { host: '10.0.0.5:11434', defaultModel: null, launchCli: 'claude' });
    renderView(<TerminalSwitcherOverlay />, { queryClient });

    expect(screen.queryByTestId('terminal-switcher-option-ollama')).toBeNull();
    const qwen = screen.getByTestId('terminal-switcher-option-ollama:qwen3:14b');
    fireEvent.click(qwen);

    const { sessions, pendingInput } = useTerminalStore.getState();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.title).toBe('qwen3:14b');
    expect(pendingInput[sessions[0]!.id]).toBe('OLLAMA_HOST=10.0.0.5:11434 ollama launch claude --model qwen3:14b\r');
  });

  it('groups agents and local models under headings only when there is at least one of each', () => {
    open({ models: ['qwen3:14b'] });
    const frontier = within(screen.getByRole('group', { name: 'Frontier' }));
    const local = within(screen.getByRole('group', { name: 'Local' }));
    expect(frontier.getAllByRole('radio').map((el) => el.textContent)).toEqual(['Claude', 'Cursor']);
    expect(local.getAllByRole('radio').map((el) => el.textContent)).toEqual(['qwen3:14b']);
    // Terminal belongs to neither, and stays first in cycling order.
    expect(screen.getAllByRole('radio')[0]?.textContent).toBe('Terminal');
    cleanup();

    open();
    expect(screen.queryByRole('group')).toBeNull();
    cleanup();

    open({ roster: agents.filter((a) => a.id === 'goose'), models: ['qwen3:14b'] });
    expect(screen.getByTestId('terminal-switcher-option-ollama:qwen3:14b')).toBeDefined();
    expect(screen.queryByRole('group')).toBeNull();
  });
});
