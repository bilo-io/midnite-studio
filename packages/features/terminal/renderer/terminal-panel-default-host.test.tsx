// vitest/jsdom: the panel as a non-Studio app composes it — the default host, the frame's plain chrome, a mock bridge.
import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultTerminalHost } from './default-host';
import { TerminalHostProvider, type TerminalHost } from './host';
import { TerminalPanel } from './terminal-panel';
import { useTerminalStore } from './terminal-store';

function Shell({ children, host }: { children: ReactNode; host?: Partial<TerminalHost> }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={{ ...createDefaultTerminalHost('browser'), ...host }}>{children}</TerminalHostProvider>
      </FrameChromeProvider>
    </QueryClientProvider>
  );
}

const setBridge = (list: () => Promise<unknown>) => {
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    terminal: { list, save: () => Promise.resolve() },
    agent: { list: () => Promise.resolve({ agents: [] }) },
    pty: {
      create: () => Promise.resolve({ ptyId: 'pty-1' }),
      resize: () => Promise.resolve(),
      write: () => Promise.resolve(),
      kill: () => Promise.resolve(),
      onData: () => () => {},
      onExit: () => () => {},
    },
  };
};

beforeEach(() => {
  useTerminalStore.setState({ sessions: [], activeId: null, hydrated: false, broker: { mode: 'broker' } });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

describe('TerminalPanel under the default host', () => {
  it('renders with no Studio store behind it', async () => {
    setBridge(() => Promise.resolve({ sessions: [] }));
    render(
      <Shell>
        <TerminalPanel cwd={null} repoId={null} repoName="" fitSignal={0} />
      </Shell>,
    );
    await waitFor(() => expect(useTerminalStore.getState().hydrated).toBe(true));
    expect(screen.getByText('No worktree selected.')).toBeTruthy();
    expect(screen.queryByTestId('terminal-broker-status')).toBeNull();
  });

  it('says why the dock is empty when the broker cannot be reached', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    setBridge(() => Promise.reject(new Error('connect ENOENT broker.sock')));
    render(
      <Shell>
        <TerminalPanel cwd={null} repoId={null} repoName="" fitSignal={0} />
      </Shell>,
    );
    const status = await screen.findByTestId('terminal-broker-status');
    expect(status.textContent).toBe('Could not reach the terminal broker — connect ENOENT broker.sock');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(useTerminalStore.getState().broker).toEqual({ mode: 'unreachable', reason: 'connect ENOENT broker.sock' });
    // Not hydrated: nothing auto-opens over sessions that were never read, and the next mount retries.
    expect(useTerminalStore.getState().hydrated).toBe(false);
  });

  it('lists a pinned workspace with no session open, and nothing for a pin whose workspace is gone', async () => {
    setBridge(() => Promise.resolve({ sessions: [] }));
    const panel = (pinned: string) => (
      <Shell
        host={{
          useWorkspaces: () => [
            { id: 'ws-1', name: 'Core', folderPath: '/work/core', memberPaths: [], iconUrl: null, color: null },
          ],
          useWorkspacePins: () => ({ ids: [pinned], toggle: () => {}, reorder: () => {} }),
        }}
      >
        <TerminalPanel cwd={null} repoId={null} repoName="" fitSignal={0} />
      </Shell>
    );
    const { unmount } = render(panel('ws-1'));
    expect(await screen.findByLabelText('Collapse Core')).toBeTruthy();
    unmount();

    render(panel('deleted'));
    await waitFor(() => expect(useTerminalStore.getState().hydrated).toBe(true));
    expect(document.querySelector('[data-session-list]')).toBeNull();
  });

  it('auto-opens with the workspace folder and shows workspace name in the header', async () => {
    setBridge(() => Promise.resolve({ sessions: [] }));
    const openSession = vi.spyOn(useTerminalStore.getState(), 'openSession');
    render(
      <Shell>
        <TerminalPanel
          cwd="/tmp/ws-folder"
          repoId="repo-1"
          repoName="my-repo"
          workspace={{ id: 'ws-1', name: 'Work' }}
          fitSignal={0}
        />
      </Shell>,
    );
    await waitFor(() => expect(openSession).toHaveBeenCalledTimes(1));
    expect(openSession).toHaveBeenCalledWith({
      kind: 'shell',
      title: 'Work',
      cwd: '/tmp/ws-folder',
      repoId: 'repo-1',
    });
    expect(screen.getByText('Work')).toBeTruthy();
  });

  it('names the action in the header while an output tab is active, not a folder', async () => {
    setBridge(() => Promise.resolve({ sessions: [] }));
    const id = 'output-01234567-89ab-cdef-0123-456789abcdef';
    useTerminalStore.getState().adoptOutput(
      { id, kind: 'shell', title: 'Guardian', name: 'Update lodash to 4.17.21', cwd: '/Users/someone', repoId: 'guardian', createdAt: 1, surface: 'output', appId: 'browser' },
      { ok: true },
    );
    useTerminalStore.getState().setActive(id);
    render(
      <Shell>
        <TerminalPanel cwd={null} repoId={null} repoName="" fitSignal={0} />
      </Shell>,
    );
    expect((await screen.findByTitle('/Users/someone')).textContent).toBe('Update lodash to 4.17.21');
  });
});
