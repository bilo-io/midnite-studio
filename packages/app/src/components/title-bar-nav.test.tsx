import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { keys } from '../services/queries';
import { useWorkspacesStore } from '../features/repos/workspaces-store';
import { useUiStore } from '../store/ui-store';
import { DialogHost } from './dialog-host';
import { ToastHost } from './toast-host';
import { PAGE_LABEL_REVEAL_MS, TitleBarNav } from './title-bar-nav';

function withProviders(ui: React.ReactElement, client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <ToastHost>
        <DialogHost>{ui}</DialogHost>
      </ToastHost>
    </QueryClientProvider>
  );
}

describe('TitleBarNav Breadcrumbs', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useUiStore.setState({
      selectedRepoId: null,
      selectedWorktreePath: null,
      activeView: 'graph',
    });
  });

  afterEach(cleanup);

  it('renders repo breadcrumb with rainbow pill class when repo selected', () => {
    client.setQueryData(keys.repos, [
      {
        id: 'repo-1',
        name: 'my-awesome-repo',
        path: '/path/to/my-awesome-repo',
        worktrees: [],
      },
    ]);
    useUiStore.setState({ selectedRepoId: 'repo-1' });

    render(withProviders(<TitleBarNav />, client));
    const repoElement = screen.getByText('my-awesome-repo').closest('.breadcrumb-repo-pill');
    expect(repoElement).not.toBeNull();
  });

  it('shows the repo logo before the repo pill, and nothing when there is none', () => {
    client.setQueryData(keys.repos, [
      { id: 'repo-1', name: 'my-awesome-repo', path: '/p/my-awesome-repo', worktrees: [] },
    ]);
    useUiStore.setState({ selectedRepoId: 'repo-1' });

    client.setQueryData(['repo-logo', 'repo-1'], null);
    const { unmount } = render(withProviders(<TitleBarNav />, client));
    expect(screen.queryByTestId('breadcrumb-repo-logo')).toBeNull();
    unmount();

    client.setQueryData(['repo-logo', 'repo-1'], 'data:image/svg+xml;base64,PHN2Zy8+');
    render(withProviders(<TitleBarNav />, client));
    const logo = screen.getByTestId('breadcrumb-repo-logo');
    const pill = screen.getByText('my-awesome-repo').closest('.breadcrumb-repo-pill') as HTMLElement;
    expect(logo.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders branch breadcrumb with bold primary color class', () => {
    client.setQueryData(keys.repos, [
      {
        id: 'repo-1',
        name: 'my-awesome-repo',
        path: '/path/to/my-awesome-repo',
        worktrees: [],
      },
    ]);
    client.setQueryData(keys.status('repo-1'), {
      branch: { head: 'feature/great-ui', detached: false, ahead: 0, behind: 0, upstream: null },
      entries: [],
      inProgress: null,
    });
    useUiStore.setState({ selectedRepoId: 'repo-1' });

    render(withProviders(<TitleBarNav />, client));
    const branchText = screen.getByText('feature/great-ui');
    expect(branchText).toBeDefined();
    expect(branchText.className).toContain('font-bold');
    expect(branchText.className).toContain('text-primary');
  });

  it('keeps the repo and branch labels permanently, without the folding class', () => {
    client.setQueryData(keys.repos, [
      { id: 'repo-1', name: 'my-awesome-repo', path: '/path/to/my-awesome-repo', worktrees: [] },
    ]);
    client.setQueryData(keys.status('repo-1'), {
      branch: { head: 'feature/great-ui', detached: false, ahead: 0, behind: 0, upstream: null },
      entries: [],
      inProgress: null,
    });
    useUiStore.setState({ selectedRepoId: 'repo-1' });

    render(withProviders(<TitleBarNav />, client));
    expect(screen.getByText('my-awesome-repo').className).not.toContain('breadcrumb-page-label');
    expect(screen.getByText('feature/great-ui').className).not.toContain('breadcrumb-page-label');
  });

  describe('the page label', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('is revealed on arrival and folded away after PAGE_LABEL_REVEAL_MS', () => {
      render(withProviders(<TitleBarNav />, client));

      const label = screen.getByText('Timeline');
      expect(label.className).toContain('breadcrumb-page-label');
      expect(label.dataset.revealed).toBe('true');

      act(() => {
        vi.advanceTimersByTime(PAGE_LABEL_REVEAL_MS);
      });

      // Still in the accessibility tree — only its width is gone, which is what
      // lets hover bring it back without a re-render.
      expect(screen.getByText('Timeline').dataset.revealed).toBe('false');
    });

    it('re-reveals the label when the view changes', () => {
      render(withProviders(<TitleBarNav />, client));
      act(() => {
        vi.advanceTimersByTime(PAGE_LABEL_REVEAL_MS);
      });
      expect(screen.getByText('Timeline').dataset.revealed).toBe('false');

      act(() => {
        useUiStore.setState({ activeView: 'actions' });
      });
      expect(screen.getByText('Actions').dataset.revealed).toBe('true');
    });
  });

  /**
   * Ad hoc: the repo crumb is the first `filterable` opt-in to `ContextMenu`'s
   * search box — see `context-menu.test.tsx` for the box's own behaviour.
   */
  describe('the repo switcher', () => {
    it('excludes the current repo and skips the filter box under the threshold', () => {
      client.setQueryData(keys.repos, [
        { id: 'repo-0', name: 'repo-0', path: '/p/repo-0', worktrees: [] },
        { id: 'repo-1', name: 'repo-1', path: '/p/repo-1', worktrees: [] },
      ]);
      useUiStore.setState({ selectedRepoId: 'repo-0' });

      render(withProviders(<TitleBarNav />, client));
      fireEvent.click(screen.getByText('repo-0'));

      expect(screen.queryByPlaceholderText('Find a repo…')).toBeNull();
      expect(screen.getByRole('menuitem', { name: 'repo-1' })).toBeDefined();
      expect(screen.queryByRole('menuitem', { name: 'repo-0' })).toBeNull();
    });

    it('opens a filterable, autofocused switcher above the threshold, matching name or path', () => {
      const repos = Array.from({ length: 8 }, (_, i) => ({
        id: `repo-${i}`,
        name: `repo-${i}`,
        path: `/path/to/repo-${i}`,
        worktrees: [],
      }));
      client.setQueryData(keys.repos, repos);
      useUiStore.setState({ selectedRepoId: 'repo-0' });

      render(withProviders(<TitleBarNav />, client));
      fireEvent.click(screen.getByText('repo-0'));

      const box = screen.getByPlaceholderText('Find a repo…');
      expect(document.activeElement).toBe(box);

      fireEvent.change(box, { target: { value: 'repo-3' } });
      expect(screen.getByRole('menuitem', { name: 'repo-3' })).toBeDefined();
      expect(screen.queryByRole('menuitem', { name: 'repo-4' })).toBeNull();
    });
    it('ends with "Add a repository…", which opens the add-repo modal — even with one repo', () => {
      client.setQueryData(keys.repos, [
        { id: 'repo-0', name: 'repo-0', path: '/p/repo-0', worktrees: [] },
      ]);
      client.setQueryData(keys.forgeAccounts, []);
      useUiStore.setState({ selectedRepoId: 'repo-0' });

      render(withProviders(<TitleBarNav />, client));
      fireEvent.click(screen.getByText('repo-0'));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Add a repository…' }));

      expect(screen.getByTestId('add-repo-modal')).toBeDefined();
    });
    it('groups repos under Favourites, Repositories and workspace headers', () => {
      const repos = ['cur', 'fav', 'loose', 'ws-a', 'ws-b'].map((id) => ({
        id,
        name: id,
        path: `/p/${id}`,
        worktrees: [],
      }));
      client.setQueryData(keys.repos, repos);
      useUiStore.setState({ selectedRepoId: 'cur', favouriteRepoIds: ['fav'], workspaceOrder: [] });
      useWorkspacesStore.setState({
        workspaces: [
          {
            id: 'w1',
            name: 'Platform',
            filePath: '/p/platform.code-workspace',
            folderPath: '/p',
            members: [
              { path: '/p/ws-a', repoId: 'ws-a', missing: false },
              { path: '/p/ws-b', repoId: 'ws-b', missing: false },
              { path: '/p/cur', repoId: 'cur', missing: false },
            ],
            icon: null,
            color: null,
          },
        ],
      } as never);

      render(withProviders(<TitleBarNav />, client));
      fireEvent.click(screen.getByText('cur'));

      const menu = screen.getByRole('menu');
      const sequence = Array.from(
        menu.querySelectorAll('[data-menu-header], [role="menuitem"]'),
      ).map((el) => (el.hasAttribute('data-menu-header') ? `# ${el.textContent}` : el.textContent));
      expect(sequence).toEqual([
        '# Favourites',
        'fav',
        '# Repositories',
        'loose',
        '# Platform',
        'ws-a',
        'ws-b',
        'Add a repository…',
      ]);
      useWorkspacesStore.setState({ workspaces: [] } as never);
      useUiStore.setState({ favouriteRepoIds: [] });
    });
  });

  describe('the branch picker', () => {
    const ref = (name: string, kind: 'localBranch' | 'remoteBranch', extra = {}) => ({
      name,
      fullName: kind === 'localBranch' ? `refs/heads/${name}` : `refs/remotes/${name}`,
      kind,
      sha: 'abc',
      upstream: null,
      isHead: false,
      worktreePath: null,
      ...extra,
    });

    beforeEach(() => {
      client.setQueryData(keys.repos, [
        { id: 'repo-1', name: 'my-awesome-repo', path: '/p', worktrees: [] },
      ]);
      client.setQueryData(keys.status('repo-1'), {
        branch: { head: 'main', detached: false, ahead: 0, behind: 0, upstream: null },
        entries: [],
        inProgress: null,
      });
      client.setQueryData(keys.refs('repo-1'), [
        ref('main', 'localBranch', { isHead: true }),
        ref('dev', 'localBranch'),
        ref('origin/main', 'remoteBranch'),
        ref('origin/HEAD', 'remoteBranch'),
        ref('origin/feature/x', 'remoteBranch'),
      ]);
      useUiStore.setState({ selectedRepoId: 'repo-1' });
    });

    it('lists local branches and remote-only branches, filterable, and checks out by short name', async () => {
      const checkout = vi.fn().mockResolvedValue({ ok: true });
      (window as unknown as { midniteStudio: unknown }).midniteStudio = {
        ops: { checkout },
        status: { get: vi.fn().mockResolvedValue({ branch: { oid: null } }) },
      };
      render(withProviders(<TitleBarNav />, client));
      fireEvent.click(screen.getByText('main', { selector: 'span' }));

      expect(screen.getByRole('menuitemradio', { name: 'main' })).toBeDefined();
      expect(screen.getByRole('menuitemradio', { name: 'dev' })).toBeDefined();
      expect(screen.queryByRole('menuitemradio', { name: 'origin/main' })).toBeNull();
      expect(screen.queryByRole('menuitemradio', { name: 'origin/HEAD' })).toBeNull();

      fireEvent.change(screen.getByPlaceholderText('Find a branch…'), { target: { value: 'feat' } });
      expect(screen.queryByRole('menuitemradio', { name: 'dev' })).toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByRole('menuitemradio', { name: 'origin/feature/x' }));
      });
      expect(checkout).toHaveBeenCalledWith(
        expect.objectContaining({ repoId: 'repo-1', target: 'feature/x', detach: false }),
      );
    });
  });
});
