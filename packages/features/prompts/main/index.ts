import { defineFeatureMain } from '@midnite/studio-runtime';
import { CHANNELS, failure, schemas, type Commit } from '@midnite/studio-shared';
import { z } from 'zod';

import { promptsManifest } from '../manifest';
import type { PromptStore } from './prompt-store';

export { promptsManifest, type PromptsManifest } from '../manifest';
export { createPromptStore, PROMPT_FILE_MAX_BYTES, type PromptStore, type PromptStoreOptions } from './prompt-store';

/**
 * The prompts feature's main half (Phase 110 Theme A): the three `prompts.*` channels over a
 * {@link PromptStore}. Where the user library lives and how a repo id becomes a checkout are the
 * composer's call — desktop roots the library at `userData/prompts` and resolves workdirs through its
 * repo registry.
 */
export type PromptsMainServices = {
  /** Read lazily on every call, so a composer can register before its paths are known. */
  store: () => PromptStore;
  /** Where a malformed payload is reported; dropped when absent. */
  warn?: (issue: string) => void;
  /** HEAD's newest `limit` commits in a checkout, or `null` when the repo or worktree is unknown. Absent: `{{repo.log}}` fails cleanly. */
  history?: (repoId: string, worktreePath: string | undefined, limit: number) => Promise<Commit[] | null>;
};

/** `list` accepts no payload at all, or a malformed one, and answers the user library alone. */
const PromptsListRequestLoose = z.preprocess(
  (raw) => raw ?? {},
  schemas.PromptsListRequest.catch({}),
) as z.ZodType<{ repoId?: string }>;

export const promptsMain = defineFeatureMain<PromptsMainServices>({
  feature: promptsManifest.feature,
  channels: promptsManifest.ipc,
  register(ctx, services) {
    const { ipc } = ctx;
    const warn = (issue: string): void => services.warn?.(issue);

    ipc.handle(
      CHANNELS.promptsList,
      PromptsListRequestLoose,
      (req) => services.store().list(req.repoId),
      (issue) => {
        warn(issue);
        return { templates: [], problems: [] };
      },
    );
    ipc.handle(
      CHANNELS.promptsSave,
      schemas.PromptsSaveRequest,
      (req) => services.store().save(req.scope, req.repoId, req.template),
      (issue) => {
        warn(issue);
        return failure(issue);
      },
    );
    ipc.handle(
      CHANNELS.promptsHistory,
      schemas.PromptsHistoryRequest,
      async (req) => {
        if (!services.history) return failure('history is not available');
        const commits = await services.history(req.repoId, req.worktreePath, req.limit);
        return commits ? { ok: true as const, value: { commits } } : failure('unknown repository');
      },
      (issue) => {
        warn(issue);
        return failure(issue);
      },
    );
    ipc.handle(
      CHANNELS.promptsDelete,
      schemas.PromptsDeleteRequest,
      (req) => services.store().delete(req.scope, req.repoId, req.id),
      (issue) => {
        warn(issue);
        return failure(issue);
      },
    );
  },
});
