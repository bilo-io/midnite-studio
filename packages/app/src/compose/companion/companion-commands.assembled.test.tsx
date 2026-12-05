import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GraphView } from '@midnite/studio-frame/graph';
import {
  CompanionPanelSlot,
  setCommandRuntime,
  useCompanionStore,
} from '@midnite/studio-feature-companion/renderer';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { ScreensaverHost } from '../../features/screensaver/screensaver-host';
import { SettingsView } from '../../features/settings/settings-view';
import { TerminalToggle } from '../../features/status-bar/terminal-toggle';
import { useWindowSync } from '../../services/use-window-sync';
import { useCommandHandlers } from '../../services/keybindings/use-command-handlers';
import { useUiStore } from '../../store/ui-store';

/**
 * Migrated from `e2e/companion-panel.spec.ts` (Phase 116 Theme C, wave C7a): the concierge's
 * command routing by tier. The assembled stack is the real companion panel and real registered
 * ports over the real mock bridge, the real `useCommandHandlers()` runtime registered through
 * `setCommandRuntime` exactly as `app.tsx` does it, and the real surfaces each command lands on
 * (the status-bar `TerminalToggle`, `ScreensaverHost`, `GraphView`, `SettingsView`).
 *
 * Stays e2e: the docked-panel DOM order (app.tsx's tween frames), the row-overlap geometry, the
 * dirty-file guard (Monaco) and the ambiguity chips (cross-view pick into Chats).
 */

/** What `app.tsx` mounts: the runtime registration and the view the active id selects. */
function Shell() {
  useWindowSync();
  const runtime = useCommandHandlers();
  useEffect(() => {
    setCommandRuntime(runtime);
    return () => setCommandRuntime(null);
  }, [runtime]);
  const activeView = useUiStore((s) => s.activeView);
  return (
    <>
      <TerminalToggle />
      {activeView === 'graph' ? <GraphView /> : null}
      {activeView === 'settings' ? <SettingsView /> : null}
      <ScreensaverHost />
      <CompanionPanelSlot />
    </>
  );
}

const UI_STATE = {
  selectedRepoId: 'repo-1',
  companionEnabled: true,
  companionPanelOpen: true,
  activeView: 'dashboard' as const,
  terminalOpen: false,
  screensaverOpen: false,
  screensaverLocked: false,
};

async function open(extra: Partial<MockFixtures> = {}, uiState: Record<string, unknown> = {}) {
  renderView(<Shell />, {
    fixtures: { ...fixtures, ...extra } as MockFixtures,
    uiState: { ...UI_STATE, ...uiState },
  });
  await waitFor(() =>
    expect(screen.getByTestId('companion-state-label').textContent).toBe('Ready'),
  );
  // The opening greeting posts an offer; wait for it so a typed turn is not racing it.
  await screen.findByTestId('companion-pending-action');
}

async function submit(text: string) {
  const input = screen.getByTestId('companion-input');
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

const thread = () => screen.getByTestId('companion-thread');

beforeEach(() => {
  useCompanionStore.setState({ state: 'idle', transcript: [], activeHandoff: null });
});

afterEach(() => {
  cleanup();
  setCommandRuntime(null);
});

describe('doing things from the companion, by tier', () => {
  it('direct: "toggle the terminal" opens it and says so', async () => {
    await open();
    expect(screen.getByTestId('terminal-toggle').getAttribute('aria-pressed')).toBe('false');

    await submit('toggle the terminal');

    await waitFor(() =>
      expect(screen.getByTestId('terminal-toggle').getAttribute('aria-pressed')).toBe('true'),
    );
    await waitFor(() => expect(thread().textContent).toContain('Toggle Terminal.'));
  });

  it('never: the router inventing a never-tier id gets the palette refusal, not an action', async () => {
    await open();
    const bridge = window.midniteStudio as unknown as {
      companion: { ask: () => Promise<unknown> };
    };
    bridge.companion.ask = () =>
      Promise.resolve({
        ok: true,
        value: { say: 'Sure.', intent: { kind: 'run', id: 'browser.clearData' } },
      });

    await submit('could you tidy up the browser session');

    await waitFor(() =>
      expect(thread().textContent).toContain('That one needs the palette — Mod+K, then type it.'),
    );
  });

  it('confirm: a pending action renders Run/Cancel chips, and Cancel changes nothing', async () => {
    await open();

    await submit('lock the screen');

    await waitFor(() =>
      expect(thread().textContent).toContain('Lock Screen? Say yes, press Return, or tap Run.'),
    );
    expect(screen.getByTestId('companion-pending-run')).toBeTruthy();
    expect(screen.getByTestId('companion-pending-cancel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('companion-pending-cancel'));

    await waitFor(() => expect(screen.queryByTestId('companion-pending-run')).toBeNull());
    expect(thread().textContent).toContain('Left it.');
    // Cancel really changed nothing — the lock screen never appeared.
    expect(screen.queryByTestId('lock-screen-widgets')).toBeNull();
  });

  it('confirm: the Run chip runs the pending action', async () => {
    await open();

    await submit('lock the screen');
    fireEvent.click(await screen.findByTestId('companion-pending-run'));

    expect(await screen.findByTestId('lock-screen-widgets')).toBeTruthy();
    expect(screen.queryByTestId('companion-pending-run')).toBeNull();
  });

  it('confirm: an empty Return runs the identical pending action', async () => {
    await open();

    await submit('lock the screen');
    await screen.findByTestId('companion-pending-run');

    // The textarea is already empty — Return confirms rather than sending a blank message.
    // Asserted on the thread: the lock screen's own any-key dismissal reacts to this same
    // keystroke once it mounts, so the chip going and the success line are the proof.
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId('companion-input'), { key: 'Enter' });
    });

    await waitFor(() => expect(screen.queryByTestId('companion-pending-run')).toBeNull());
    await waitFor(() => expect(thread().textContent).toContain('Lock Screen.'));
  });
});

describe('navigating from the companion', () => {
  it('"take me to the graph" navigates there and names it in the thread', async () => {
    await open();
    // Off Graph first, so the assertion proves a real transition.
    expect(screen.queryByRole('columnheader', { name: 'Commit message' })).toBeNull();

    await submit('take me to the graph');

    expect(await screen.findByRole('columnheader', { name: 'Commit message' })).toBeTruthy();
    await waitFor(() => expect(thread().textContent).toContain('Commit Timeline'));
  });

  it('"open settings, the companion page" lands on the Companion settings page', async () => {
    await open();

    await submit('open settings, the companion page');

    expect(await screen.findByTestId('companion-enable')).toBeTruthy();
    await waitFor(() => expect(thread().textContent).toContain('Settings'));
  });

  it('a detached page is focused rather than reopened, and the docked view does not change', async () => {
    await open({ openPopoutRoles: ['graph'] } as Partial<MockFixtures>, { activeView: 'graph' });
    expect(screen.getByRole('columnheader', { name: 'Commit message' })).toBeTruthy();

    await submit('show me the graph');

    await waitFor(() => expect(thread().textContent).toContain('own window'));
    // Still docked and rendering — a focus, never a second copy.
    expect(screen.getByRole('columnheader', { name: 'Commit message' })).toBeTruthy();
    const focusCalls = (window as unknown as { __mstudioFocusRoleCalls: Array<{ role: string }> })
      .__mstudioFocusRoleCalls;
    expect(focusCalls).toEqual(expect.arrayContaining([{ role: 'graph' }]));
  });
});
