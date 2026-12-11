import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  MidniteStudioBridge,
  RepoDescriptor,
  WorkspaceDescriptor,
} from '@midnite/studio-shared';

import { useLegacyRepoGroupsStore } from '../../store/migrate-repo-groups';
import { useUiStore } from '../../store/ui-store';
import { MigrateGroupsDialog } from './migrate-groups-dialog';
import { useWorkspacesStore } from './workspaces-store';

const repos: RepoDescriptor[] = [
  { id: 'r1', name: 'api', path: '/Users/dev/work/api', headRef: null, worktrees: [] },
  { id: 'r2', name: 'web', path: '/Users/dev/work/web', headRef: null, worktrees: [] },
  { id: 'r3', name: 'play', path: '/Users/dev/oss/play', headRef: null, worktrees: [] },
];

const makeWorkspace = (overrides: Partial<WorkspaceDescriptor> = {}): WorkspaceDescriptor => ({
  id: 'ws-1',
  name: 'Work',
  filePath: '/Users/dev/work/Work.code-workspace',
  folderPath: '/Users/dev/work',
  members: [],
  icon: null,
  color: null,
  error: null,
  ...overrides,
});

function installBridge(overrides: {
  pickDirectoryResult?: string | null;
  create?: MidniteStudioBridge['workspaces']['create'];
  open?: MidniteStudioBridge['workspaces']['open'];
  addRepo?: MidniteStudioBridge['workspaces']['addRepo'];
  setMeta?: MidniteStudioBridge['workspaces']['setMeta'];
} = {}) {
  const pickDirectory = vi.fn().mockResolvedValue(overrides.pickDirectoryResult ?? null);
  const create =
    overrides.create ??
    vi.fn(async ({ folderPath, name }) => ({
      ok: true as const,
      value: makeWorkspace({
        id: `ws-${name.toLowerCase()}`,
        name,
        folderPath,
        filePath: `${folderPath}/${name}.code-workspace`,
      }),
    }));
  const open =
    overrides.open ??
    vi.fn(async ({ filePath } = {}) => ({
      ok: true as const,
      value: filePath
        ? makeWorkspace({
            id: 'ws-opened',
            name: 'Work',
            filePath,
            folderPath: filePath.slice(0, filePath.lastIndexOf('/')),
          })
        : null,
    }));
  const addRepo =
    overrides.addRepo ??
    vi.fn(async ({ id }) => ({
      ok: true as const,
      value: makeWorkspace({ id }),
    }));
  const setMeta =
    overrides.setMeta ??
    vi.fn(async ({ id, color }) => ({
      ok: true as const,
      value: makeWorkspace({ id, color: color ?? null }),
    }));

  (window as unknown as { midniteStudio: Partial<MidniteStudioBridge> }).midniteStudio = {
    repos: {
      list: vi.fn().mockResolvedValue(repos),
      pickDirectory,
    } as unknown as MidniteStudioBridge['repos'],
    workspaces: {
      list: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      create,
      open,
      addRepo,
      setMeta,
      onChanged: vi.fn(() => () => {}),
    } as unknown as MidniteStudioBridge['workspaces'],
  } as Partial<MidniteStudioBridge>;

  return { pickDirectory, create, open, addRepo, setMeta };
}

function renderDialog() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MigrateGroupsDialog />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useWorkspacesStore.getState().reset();
  useLegacyRepoGroupsStore.getState().clear();
  useUiStore.setState({ collapsedWorkspaces: [] });
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

describe('MigrateGroupsDialog', () => {
  it('renders nothing when there are no pending legacy groups', () => {
    installBridge();
    renderDialog();
    expect(screen.queryByTestId('migrate-groups-dialog')).toBeNull();
  });

  it('defaults each row folder to the common parent directory and supports folder picker', async () => {
    const { pickDirectory } = installBridge({ pickDirectoryResult: '/Users/dev/custom' });
    useLegacyRepoGroupsStore.getState().setPending({
      groups: [
        { id: 'g1', name: 'Work', color: 'green' },
        { id: 'g2', name: 'OSS' },
      ],
      membership: { r1: 'g1', r2: 'g1', r3: 'g2' },
      collapsed: ['g1'],
    });

    renderDialog();

    expect(await screen.findByRole('heading', { name: 'Groups are now Workspaces' })).toBeTruthy();
    expect(await screen.findByText('api, web')).toBeTruthy();
    expect(await screen.findByText('play')).toBeTruthy();

    const workFolder = screen.getByLabelText('Folder for Work') as HTMLInputElement;
    const ossFolder = screen.getByLabelText('Folder for OSS') as HTMLInputElement;
    await waitFor(() => {
      expect(workFolder.value).toBe('/Users/dev/work');
      expect(ossFolder.value).toBe('/Users/dev/oss');
    });

    expect((screen.getByLabelText('Include Work') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Include OSS') as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Browse folder for Work' }));
    await waitFor(() => expect(pickDirectory).toHaveBeenCalled());
    await waitFor(() => expect(workFolder.value).toBe('/Users/dev/custom'));
  });

  it('creates workspaces, adds members, copies color and collapsed state, and clears pending state', async () => {
    const { create, addRepo, setMeta } = installBridge();
    useLegacyRepoGroupsStore.getState().setPending({
      groups: [{ id: 'g1', name: 'Work', color: 'green' }],
      membership: { r1: 'g1', r2: 'g1' },
      collapsed: ['g1'],
    });

    renderDialog();

    const workFolder = (await screen.findByLabelText('Folder for Work')) as HTMLInputElement;
    await waitFor(() => expect(workFolder.value).toBe('/Users/dev/work'));

    fireEvent.click(screen.getByRole('button', { name: 'Create workspaces' }));

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({ folderPath: '/Users/dev/work', name: 'Work' });
      expect(addRepo).toHaveBeenCalledWith({ id: 'ws-work', repoId: 'r1' });
      expect(addRepo).toHaveBeenCalledWith({ id: 'ws-work', repoId: 'r2' });
      expect(setMeta).toHaveBeenCalledWith({ id: 'ws-work', color: 'green' });
      expect(useUiStore.getState().collapsedWorkspaces).toContain('ws-work');
      expect(useLegacyRepoGroupsStore.getState().pending).toBeNull();
    });
  });

  it('shows inline error on a failed row without blocking others, and allows opening existing instead', async () => {
    const create = vi.fn(async ({ name }: { folderPath: string; name: string }) => {
      if (name === 'Work') {
        return { ok: false as const, kind: 'error' as const, message: 'Workspace file already exists.' };
      }
      return {
        ok: true as const,
        value: makeWorkspace({
          id: 'ws-oss',
          name,
          folderPath: '/Users/dev/oss',
          filePath: '/Users/dev/oss/OSS.code-workspace',
        }),
      };
    });
    const open = vi.fn(async ({ filePath } = {}) => ({
      ok: true as const,
      value: makeWorkspace({
        id: 'ws-work-existing',
        name: 'Work',
        filePath: filePath ?? '/Users/dev/work/Work.code-workspace',
        folderPath: '/Users/dev/work',
      }),
    }));

    const { addRepo } = installBridge({ create, open });
    useLegacyRepoGroupsStore.getState().setPending({
      groups: [
        { id: 'g1', name: 'Work' },
        { id: 'g2', name: 'OSS' },
      ],
      membership: { r1: 'g1', r3: 'g2' },
      collapsed: [],
    });

    renderDialog();

    const workFolder = (await screen.findByLabelText('Folder for Work')) as HTMLInputElement;
    await waitFor(() => expect(workFolder.value).toBe('/Users/dev/work'));

    fireEvent.click(screen.getByRole('button', { name: 'Create workspaces' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Workspace file already exists.');
      expect(addRepo).toHaveBeenCalledWith({ id: 'ws-oss', repoId: 'r3' });
    });

    expect(useLegacyRepoGroupsStore.getState().pending).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open instead' }));

    await waitFor(() => {
      expect(open).toHaveBeenCalledWith({ filePath: '/Users/dev/work/Work.code-workspace' });
      expect(useLegacyRepoGroupsStore.getState().pending).toBeNull();
    });
  });

  it('states groups will be discarded on Skip and clears pending state', async () => {
    installBridge();
    useLegacyRepoGroupsStore.getState().setPending({
      groups: [{ id: 'g1', name: 'Work' }],
      membership: { r1: 'g1' },
      collapsed: [],
    });

    renderDialog();

    expect(await screen.findByText(/discard your legacy groups/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

    expect(useLegacyRepoGroupsStore.getState().pending).toBeNull();
    expect(screen.queryByTestId('migrate-groups-dialog')).toBeNull();
  });
});
