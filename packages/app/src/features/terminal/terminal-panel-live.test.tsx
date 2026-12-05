import { BUILTIN_AGENTS } from '@midnite/studio-shared';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import { installMockBridgeJsdom } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { LiveAgentCount } from '../agent/agent-count';
import { useCommandHandlers } from '../../services/keybindings/use-command-handlers';
import { useKeybindings } from '../../services/keybindings/use-keybindings';
import { useUiStore } from '../../store/ui-store';
import { TerminalPanel } from './terminal-panel';
import { useTerminalStore } from './terminal-store';

/**
 * Migrated from `e2e/terminal.spec.ts` (Phase 116 Theme C, wave C7a): two tests where the real
 * `TerminalPanel` (header, `+` menu, session list) is the subject and the pty is only the source of
 * a probe result. The pane is the lazy xterm view, stubbed out as in `terminal-panel.test.tsx`; main's
 * probe and activity detector reach the renderer only as `setLiveAgentId` / `setActivity`
 * (`use-terminal-ipc`), so the twins set those, the way `terminal-session-probe.test.tsx` does.
 * The e2e's `creates.length` polls were only waiting for pty-1/pty-2 to exist so the fake pty could
 * be addressed; the pty creates themselves stay asserted by "opens on Ctrl+`" and "a second
 * terminal gets its own pane", which stay in Playwright with the other xterm-bound tests.
 */

vi.mock('./lazy-terminal-view', () => ({
  LazyTerminalView: () => <div data-testid="mock-terminal-view" />,
}));

vi.mock('@midnite/studio-frame', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@midnite/studio-frame')>()),
  bridge: () => ({
    ...(window as unknown as { midniteStudio?: object }).midniteStudio,
    windowRole: 'main',
    homeDir: '/tmp',
  }),
}));

const CLAUDE = BUILTIN_AGENTS.find((a) => a.id === 'claude')!.accent;

/** What `style.color` normalises a CSS colour to (jsdom stores `rgb(...)`). */
const css = (color: string) => {
  const probe = document.createElement('span');
  probe.style.color = color;
  return probe.style.color;
};

const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[data-session-row]'));

function Panel() {
  const open = useUiStore((s) => s.terminalOpen);
  useKeybindings(useCommandHandlers());
  return (
    <>
      <LiveAgentCount />
      {open ? <TerminalPanel cwd="/tmp/midnite-studio" repoId="repo-1" repoName="midnite-studio" fitSignal={0} /> : null}
    </>
  );
}

/** The panel's first shell, as `openSession` leaves it for the selected worktree. */
function mount() {
  installMockBridgeJsdom(fixtures);
  useTerminalStore.getState().openSession({
    kind: 'shell',
    title: 'midnite-studio',
    cwd: '/tmp/midnite-studio',
    repoId: 'repo-1',
  });
  renderView(<Panel />, { fixtures, uiState: { selectedRepoId: 'repo-1', terminalOpen: true, terminalListOpen: true } });
}

const newSession = async (name: string) => {
  fireEvent.click(await screen.findByLabelText('New terminal or agent'));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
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
    liveCwd: {},
    legacyBannerDismissed: false,
    reattachedCount: 0,
    reattachedSessionIds: [],
    reattachedDismissed: false,
    hydrated: true,
  });
});
afterEach(cleanup);

describe('the terminal panel follows what is running (was e2e terminal.spec)', () => {
  it('the header’s glyph follows what is running, not what was opened', () => {
    mount();
    const glyph = () => document.querySelector('[data-terminal-header] svg') as SVGElement;

    act(() => useTerminalStore.getState().setLiveAgentId(useTerminalStore.getState().activeId!, 'claude'));
    expect(glyph().style.color).toBe(css(CLAUDE));

    // Quit it, and the terminal glyph comes back — an explicit `null` is an answer, and it is
    // allowed to take a mark away.
    act(() => useTerminalStore.getState().setLiveAgentId(useTerminalStore.getState().activeId!, null));
    expect(glyph().style.color).not.toBe(css(CLAUDE));
  });

  it('activity survives the panel being collapsed', async () => {
    mount();
    await newSession('New Terminal');
    await waitFor(() => expect(rows()).toHaveLength(2));
    const first = useTerminalStore.getState().sessions[0]!;
    act(() => {
      useTerminalStore.getState().setLiveAgentId(first.id, 'claude');
      useTerminalStore.getState().setActivity(first.id, 'thinking');
    });
    expect(screen.getByTestId('titlebar-agent-count').textContent).toBe('1 agent');

    fireEvent.click(screen.getByRole('button', { name: 'Hide terminal' }));
    expect(screen.queryByLabelText('New terminal or agent')).toBeNull();
    expect(screen.getByTestId('titlebar-agent-count').textContent).toBe('1 agent');

    // The same chord the e2e pressed, through the real keybinding dispatcher.
    fireEvent.keyDown(document.body, { key: '`', code: 'Backquote', ctrlKey: true });
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]!.querySelector('[data-activity]')?.getAttribute('data-activity')).toBe('thinking');
  });
});
