import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkspaceDescriptor } from '@midnite/studio-shared';

import { fixtures } from '../../../test-support/fixtures';
import { renderView } from '../../../test-support/render';
import { ToastHost } from '../../components/toast-host';
import { useUiStore } from '../../store/ui-store';
import { ReposPanel } from './repos-panel';
import { useWorkspacesStore } from './workspaces-store';

beforeEach(() => {
  useWorkspacesStore.getState().reset();
  useUiStore.setState({
    collapsedWorkspaces: [],
    workspaceOrder: [],
    favouriteRepoIds: [],
  });
});

afterEach(cleanup);

describe('workspaces, assembled through the real bridge', () => {
  it('creates a workspace from the header menu and renders collapse/fetch-all buttons', async () => {
    renderView(
      <ToastHost>
        <ReposPanel />
      </ToastHost>,
      {
        fixtures: {
          ...fixtures,
          extraRepos: [{ id: 'repo-2', name: 'other-repo', path: '/tmp/other-repo' }],
          pickDirectoryResult: '/tmp/work-ws',
        },
        uiState: { showAllRepos: true },
      },
    );
    await screen.findAllByRole('heading', { name: 'Worktrees' });

    fireEvent.click(screen.getByRole('button', { name: 'Workspaces…' }));
    const newWsItem = await screen.findByRole('menuitem', { name: 'New workspace…' });
    fireEvent.click(newWsItem);

    const name = (await screen.findByLabelText('Workspace name')) as HTMLInputElement;
    expect(name.value).toBe('work-ws');
    fireEvent.change(name, { target: { value: 'Work Group' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByRole('button', { name: /^Work Group \d+$/ })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Collapse all repositories in Work Group' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Fetch all repositories in Work Group' }),
    ).toBeTruthy();
  });

  it('adds a repo to multiple workspaces, removes it, renames workspace, and shows missing members greyed', async () => {
    const ws1: WorkspaceDescriptor = {
      id: 'ws-1',
      name: 'Alpha',
      filePath: '/tmp/alpha/Alpha.code-workspace',
      folderPath: '/tmp/alpha',
      members: [{ path: '/tmp/alpha/missing-dir', repoId: null, missing: true }],
      icon: null,
      color: null,
      error: null,
    };
    const ws2: WorkspaceDescriptor = {
      id: 'ws-2',
      name: 'Beta',
      filePath: '/tmp/beta/Beta.code-workspace',
      folderPath: '/tmp/beta',
      members: [],
      icon: null,
      color: null,
      error: null,
    };

    renderView(
      <ToastHost>
        <ReposPanel />
      </ToastHost>,
      {
        fixtures: {
          ...fixtures,
          extraRepos: [{ id: 'repo-2', name: 'other-repo', path: '/tmp/other-repo' }],
          workspaces: [ws1, ws2],
        },
        uiState: { showAllRepos: true },
      },
    );

    expect(await screen.findByRole('button', { name: /^Alpha 1$/ })).toBeTruthy();
    expect(screen.getByTestId('workspace-missing-member')).toBeTruthy();

    // Add other-repo to Alpha via its context menu
    const otherRepoBtn = screen.getByRole('button', { name: 'other-repo' });
    fireEvent.contextMenu(otherRepoBtn);
    const addToWsItem = await screen.findByRole('menuitem', { name: 'Add to workspace' });
    fireEvent.mouseEnter(addToWsItem);
    const alphaItem = await screen.findByRole('menuitem', { name: 'Alpha' });
    fireEvent.click(alphaItem);

    // Alpha now has 2 members (missing-dir + other-repo)
    expect(await screen.findByRole('button', { name: /^Alpha 2$/ })).toBeTruthy();

    // Add other-repo to Beta as well (multi-workspace membership)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'other-repo' }));
    fireEvent.mouseEnter(await screen.findByRole('menuitem', { name: 'Add to workspace' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Beta' }));
    expect(await screen.findByRole('button', { name: /^Beta 1$/ })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'other-repo' })).toHaveLength(2);

    // Remove other-repo from Alpha
    fireEvent.contextMenu(screen.getAllByRole('button', { name: 'other-repo' })[0]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove from Alpha' }));
    expect(await screen.findByRole('button', { name: /^Alpha 1$/ })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'other-repo' })).toHaveLength(1);

    // Rename Alpha
    fireEvent.click(screen.getByRole('button', { name: 'Actions for workspace Alpha' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename…' }));
    const renameInput = await screen.findByLabelText('Workspace name');
    fireEvent.change(renameInput, { target: { value: 'Alpha Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByRole('button', { name: /^Alpha Renamed 1$/ })).toBeTruthy();
  });
});
