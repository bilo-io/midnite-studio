import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DeepLink } from '@midnite/studio-shared';

import { DialogHost } from '../components/dialog-host';
import { ToastHost } from '../components/toast-host';
import { useToastStore } from '../store/toast-store';
import { useScienceUi } from '../features/science/science-ui-store';
import { useUiStore } from '../store/ui-store';
import { useGitHostTab } from '../compose/git-host-tab';
import { revealResource } from '@midnite/studio-feature-companion/renderer';
import { selectCapture } from '@midnite/studio-feature-capture/renderer';

import { useDeepLinks } from './deep-link';
import '../../test-support/install-companion-host';

const mocks = vi.hoisted(() => ({
  onDeepLink: null as ((e: { link: DeepLink; known: boolean }) => void) | null,
  importFromApp: null as unknown as ReturnType<typeof import('vitest').vi.fn>,
  openResult: { ok: true as const, repo: { id: 'repo:/tmp/proposed', path: '/tmp/proposed', name: 'proposed', headRef: 'main', worktrees: [] } } as
    | { ok: true; repo: { id: string; path: string; name: string; headRef: string | null; worktrees: unknown[] } }
    | { ok: false; message: string },
}));

vi.mock('./bridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./bridge')>();
  return {
    ...actual,
    bridge: () => ({
      protocol: {
        onDeepLink: (handler: (e: { link: DeepLink; known: boolean }) => void) => {
          mocks.onDeepLink = handler;
          return () => {
            mocks.onDeepLink = null;
          };
        },
      },
      capture: { importFromApp: mocks.importFromApp },
      repos: {
        open: vi.fn().mockImplementation(async () => mocks.openResult),
        // One open repository, whose remote is bilo-io/midnite-studio — the run tests' only known repo.
        list: vi.fn(async () => [{ id: 'repo:/tmp/known', path: '/tmp/known', name: 'known', headRef: 'main', worktrees: [] }]),
      },
      remotes: {
        list: vi.fn(async () => [
          { name: 'origin', fetchUrl: '', pushUrl: '', forge: { kind: 'github', host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio' } },
        ]),
      },
    }),
  };
});

function Harness() {
  useDeepLinks();
  return null;
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <ToastHost>
        <DialogHost>{children}</DialogHost>
      </ToastHost>
    </QueryClientProvider>
  );
}

const emit = (link: DeepLink, known: boolean) => {
  act(() => {
    mocks.onDeepLink?.({ link, known });
  });
};

vi.mock('@midnite/studio-feature-companion/renderer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@midnite/studio-feature-companion/renderer')>()),
  revealResource: vi.fn(),
}));
const openNotebook = vi.hoisted(() => vi.fn());
vi.mock('@midnite/studio-module-science/renderer', () => ({ openNotebook }));
vi.mock('@midnite/studio-feature-capture/renderer', () => ({ selectCapture: vi.fn() }));

describe('useDeepLinks', () => {
  beforeEach(() => {
    mocks.importFromApp = vi.fn(async ({ id }: { id: string }) => ({ ok: true, value: { id } }));
    vi.mocked(selectCapture).mockClear();
    useUiStore.setState({ selectedRepoId: null });
    useToastStore.setState({ toasts: [] });
    mocks.openResult = {
      ok: true,
      repo: { id: 'repo:/tmp/proposed', path: '/tmp/proposed', name: 'proposed', headRef: 'main', worktrees: [] },
    };
    render(<Harness />, { wrapper });
  });

  afterEach(() => cleanup());

  it('lands on a Science or Simulator tab, and opens the notebook a link names', async () => {
    openNotebook.mockReset().mockResolvedValue({ ok: true, value: { title: 'Lab' } });
    emit({ kind: 'view', view: 'science', tab: 'sim-worlds' }, false);
    expect(useUiStore.getState().activeView).toBe('science');
    expect(useScienceUi.getState()).toMatchObject({ section: 'simulator', simView: 'sim-worlds' });
    expect(openNotebook).not.toHaveBeenCalled();

    emit({ kind: 'view', view: 'science', tab: 'notebooks', notebook: 'nb-aaaaaaaaaaaa' }, false);
    expect(useScienceUi.getState()).toMatchObject({ section: 'science', scienceView: 'notebooks' });
    await waitFor(() => expect(openNotebook).toHaveBeenCalledWith('nb-aaaaaaaaaaaa'));
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('says so when the notebook a link names is gone', async () => {
    openNotebook.mockReset().mockResolvedValue({ ok: false, kind: 'error', message: 'Notebook not found' });
    emit({ kind: 'view', view: 'science', tab: 'notebooks', notebook: 'nb-aaaaaaaaaaaa' }, false);
    await waitFor(() => expect(useToastStore.getState().toasts).toMatchObject([{ message: "Couldn't open that notebook: Notebook not found", status: 'error' }]));
  });

  it('opens a known repo silently, with no dialog', () => {
    emit({ kind: 'open', repo: '/dev/known' }, true);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useUiStore.getState().selectedRepoId).toBe('repo:/dev/known');
  });

  it('gates an unknown repo behind a consent dialog naming the path', () => {
    emit({ kind: 'open', repo: '/tmp/proposed' }, false);

    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.getByText('/tmp/proposed')).toBeDefined();
    expect(useUiStore.getState().selectedRepoId).toBeNull();
  });

  it('opens and selects the repo once the unknown-path proposal is confirmed', async () => {
    emit({ kind: 'open', repo: '/tmp/proposed' }, false);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));

    await waitFor(() => expect(useUiStore.getState().selectedRepoId).toBe('repo:/tmp/proposed'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('never opens the repo when the proposal is cancelled', () => {
    emit({ kind: 'open', repo: '/tmp/proposed' }, false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useUiStore.getState().selectedRepoId).toBeNull();
  });

  it('toasts an error rather than selecting anything when opening the proposal fails', async () => {
    mocks.openResult = { ok: false, message: 'Not a git repository.' };
    emit({ kind: 'open', repo: '/tmp/proposed' }, false);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));

    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('Not a git repository.'),
    );
    expect(useUiStore.getState().selectedRepoId).toBeNull();
  });

  it('shows a clone link as a notice, never opening or cloning anything', () => {
    emit({ kind: 'clone', url: 'https://github.com/foo/bar.git' }, false);

    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.getByText(/https:\/\/github\.com\/foo\/bar\.git/)).toBeDefined();
    expect(useUiStore.getState().selectedRepoId).toBeNull();
  });

  it('a reveal link runs the engine with caller: link; an invalid ref is a toast', async () => {
    vi.mocked(revealResource).mockResolvedValue({ ok: true, did: 'revealed', label: 'PR 7' } as never);
    render(<Harness />, { wrapper });
    const ref = { kind: 'pull', repoId: 'repo:/r', number: 7 } as const;
    emit({ kind: 'reveal', ref }, false);
    expect(revealResource).toHaveBeenCalledWith(ref, { caller: 'link' });

    vi.mocked(revealResource).mockClear();
    emit({ kind: 'reveal', ref: null }, false);
    expect(revealResource).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.length).toBeGreaterThan(0);
  });

  it('a git link lands on Midnyte Git with the tab it names (runners on Host)', () => {
    render(<Harness />, { wrapper });
    useUiStore.setState({ screensaverLocked: false, activeView: 'landing' });
    useGitHostTab.setState({ tab: 'git-host' });
    emit({ kind: 'git', view: 'git-mirrors' }, false);
    expect(useUiStore.getState().activeView).toBe('git-host');
    expect(useGitHostTab.getState().tab).toBe('git-mirrors');
    emit({ kind: 'git', view: 'git-runners' }, false);
    expect(useGitHostTab.getState().tab).toBe('git-host');
  });

  it('a view link (the launcher\'s tiles) lands on the view and media tab; a locked screen is a toast', () => {
    useUiStore.setState({ screensaverLocked: false, activeView: 'landing', mediaTab: 'doc' });
    emit({ kind: 'view', view: 'media', tab: 'library' }, false);
    expect(useUiStore.getState().activeView).toBe('media');
    expect(useUiStore.getState().mediaTab).toBe('library');

    useUiStore.setState({ screensaverLocked: true });
    emit({ kind: 'view', view: 'sessions' }, false);
    expect(useUiStore.getState().activeView).toBe('media');
    expect(useToastStore.getState().toasts.at(-1)?.message).toMatch(/locked/);
    useUiStore.setState({ screensaverLocked: false });
  });

  it('lands the GameDev views on their tab, and sends an old media tab link to its new view', () => {
    useUiStore.setState({ screensaverLocked: false, activeView: 'landing', mediaTab: 'doc', gameEngineTab: 'editor' });
    emit({ kind: 'view', view: 'assets', tab: 'terrain' }, false);
    expect(useUiStore.getState().activeView).toBe('assets');
    expect(useUiStore.getState().mediaTab).toBe('terrain');

    emit({ kind: 'view', view: 'game-engine', tab: 'preview' }, false);
    expect(useUiStore.getState().activeView).toBe('game-engine');
    expect(useUiStore.getState().gameEngineTab).toBe('preview');

    // A link that still names Media with a tab that moved (a stale launcher, a saved link).
    useUiStore.setState({ activeView: 'landing' });
    emit({ kind: 'view', view: 'media', tab: 'sprite' }, false);
    expect(useUiStore.getState().activeView).toBe('assets');
    expect(useUiStore.getState().mediaTab).toBe('sprite');
    emit({ kind: 'view', view: 'media', tab: 'game' }, false);
    expect(useUiStore.getState().activeView).toBe('game-engine');
    expect(useUiStore.getState().gameEngineTab).toBe('editor');
  });

  it('an agent run that failed validation in main is a toast, and nothing is asked or started', async () => {
    render(<Harness />, { wrapper });
    emit({ kind: 'run', run: null }, false);
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.message).toMatch(/isn't one Midnyte can start/));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('an agent run for a repository that is not open here is refused — never opened or cloned', async () => {
    render(<Harness />, { wrapper });
    emit({ kind: 'run', run: { issueUrl: 'https://github.com/someone-else/unknown/issues/1', skill: '/midnite-create' } }, false);
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.message).toMatch(/someone-else\/unknown isn't open/));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('an agent run for an open repository asks first, naming the checkout', async () => {
    useUiStore.setState({ screensaverLocked: false, launchAndRunEnabled: false });
    render(<Harness />, { wrapper });
    emit({ kind: 'run', run: { issueUrl: 'https://github.com/bilo-io/midnite-studio/issues/42', skill: '/midnite-create' } }, false);
    expect(await screen.findByText('Run this task in an agent?', undefined, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText(/In \/tmp\/known/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
  });

  it('a capture link that failed validation in main is a toast, and nothing is asked or imported', () => {
    emit({ kind: 'capture', id: null }, false);
    expect(useToastStore.getState().toasts.at(-1)?.message).toMatch(/doesn't point at a capture/);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.importFromApp).not.toHaveBeenCalled();
  });

  it('a capture link asks first; cancelling imports nothing', () => {
    emit({ kind: 'capture', id: 'cap-20261018-093000-abcdef12' }, false);
    expect(screen.getByText('Import this capture from Midnyte Capture?')).toBeTruthy();
    expect(mocks.importFromApp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mocks.importFromApp).not.toHaveBeenCalled();
  });

  it('a confirmed capture link imports it, selects it and lands on Capture', async () => {
    useUiStore.setState({ screensaverLocked: false, activeView: 'landing' });
    emit({ kind: 'capture', id: 'cap-20261018-093000-abcdef12' }, false);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(useUiStore.getState().activeView).toBe('capture'));
    expect(mocks.importFromApp).toHaveBeenCalledWith({ id: 'cap-20261018-093000-abcdef12' });
    expect(selectCapture).toHaveBeenCalledWith('cap-20261018-093000-abcdef12');
  });

  it('a settings link with a page selects that Settings page; a locked screen leaves it alone', () => {
    useUiStore.setState({ screensaverLocked: false, activeView: 'landing', settingsPage: 'appearance' });
    emit({ kind: 'view', view: 'settings', page: 'mcp' }, false);
    expect(useUiStore.getState().activeView).toBe('settings');
    expect(useUiStore.getState().settingsPage).toBe('mcp');

    useUiStore.setState({ screensaverLocked: true, activeView: 'landing' });
    emit({ kind: 'view', view: 'settings', page: 'monitor' }, false);
    expect(useUiStore.getState().activeView).toBe('landing');
    expect(useUiStore.getState().settingsPage).toBe('mcp');
    useUiStore.setState({ screensaverLocked: false });
  });
});

