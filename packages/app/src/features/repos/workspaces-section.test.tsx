import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LuFolderPlus, LuLayers } from 'react-icons/lu';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkspaceDescriptor } from '@midnite/studio-shared';

import { DialogHost } from '../../components/dialog-host';
import { useUiStore } from '../../store/ui-store';
import {
  MissingWorkspaceMemberRow,
  RepoFavouritesSection,
  WorkspaceHeader,
  WorkspaceMenuButton,
} from './workspaces-section';
import {
  orderWorkspaces,
  resolveWorkspaceIconUrl,
  useWorkspacesStore,
} from './workspaces-store';

const makeWs = (overrides: Partial<WorkspaceDescriptor> = {}): WorkspaceDescriptor => ({
  id: 'ws-1',
  name: 'Work',
  filePath: '/tmp/ws/Work.code-workspace',
  folderPath: '/tmp/ws',
  members: [],
  icon: null,
  color: null,
  error: null,
  ...overrides,
});

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  useWorkspacesStore.getState().reset();
  useUiStore.setState({
    collapsedWorkspaces: [],
    workspaceOrder: [],
    favouriteRepoIds: [],
    activeWorkspaceId: null,
    selectedRepoId: 'repo-1',
  });
});

describe('workspaces — store & helpers', () => {
  it('stores and updates workspaces without persisting them', () => {
    const ws = makeWs();
    useWorkspacesStore.getState().setWorkspaces([ws]);
    expect(useWorkspacesStore.getState().workspaces).toHaveLength(1);
    expect(useWorkspacesStore.getState().hydrated).toBe(true);

    useWorkspacesStore.getState().upsertWorkspace({ ...ws, name: 'Renamed' });
    expect(useWorkspacesStore.getState().workspaces[0]?.name).toBe('Renamed');

    useWorkspacesStore.getState().removeWorkspace(ws.id);
    expect(useWorkspacesStore.getState().workspaces).toHaveLength(0);
  });

  it('toggles collapse state for a workspace', () => {
    expect(useUiStore.getState().collapsedWorkspaces).not.toContain('ws-1');
    useUiStore.getState().toggleWorkspace('ws-1');
    expect(useUiStore.getState().collapsedWorkspaces).toContain('ws-1');
    useUiStore.getState().toggleWorkspace('ws-1');
    expect(useUiStore.getState().collapsedWorkspaces).not.toContain('ws-1');
  });

  it('orders workspaces by workspaceOrder and appends new ones', () => {
    const w1 = makeWs({ id: 'ws-1', name: 'First' });
    const w2 = makeWs({ id: 'ws-2', name: 'Second' });
    const w3 = makeWs({ id: 'ws-3', name: 'Third' });

    useUiStore.getState().setWorkspaceOrder(['ws-3', 'ws-1']);
    const ordered = orderWorkspaces([w1, w2, w3], useUiStore.getState().workspaceOrder);
    expect(ordered.map((w) => w.name)).toEqual(['Third', 'First', 'Second']);
  });

  it('resolves workspace icon URL inside a member repo and returns null otherwise', () => {
    const wsInside = makeWs({
      icon: '/tmp/ws/repo-a/assets/logo.png',
      members: [{ path: '/tmp/ws/repo-a', repoId: 'repo-a', missing: false }],
    });
    expect(resolveWorkspaceIconUrl(wsInside, [])).toBe(
      'mstudio-file://repo/repo-a/assets/logo.png?as=image',
    );

    const wsOutside = makeWs({
      icon: '/tmp/other/logo.png',
      members: [{ path: '/tmp/ws/repo-a', repoId: 'repo-a', missing: false }],
    });
    expect(resolveWorkspaceIconUrl(wsOutside, [])).toBeNull();
  });

  it('toggles repo favourite status', () => {
    expect(useUiStore.getState().favouriteRepoIds).toEqual([]);
    useUiStore.getState().toggleFavouriteRepo('repo-1');
    expect(useUiStore.getState().favouriteRepoIds).toEqual(['repo-1']);
    useUiStore.getState().toggleFavouriteRepo('repo-2');
    expect(useUiStore.getState().favouriteRepoIds).toEqual(['repo-1', 'repo-2']);
    useUiStore.getState().toggleFavouriteRepo('repo-1');
    expect(useUiStore.getState().favouriteRepoIds).toEqual(['repo-2']);
  });
});

describe('workspaces — WorkspaceHeader component', () => {
  it('renders collapse/expand all button and handles clicks', () => {
    const ws = makeWs();
    const onToggleCollapseAll = vi.fn();

    render(
      <DialogHost>
        <WorkspaceHeader
          workspace={ws}
          repoCount={2}
          open={true}
          onToggle={() => {}}
          onToggleCollapseAll={onToggleCollapseAll}
          allCollapsed={false}
        />
      </DialogHost>,
    );

    const collapseBtn = screen.getByRole('button', { name: 'Collapse all repositories in Work' });
    expect(collapseBtn).toBeTruthy();

    fireEvent.click(collapseBtn);
    expect(onToggleCollapseAll).toHaveBeenCalledTimes(1);
  });

  it('renders fetch all button and handles clicks', () => {
    const ws = makeWs();
    const onFetchAll = vi.fn();

    render(
      <DialogHost>
        <WorkspaceHeader
          workspace={ws}
          repoCount={2}
          open={true}
          onToggle={() => {}}
          onFetchAll={onFetchAll}
          isFetching={false}
        />
      </DialogHost>,
    );

    const fetchBtn = screen.getByRole('button', { name: 'Fetch all repositories in Work' });
    expect(fetchBtn).toBeTruthy();
    expect(fetchBtn.getAttribute('aria-busy')).toBeNull();

    fireEvent.click(fetchBtn);
    expect(onFetchAll).toHaveBeenCalledTimes(1);
  });

  it('renders rotating custom css spinner while fetching', () => {
    const ws = makeWs();

    render(
      <DialogHost>
        <WorkspaceHeader
          workspace={ws}
          repoCount={2}
          open={true}
          onToggle={() => {}}
          onFetchAll={() => {}}
          isFetching={true}
        />
      </DialogHost>,
    );

    const fetchBtn = screen.getByRole('button', { name: 'Fetch all repositories in Work' });
    expect(fetchBtn.getAttribute('aria-busy')).toBe('true');

    const spinner = fetchBtn.querySelector('.animate-spin');
    expect(spinner).not.toBeNull();
    expect(spinner?.className).toContain('border-r-current');
    expect(fetchBtn.querySelector('svg')).toBeNull();
  });

  it('renders fully saturated color pill when workspace has color', () => {
    const ws = makeWs({ id: 'ws-1', name: 'Frontend', color: 'blue' });

    render(
      <DialogHost>
        <WorkspaceHeader workspace={ws} repoCount={3} open={true} onToggle={() => {}} />
      </DialogHost>,
    );

    const pill = screen.getByTestId('workspace-pill-ws-1');
    expect(pill).toBeTruthy();
    expect(pill.textContent).toBe('Frontend');
    expect(pill.style.backgroundColor).toBe('rgb(59, 130, 246)');
    expect(pill.style.color).toBe('rgb(255, 255, 255)');
  });

  it('renders icon img when resolved and falls back to LuLayers glyph on error', () => {
    const ws = makeWs({
      icon: '/tmp/ws/repo-a/icon.png',
      members: [{ path: '/tmp/ws/repo-a', repoId: 'repo-a', missing: false }],
    });

    const { container } = render(
      <DialogHost>
        <WorkspaceHeader workspace={ws} repoCount={1} open={true} onToggle={() => {}} />
      </DialogHost>,
    );

    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('mstudio-file://repo/repo-a/icon.png?as=image');

    fireEvent.error(img!);
    expect(container.querySelector('img')).toBeNull();
    // Fallback LuLayers svg is rendered inside the workspace header button
    const toggleBtn = screen.getByRole('button', { name: /Work 1/ });
    expect(toggleBtn.querySelectorAll('svg').length).toBeGreaterThanOrEqual(1);
  });

  it('shows delete confirm dialog naming the file path and stating repos are untouched', async () => {
    const ws = makeWs({ filePath: '/tmp/ws/Work.code-workspace' });

    render(
      <DialogHost>
        <WorkspaceHeader workspace={ws} repoCount={1} open={true} onToggle={() => {}} />
      </DialogHost>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Actions for workspace Work' }));
    const deleteItem = await screen.findByRole('menuitem', { name: 'Delete workspace file…' });
    fireEvent.click(deleteItem);

    expect(
      await screen.findByText(
        'Move "/tmp/ws/Work.code-workspace" to the Trash? The repositories themselves are untouched.',
      ),
    ).toBeTruthy();
  });
});

describe('workspaces — MissingWorkspaceMemberRow component', () => {
  it('renders greyed out with "Not a repository: <path>" tooltip', async () => {
    render(
      <MissingWorkspaceMemberRow
        member={{ path: '/tmp/ws/not-a-repo', repoId: null, missing: true }}
      />,
    );

    const row = screen.getByTestId('workspace-missing-member');
    expect(row.className).toContain('opacity-50');
    expect(row.textContent).toContain('not-a-repo');
    fireEvent.mouseEnter(row);
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toBe('Not a repository: /tmp/ws/not-a-repo');
  });
});

describe('workspaces — RepoFavouritesSection component', () => {
  const repo1 = {
    id: 'repo-1',
    name: 'repo-1',
    path: '/path/to/repo-1',
    headRef: 'refs/heads/main',
    worktrees: [],
  };

  it('renders favourites section with star icon and repo count', () => {
    render(
      <DialogHost>
        <RepoFavouritesSection repos={[repo1]} allCollapsed={false}>
          <div data-testid="child-repo">Repo 1 content</div>
        </RepoFavouritesSection>
      </DialogHost>,
    );

    const section = screen.getByTestId('repo-favourites-section');
    expect(section).toBeTruthy();
    expect(screen.getByText('Favourites')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByTestId('child-repo')).toBeTruthy();
  });

  it('toggles collapse for favourites when header is clicked', () => {
    render(
      <DialogHost>
        <RepoFavouritesSection repos={[repo1]} allCollapsed={false}>
          <div>Content</div>
        </RepoFavouritesSection>
      </DialogHost>,
    );

    const toggleBtn = screen.getByRole('button', { name: /Favourites/i });
    expect(useUiStore.getState().collapsedWorkspaces).not.toContain('favourites');

    fireEvent.click(toggleBtn);
    expect(useUiStore.getState().collapsedWorkspaces).toContain('favourites');

    fireEvent.click(toggleBtn);
    expect(useUiStore.getState().collapsedWorkspaces).not.toContain('favourites');
  });

  it('triggers onToggleCollapseAll and onFetchAll when actions clicked', () => {
    const onToggleCollapseAll = vi.fn();
    const onFetchAll = vi.fn();

    render(
      <DialogHost>
        <RepoFavouritesSection
          repos={[repo1]}
          allCollapsed={false}
          onToggleCollapseAll={onToggleCollapseAll}
          onFetchAll={onFetchAll}
        >
          <div>Content</div>
        </RepoFavouritesSection>
      </DialogHost>,
    );

    const collapseAllBtn = screen.getByRole('button', {
      name: 'Collapse all repositories in Favourites',
    });
    fireEvent.click(collapseAllBtn);
    expect(onToggleCollapseAll).toHaveBeenCalledTimes(1);

    const fetchAllBtn = screen.getByRole('button', {
      name: 'Fetch all repositories in Favourites',
    });
    fireEvent.click(fetchAllBtn);
    expect(onFetchAll).toHaveBeenCalledTimes(1);
  });

  it('activates and deactivates a workspace on header click without changing selectedRepoId', () => {
    const ws = makeWs({ id: 'ws-1', name: 'Work' });
    render(
      <DialogHost>
        <WorkspaceHeader workspace={ws} repoCount={2} open={true} onToggle={() => {}} />
      </DialogHost>,
    );

    const headerBtn = screen.getByRole('button', { name: /^Work 2$/ });
    expect(screen.queryByTestId('workspace-active-pill-ws-1')).toBeNull();

    fireEvent.click(headerBtn);
    expect(useUiStore.getState().activeWorkspaceId).toBe('ws-1');
    expect(useUiStore.getState().selectedRepoId).toBe('repo-1');
    expect(screen.getByTestId('workspace-active-pill-ws-1').textContent).toBe('Active');

    fireEvent.click(headerBtn);
    expect(useUiStore.getState().activeWorkspaceId).toBeNull();
    expect(screen.queryByTestId('workspace-active-pill-ws-1')).toBeNull();
  });

  it('clears activeWorkspaceId via Deactivate in the kebab menu', async () => {
    const ws = makeWs({ id: 'ws-1', name: 'Work' });
    useUiStore.setState({ activeWorkspaceId: 'ws-1' });
    render(
      <DialogHost>
        <WorkspaceHeader workspace={ws} repoCount={2} open={true} onToggle={() => {}} />
      </DialogHost>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Actions for workspace Work' }));
    const deactivate = await screen.findByRole('menuitem', { name: 'Deactivate' });
    fireEvent.click(deactivate);
    expect(useUiStore.getState().activeWorkspaceId).toBeNull();
  });
});

describe('workspaces — WorkspaceMenuButton component', () => {
  it('uses the LuFolderPlus icon rather than the redundant LuLayers icon', () => {
    const { container } = render(
      <DialogHost>
        <WorkspaceMenuButton />
      </DialogHost>,
    );
    const expected = render(<LuFolderPlus />).container.querySelector('svg')?.innerHTML;
    const redundant = render(<LuLayers />).container.querySelector('svg')?.innerHTML;
    const buttonSvg = container.querySelector('button[aria-label="Workspaces…"] svg')?.innerHTML;

    expect(buttonSvg).toBeDefined();
    expect(buttonSvg).toBe(expected);
    expect(buttonSvg).not.toBe(redundant);
  });
});
