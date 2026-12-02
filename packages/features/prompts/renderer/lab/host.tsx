import { createContext, useContext, type ComponentType, type ReactNode } from 'react';

import type { FileDiff } from '@midnite/studio-shared';

import type { TokenizerClient } from '../tokenizer/client';
import type { ComparisonTarget, TargetRunner } from './compare/run';

/**
 * The prompts feature's host port (Phase 110 Theme D): what the Prompt Lab needs from the app around it.
 *
 * Only the active repository is required. The hand-offs are optional, because only an app with chats or a
 * terminal can offer them; the Lab hides an action whose port is absent rather than showing a dead button.
 */
export interface PromptHandoff {
  /** The template's title, for the chat attachment or the terminal session's label. */
  title: string;
  /** The assembled prompt, system part first. */
  text: string;
}

export type PromptsHost = {
  /** The repository (and checkout) the app has selected, and its display name. A hook. */
  useActiveRepo: () => { repoId: string | null; worktreePath?: string; name?: string };
  /** Offer the prompt to a new chat's draft and show it. Never sends on its own. */
  openInChat?: (prompt: PromptHandoff) => void;
  /** Open the primary agent in a terminal on the checkout with the prompt typed and NOT sent. */
  sendToAgent?: (prompt: PromptHandoff & { repoId: string; worktreePath?: string }) => void;
  /** A tokenizer that counts large prompts off the main thread. Absent: counted inline. */
  createTokenizer?: () => TokenizerClient;
  /**
   * The multi-model comparison run (Theme F): the models the app can send to, and the lane that sends. Absent:
   * the Lab has no Compare action. `useTargets` is a hook.
   */
  comparison?: { useTargets: () => ComparisonTarget[]; runner: TargetRunner };
  /** The app's diff renderer, for comparing two outputs. Absent: a plain built-in line view. */
  DiffView?: ComponentType<{ diff: FileDiff }>;
};

const PromptsHostContext = createContext<PromptsHost | null>(null);

export function PromptsHostProvider({ host, children }: { host: PromptsHost; children: ReactNode }) {
  return <PromptsHostContext.Provider value={host}>{children}</PromptsHostContext.Provider>;
}

/** The installed host. Throws without a provider — unwired, the Prompt Lab would not know its repository. */
export function usePromptsHost(): PromptsHost {
  const host = useContext(PromptsHostContext);
  if (!host) throw new Error('The prompts feature must be rendered inside <PromptsHostProvider>');
  return host;
}
