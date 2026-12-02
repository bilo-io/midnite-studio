import { useChatsStore } from '@midnite/studio-feature-chats/renderer';
import { createTokenizerClient, type PromptsHost, type TokenizerClient } from '@midnite/studio-feature-prompts/renderer';
import { useToastStore } from '@midnite/studio-frame';
import type { RepoDescriptor } from '@midnite/studio-shared';

import { startPrimaryAgent } from '../features/terminal/start-primary-agent';
import { appQueryClient } from '../services/query-client';
import { keys, useRepos } from '../services/queries';
import { requestHandoff } from '../services/handoff';
import { useActiveWorktree } from '../services/use-status';

/**
 * Studio's side of the prompts feature's host port (Phase 110 Theme D):
 *
 * - **`useActiveRepo`** — the sidebar's selection, named from the repo list.
 * - **`openInChat`** — offers the assembled prompt to a new chat's draft as a text attachment (Capture's
 *   "Send to ▸ Agent chat" path) and hands off to Chats. Nothing is sent until the person presses send.
 * - **`sendToAgent`** — opens the primary agent in a terminal on the checkout with the prompt typed and NOT
 *   run (`startPrimaryAgent`'s posture): the person's Return sends it.
 * - **`createTokenizer`** — counts inline until the worker's chunk arrives, then large prompts in the worker.
 */

let offered = 0;

/**
 * The worker module is loaded lazily: its `?worker&inline` import only resolves under Vite's build, so a static
 * import would break every vitest suite that renders Studio's providers. Until it lands (or if it never does)
 * counts run inline, which is what the client does for small prompts anyway.
 */
function lazyWorkerTokenizer(): TokenizerClient {
  let inner = createTokenizerClient();
  let disposed = false;
  void import('@midnite/studio-feature-prompts/renderer/tokenizer-worker')
    .then((m) => {
      if (disposed) return;
      inner.dispose();
      inner = m.createBrowserTokenizerClient();
    })
    .catch(() => undefined);
  return {
    count: (text) => inner.count(text),
    dispose: () => {
      disposed = true;
      inner.dispose();
    },
  };
}

/** The checkout a terminal opens in: the selected worktree, else the repository's main one. */
function checkoutPath(repoId: string, worktreePath: string | undefined): string | null {
  if (worktreePath) return worktreePath;
  const repos = appQueryClient.getQueryData<RepoDescriptor[]>(keys.repos) ?? [];
  return repos.find((r) => r.id === repoId)?.path ?? null;
}

export const STUDIO_PROMPTS_HOST: PromptsHost = {
  useActiveRepo: () => {
    const active = useActiveWorktree();
    const repos = useRepos();
    const name = active.repoId ? repos.data?.find((r) => r.id === active.repoId)?.name : undefined;
    return { ...active, ...(name ? { name } : {}) };
  },
  openInChat: ({ title, text }) => {
    offered += 1;
    useChatsStore.getState().offerAttachment({
      id: `prompt-lab-${Date.now().toString(36)}-${offered}`,
      name: `Prompt: ${title}`.slice(0, 260),
      text,
    });
    void requestHandoff({ app: 'agents', view: 'chats' });
  },
  sendToAgent: ({ title, text, repoId, worktreePath }) => {
    const cwd = checkoutPath(repoId, worktreePath);
    if (!cwd) {
      useToastStore.getState().addToast({ message: 'Could not find this repository on disk to open an agent in.', status: 'error' });
      return;
    }
    startPrimaryAgent({ repoId, cwd, title: `Prompt: ${title}`, prompt: text });
  },
  createTokenizer: lazyWorkerTokenizer,
};
