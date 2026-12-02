import { join } from 'node:path';

import { createPromptStore, promptsMain, type PromptStore } from '@midnite/studio-feature-prompts/main';
import type { FeatureMainContext } from '@midnite/studio-runtime';
import { readLog } from '@midnite/studio-git-engine';
import { app } from 'electron';

import { defaultLogger } from '../log';
import { resolveWorkdir } from '../repo-registry';
import { handle, handleBare, handleSend } from './handle';

/**
 * Studio's composition of the prompts feature's main half (Phase 110 Theme A): the user library
 * lives at `userData/prompts`, and a repository's templates at `<workdir>/.midnite/prompts/`,
 * resolved through the repo registry. Neither directory is created until a template is saved.
 */
export function registerPromptsHandlers(): void {
  const ctx: FeatureMainContext = {
    ipc: { handle, handleBare, send: handleSend },
    emit: () => undefined,
    trashItem: () => Promise.reject(new Error('prompts never trashes')),
  };
  let store: PromptStore | null = null;
  promptsMain.register(ctx, {
    store: () =>
      (store ??= createPromptStore({
        userDir: join(app.getPath('userData'), 'prompts'),
        workdir: (repoId) => resolveWorkdir(repoId),
      })),
    warn: (message) => defaultLogger.warn(message),
    history: async (repoId, worktreePath, limit) => {
      const cwd = await resolveWorkdir(repoId, worktreePath);
      // `HEAD` only: this checkout's own history, not every ref the repository holds.
      return cwd ? readLog(cwd, { limit, revisions: ['HEAD'] }) : null;
    },
  });
}
