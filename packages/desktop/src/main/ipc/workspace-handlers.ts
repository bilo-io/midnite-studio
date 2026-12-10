import { shell, dialog, type BrowserWindow } from 'electron';

import {
  CHANNELS,
  EVENT_CHANNELS,
  WORKSPACE_ICON_EXTENSIONS,
  failure,
  ok,
  schemas,
  type GitOpResult,
  type WorkspaceDescriptor,
} from '@midnite/studio-shared';
import type { z } from 'zod';

import { reconcileFetchScheduler } from '../fetch-scheduler';
import { defaultLogger } from '../log';
import { getRepo, listRepos, openRepo, repoEntries } from '../repo-registry';
import { reconcileWatchers } from '../watch-service';
import { broadcastToAllWindows } from '../window-manager';
import { createWorkspaceStore, type WorkspaceStore } from '../workspace-store';
import { handle, handleBare, handleFromSender } from './handle';

let store: WorkspaceStore | null = null;

/**
 * Configure the main-process `.code-workspace` store for the given `userData`
 * directory. Call once at boot before `restoreWorkspaces()`.
 */
export function configureWorkspaces(userDataDir: string): void {
  store?.dispose();
  store = createWorkspaceStore({
    userDataDir,
    repoEntries,
    getRepo,
    openRepo: async (path) => {
      const result = await openRepo(path);
      return result.ok
        ? { ok: true, repo: { id: result.repo.id, path: result.repo.path } }
        : result;
    },
    onReposChanged: async () => {
      const repos = (await listRepos()).map((repo) => ({ id: repo.id, path: repo.path }));
      await reconcileWatchers(repos);
      reconcileFetchScheduler(repos);
    },
    trashItem: (filePath) => shell.trashItem(filePath),
    onChanged: (workspaces) => broadcastToAllWindows(EVENT_CHANNELS.workspaceChanged, workspaces),
    log: defaultLogger,
  });
}

/**
 * Load `workspaces.json`, parse every tracked `.code-workspace` file, auto-open
 * member git repos, and arm directory watchers.
 */
export async function restoreWorkspaces(): Promise<void> {
  if (!store) return;
  await store.load();
}

/**
 * Stop all workspace directory watchers on app shutdown.
 */
export function disposeWorkspaces(): void {
  store?.dispose();
  store = null;
}

function handleWs<S extends z.ZodTypeAny, T>(
  channel: string,
  schema: S,
  run: (ws: WorkspaceStore, payload: z.output<S>) => Promise<GitOpResult<T>>,
): void {
  handle<S, GitOpResult<T>>(
    channel,
    schema,
    async (payload) => {
      if (!store) return failure('Workspace store is not initialized.');
      return run(store, payload);
    },
    (issue) => failure(issue),
  );
}

/**
 * Register all `.code-workspace` IPC handlers (Phase 155 Theme A).
 */
export function registerWorkspaceHandlers(getWindow: () => BrowserWindow | null): void {
  handleBare(CHANNELS.workspaceList, async (): Promise<GitOpResult<WorkspaceDescriptor[]>> => {
    if (!store) return failure('Workspace store is not initialized.');
    return store.list();
  });

  handleWs(CHANNELS.workspaceCreate, schemas.WorkspaceCreateRequest, (ws, req) => ws.create(req));

  handleFromSender(
    CHANNELS.workspaceOpen,
    schemas.WorkspaceOpenRequest,
    async (req, win): Promise<GitOpResult<WorkspaceDescriptor | null>> => {
      if (!store) return failure('Workspace store is not initialized.');
      if (req?.filePath) {
        return store.open(req.filePath);
      }
      const targetWin = win ?? getWindow();
      const options: Electron.OpenDialogOptions = {
        title: 'Open Workspace',
        buttonLabel: 'Open',
        properties: ['openFile'],
        filters: [{ name: 'VS Code Workspace', extensions: ['code-workspace'] }],
      };
      const picked = targetWin
        ? await dialog.showOpenDialog(targetWin, options)
        : await dialog.showOpenDialog(options);
      if (picked.canceled || !picked.filePaths[0]) {
        return ok(null);
      }
      return store.open(picked.filePaths[0]);
    },
    (issue) => failure(issue),
  );

  handleWs(CHANNELS.workspaceForget, schemas.WorkspaceForgetRequest, (ws, { id }) => ws.forget(id));
  handleWs(CHANNELS.workspaceDelete, schemas.WorkspaceDeleteRequest, (ws, { id }) => ws.delete(id));
  handleWs(CHANNELS.workspaceRename, schemas.WorkspaceRenameRequest, (ws, req) => ws.rename(req));
  handleWs(CHANNELS.workspaceSetMeta, schemas.WorkspaceSetMetaRequest, (ws, req) => ws.setMeta(req));
  handleWs(CHANNELS.workspaceAddRepo, schemas.WorkspaceAddRepoRequest, (ws, req) => ws.addRepo(req));
  handleWs(CHANNELS.workspaceRemoveRepo, schemas.WorkspaceRemoveRepoRequest, (ws, req) =>
    ws.removeRepo(req),
  );

  handleFromSender(
    CHANNELS.workspacePickIcon,
    schemas.WorkspacePickIconRequest,
    async ({ id }, win): Promise<GitOpResult<WorkspaceDescriptor | null>> => {
      if (!store) return failure('Workspace store is not initialized.');
      let descriptor = store.getById(id);
      if (!descriptor) {
        await store.list();
        descriptor = store.getById(id);
      }
      if (!descriptor) return failure('Workspace not found.');

      const targetWin = win ?? getWindow();
      const extensions = WORKSPACE_ICON_EXTENSIONS.map((ext) => ext.replace(/^\./, ''));
      const options: Electron.OpenDialogOptions = {
        title: 'Choose Workspace Icon',
        buttonLabel: 'Choose',
        defaultPath: descriptor.folderPath,
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions }],
      };
      const picked = targetWin
        ? await dialog.showOpenDialog(targetWin, options)
        : await dialog.showOpenDialog(options);
      if (picked.canceled || !picked.filePaths[0]) {
        return ok(null);
      }
      return store.applyPickedIcon(id, picked.filePaths[0]);
    },
    (issue) => failure(issue),
  );
}
